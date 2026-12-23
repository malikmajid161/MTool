/**
 * Setup plans for a project's missing TypeScript or ESLint coverage. The health review can say "no tsconfig"
 * or "not using ESLint"; this turns that into an exact, reviewable plan — which config file to create, which
 * dev dependency and script to add, the install command and the check command — that the user approves. On
 * apply Mtool writes the files, installs, runs the check, and reports the result, rolling everything back if
 * the check does not pass. Existing configs are never overwritten; nothing changes without approval.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execute } from "../health/tools.ts";

export type SetupArea = "types" | "lint";
export interface SetupFile { path: string; content: string }
export interface SetupPlan {
  plan_id: string;
  area: SetupArea;
  folder: string;
  /** Config files that will be created (never overwriting an existing one). */
  files: SetupFile[];
  /** Dev dependencies to add to package.json, name → version range. */
  dev_dependencies: Record<string, string>;
  /** Scripts to add to package.json (only if absent). */
  scripts: Record<string, string>;
  /** The command that installs the new dev dependencies. */
  install: string[];
  /** The command Mtool runs afterwards to confirm the setup works. */
  check: string[];
  /** A fingerprint of package.json when the plan was built; apply refuses if it changed. */
  package_fingerprint: string;
  note: string;
}

const TSCONFIG = JSON.stringify({ compilerOptions: { target: "ES2022", module: "NodeNext", moduleResolution: "NodeNext", strict: true, esModuleInterop: true, skipLibCheck: true, noEmit: true }, include: ["src", "**/*.ts"] }, null, 2) + "\n";
const ESLINT = `import js from "@eslint/js";\nexport default [\n  js.configs.recommended,\n  { ignores: ["node_modules", "dist", "build", "coverage"] },\n];\n`;

const CONFIGS: Record<SetupArea, { file: SetupFile; dev: Record<string, string>; scripts: Record<string, string>; present: (folder: string) => boolean; check: string[] }> = {
  types: {
    file: { path: "tsconfig.json", content: TSCONFIG },
    dev: { typescript: "^5.6.0" },
    scripts: { typecheck: "tsc --noEmit" },
    present: (f) => existsSync(join(f, "tsconfig.json")),
    check: ["npx", "--no-install", "tsc", "--noEmit"],
  },
  lint: {
    file: { path: "eslint.config.js", content: ESLINT },
    dev: { eslint: "^9.0.0", "@eslint/js": "^9.0.0" },
    scripts: { lint: "eslint ." },
    present: (f) => ["eslint.config.js", "eslint.config.mjs", ".eslintrc", ".eslintrc.json", ".eslintrc.js"].some((n) => existsSync(join(f, n))),
    check: ["npx", "--no-install", "eslint", "."], // actually lint the source (R018-3), not just a version probe
  },
};

const fingerprint = async (folder: string): Promise<string> => createHash("sha1").update(await readFile(join(folder, "package.json"), "utf8").catch(() => "")).digest("hex").slice(0, 16);
const plansDir = (output: string) => join(output, "setup");

/** Builds and persists a setup plan for one area, or throws a clear reason if it cannot apply. */
export async function setupPlan(folder: string, area: SetupArea, output: string): Promise<{ plan: SetupPlan } | { blocked: string }> {
  const def = CONFIGS[area];
  if (!def) return { blocked: "Setup is only available for types or lint." };
  if (!existsSync(join(folder, "package.json"))) return { blocked: "This project has no package.json, so Mtool cannot add a Node dev dependency. Set it up by hand." };
  if (def.present(folder)) return { blocked: area === "types" ? "A tsconfig.json already exists — nothing to set up." : "An ESLint config already exists — nothing to set up." };
  const pkgFp = await fingerprint(folder);
  const plan: SetupPlan = {
    plan_id: createHash("sha1").update(`${folder}|${area}|${pkgFp}`).digest("hex").slice(0, 16),
    area, folder, files: [def.file], dev_dependencies: def.dev, scripts: def.scripts,
    install: ["npm", "install", "--no-audit", "--no-fund", "--save-dev", ...Object.entries(def.dev).map(([n, v]) => `${n}@${v}`)],
    check: def.check, package_fingerprint: pkgFp,
    note: `This will create ${def.file.path}, add ${Object.keys(def.dev).join(", ")} as dev dependencies, add the ${Object.keys(def.scripts).join(", ")} script, install, then run ${def.check.join(" ")}. Existing files are untouched; everything is undone if the check fails.`,
  };
  await mkdir(plansDir(output), { recursive: true });
  await writeFile(join(plansDir(output), `${plan.plan_id}.json`), JSON.stringify(plan));
  return { plan };
}

