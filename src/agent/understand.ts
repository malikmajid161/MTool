import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import type { ProjectPart } from "../../contracts/examination.ts";
import { fixedDatabase, posix } from "../init/detect.ts";
import { requirementsOf } from "../init/detect-python.ts";
import type { Part } from "../health/tools.ts";

const SKIP = /^(\.|node_modules$|dist|.*[-_]dist$|build$|out$|release|coverage$|venv$|env$|vendor$|target$|__pycache__$|site-packages$|mtool-|samples$|examples$|fixtures$)/;
const DEEP = 4;

export interface Service { folder: string; app: string; kind: "FastAPI" | "Flask"; requirements: string; variables: string[]; fixed: string | null; tests: boolean }
export interface Understanding { parts: ProjectPart[]; packages: Part[]; pages: Part[]; services: Service[] }

async function text(folder: string, depth = 0): Promise<{ path: string; text: string }[]> {
  if (depth > 4) return [];
  const found = [];
  for (const d of await readdir(folder, { withFileTypes: true })) {
    if (SKIP.test(d.name)) continue;
    const path = join(folder, d.name);
    if (d.isDirectory()) found.push(...await text(path, depth + 1));
    else if (d.name.endsWith(".py") && (await stat(path)).size < 500_000) found.push({ path, text: await readFile(path, "utf8") });
  }
  return found;
}

async function serviceAt(folder: string, requirements: string): Promise<Service | null> {
  const code = await text(folder), at = (p: string) => posix(relative(folder, p));
  const apps = code.filter((c) => !/(^|\/)tests?\//.test(at(c.path))).flatMap((c) => [...c.text.matchAll(/^(\w+)\s*(?::\s*\w+\s*)?=\s*(FastAPI|Flask)\(/gm)].map((m) => ({ file: at(c.path), name: m[1]!, kind: m[2] as Service["kind"] })));
  // Some projects build the app in a function.
  const factories = code.filter((c) => !/(^|\/)tests?\//.test(at(c.path))).flatMap((c) => [...c.text.matchAll(/^def\s+(create_app|make_app|build_app|get_app)\(\s*\)/gm)].map((m) => ({ file: at(c.path), name: `${m[1]}()`, kind: (/FastAPI\(/.test(c.text) ? "FastAPI" : "Flask") as Service["kind"] })));
  const app = [...apps.sort((a, b) => a.file.split("/").length - b.file.split("/").length), ...factories][0];
  if (!app) return null;
  const fixed = code.map((c) => ({ file: at(c.path), line: fixedDatabase(c.text) })).find((c) => c.line);
  return { folder, kind: app.kind, requirements, app: `${app.file.replace(/\.py$/, "").replace(/\/__init__$/, "").replaceAll("/", ".")}:${app.name}`, variables: [...new Set(code.flatMap((c) => [...c.text.matchAll(/(?:environ(?:\.get)?|getenv)\s*[[(]\s*["'](\w+)["']/g)].map((m) => m[1]!)))], fixed: fixed ? `${fixed.file}:${fixed.line}` : null, tests: code.some((c) => /(^|\/)test_[^/]*\.py$|_test\.py$/.test(at(c.path))) };
}

/** Finds every page, service and package of a project, whatever its layout. It only reads. */
export async function understand(root: string): Promise<Understanding> {
  const packages: Part[] = [], services: Service[] = [], parts: ProjectPart[] = [];
  const walk = async (folder: string, depth: number): Promise<void> => {
    const own = await readFile(join(folder, "package.json"), "utf8").catch(() => null);
    if (own) try { packages.push({ folder, name: posix(relative(root, folder)), pkg: JSON.parse(own) }); } catch { /* npm reports it */ }
    const requirements = await requirementsOf(folder);
    if (requirements && /^\s*(fastapi|flask)\b/im.test(requirements)) { const s = await serviceAt(folder, requirements); if (s) { services.push(s); } }
    if (depth < DEEP) for (const d of await readdir(folder, { withFileTypes: true })) if (d.isDirectory() && !SKIP.test(d.name)) await walk(join(folder, d.name), depth + 1);
  };
  await walk(root, 0);
  const deps = (p: Part) => ({ ...p.pkg.dependencies, ...p.pkg.devDependencies });
  const pages = packages.filter((p) => "vite" in deps(p) && existsSync(join(p.folder, "index.html")));
  for (const p of packages) {
    const page = pages.includes(p), d = deps(p);
    parts.push({ folder: p.name || ".", kind: page ? "page" : "package", name: p.name ? basename(p.folder) : basename(root), what: [page ? "page with Vite" : "", "react" in d ? "React" : "vue" in d ? "Vue" : "svelte" in d ? "Svelte" : "", "electron" in d ? "Electron" : "", ["express", "fastify", "koa", "hono"].find((x) => x in d) ?? ""].filter(Boolean).join(", ") || "package" });
  }
  for (const s of services) parts.push({ folder: posix(relative(root, s.folder)) || ".", kind: "service", name: basename(s.folder), what: `${s.kind} service` });
  return { parts, packages, pages, services };
}