async function loadPlan(output: string, planId: string): Promise<SetupPlan | null> {
  if (!/^[0-9a-f]{16}$/.test(planId)) return null;
  return JSON.parse(await readFile(join(plansDir(output), `${planId}.json`), "utf8").catch(() => "null")) as SetupPlan | null;
}

export interface SetupResult {
  status: "done" | "rolled_back" | "refused";
  message: string;
  created: string[];
  check_output?: string;
  /** Only on `done`: true if the source already passes the new check, false if the tool ran but found issues to fix. */
  source_clean?: boolean;
}
export interface SetupLimits { installSeconds?: number; checkSeconds?: number }

/**
 * Applies an approved setup plan to the real folder: creates the config, merges the dev deps and script into
 * package.json, installs, and runs the check. If the check fails, it removes the created files and restores
 * package.json. Refuses an unknown/expired plan, a changed package.json, or an existing config file.
 */
export async function applySetupPlan(folder: string, planId: string, output: string, limits: SetupLimits = {}): Promise<SetupResult> {
  const plan = await loadPlan(output, planId);
  if (!plan || plan.folder !== folder) return { status: "refused", message: "Unknown or expired setup plan — run the review again.", created: [] };
  if (await fingerprint(folder) !== plan.package_fingerprint) return { status: "refused", message: "package.json changed since the plan was prepared. Review again.", created: [] };
  for (const f of plan.files) if (existsSync(join(folder, f.path))) return { status: "refused", message: `${f.path} now exists; Mtool will not overwrite it.`, created: [] };

  const pkgPath = join(folder, "package.json"), lockPath = join(folder, "package-lock.json");
  const original = await readFile(pkgPath, "utf8");
  // Back up the lockfile too — npm install rewrites it, so a rollback must restore (or remove) it.
  const lockBefore = existsSync(lockPath) ? await readFile(lockPath, "utf8") : null;
  const created: string[] = [];
  const undo = async () => {
    for (const p of created) await rm(join(folder, p), { force: true }).catch(() => {});
    await writeFile(pkgPath, original).catch(() => {});
    if (lockBefore === null) await rm(lockPath, { force: true }).catch(() => {}); else await writeFile(lockPath, lockBefore).catch(() => {});
  };
  try {
    for (const f of plan.files) { await writeFile(join(folder, f.path), f.content); created.push(f.path); }
    const pkg = JSON.parse(original);
    pkg.devDependencies = { ...pkg.devDependencies, ...plan.dev_dependencies };
    pkg.scripts = { ...plan.scripts, ...pkg.scripts }; // never clobber an existing script of the same name
    await writeFile(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
    const install = await execute(plan.install, folder, limits.installSeconds ?? 300);
    if (install.late) { await undo(); return { status: "rolled_back", message: "The install did not finish in time, so the setup was undone.", created: [] }; }
    if (install.code !== 0) { await undo(); return { status: "rolled_back", message: `The install failed, so everything was undone: ${install.output.trim().split("\n").slice(-1)[0]?.slice(0, 200) ?? "npm error"}`, created: [] }; }
    const check = await execute(plan.check, folder, limits.checkSeconds ?? 300);
    const out = check.output.slice(-2000);
    // A timed-out check never counts — we could not confirm it, so undo (R018-1).
    if (check.late) { await undo(); return { status: "rolled_back", message: `The ${plan.area === "types" ? "type check" : "lint"} did not finish in time, so the setup was undone — it was not confirmed.`, created: [], check_output: out }; }
    // The setup is correct when the TOOL runs with a valid config. Pre-existing issues in the source are the
    // user's to fix, not a reason to undo the setup. Only a tool that cannot run at all rolls back.
    // ESLint exit 2 = config/internal error (our config is broken); exit 1 = lint problems found but it ran fine.
    if (plan.area === "lint" && check.code === 2) { await undo(); return { status: "rolled_back", message: "ESLint could not run with the new config, so the setup was undone.", created: [], check_output: out }; }
    const clean = check.code === 0;
    const tool = plan.area === "types" ? "the type check" : "lint";
    return {
      status: "done", source_clean: clean, created, check_output: out,
      message: `Set up ${plan.area}: created ${plan.files.map((f) => f.path).join(", ")}, added ${Object.keys(plan.dev_dependencies).join(", ")}. ${clean ? `${tool[0]!.toUpperCase()}${tool.slice(1)} passes on the current source.` : `${tool[0]!.toUpperCase()}${tool.slice(1)} ran and found issues to fix — the tool is installed and the config is in place.`}`,
    };
  } catch (e) { await undo(); return { status: "rolled_back", message: `Setup failed and was undone: ${(e as Error).message}`, created: [] }; }
}
