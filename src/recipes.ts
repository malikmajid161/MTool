import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Investigation, Recipe, RecipeRun } from "../contracts/investigation.ts";
import { openBrowser } from "./capture.ts";
import { OUTPUT, PROJECT } from "./project.ts";
import { startEnvironment } from "./environment.ts";
import { RequestError } from "./errors.ts";
import { outcomeOfAll, runCase } from "./investigate/cases.ts";
import { casesOf } from "./investigate/verify.ts";
import type { Manifest } from "./manifest.ts";

/** Recipes belong to the project and are meant to be committed. */
export const RECIPES = join(PROJECT, "mtool-recipes");
const RECIPE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export async function loadRecipe(id: string, folder = RECIPES): Promise<Recipe | null> {
  if (!RECIPE_ID.test(id)) return null;
  try { return JSON.parse(await readFile(join(folder, `${id}.json`), "utf8")) as Recipe; } catch { return null; }
}

export async function listRecipes(folder = RECIPES): Promise<Recipe[]> {
  const names = (await readdir(folder).catch(() => [])).filter((n) => n.endsWith(".json")).sort();
  return (await Promise.all(names.map((n) => loadRecipe(n.slice(0, -5), folder)))).filter((r) => r !== null);
}

export async function saveRecipe(inv: Investigation, manifest: Manifest, name: unknown, folder = RECIPES): Promise<Recipe> {
  if (typeof name !== "string" || !name.trim() || name.length > 80) throw new RequestError(400, "invalid_name", "Give the recipe a name of up to 80 characters");
  const recipe_id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!recipe_id) throw new RequestError(400, "invalid_name", "The name needs at least one English letter or digit");
  const cases = casesOf(inv, manifest);
  if (inv.status !== "finished" || !cases.some((c) => c.role === "failing")) throw new RequestError(400, "no_trigger", "This investigation has no repeatable failure to save");
  const fix = inv.proposals.find((p) => p.status === "verified");
  const recipe: Recipe = {
    schema_version: 1, recipe_id, name: name.trim(), created_at: new Date().toISOString(), investigation_id: inv.investigation_id, rule_statement: inv.rule_statement, cases,
    status: fix ? "verified" : "draft", proof: fix ? { failed_on: `${inv.build} build`, passed_on: `${inv.build} build with the change in ${fix.file}` } : null,
  };
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, `${recipe_id}.json`), JSON.stringify(recipe, null, 2) + "\n", { flag: "wx" }).catch((e: NodeJS.ErrnoException) => {
    throw e.code === "EEXIST" ? new RequestError(409, "exists", `A recipe named "${recipe_id}" already exists`) : e;
  });
  return recipe;
}

/** Replays the saved cases against every rule. No AI. */
export async function runRecipe(recipe: Recipe, build: string, manifest: Manifest): Promise<RecipeRun> {
  const result: RecipeRun = { recipe_id: recipe.recipe_id, build, status: "error", started_at: new Date().toISOString(), finished_at: "", cases: [], message: "" };
  const folder = join(OUTPUT, "recipe-runs");
  // The recipe keeps its own correct values, so a later manifest edit cannot weaken it.
  const own: Manifest = { ...manifest, cases: [], known_cases: recipe.cases };
  try {
    await mkdir(folder, { recursive: true });
    const browser = await openBrowser();
    try {
      const env = await startEnvironment(manifest, build, PROJECT);
      try {
        const main = manifest.stage_rules.find((r) => r.statement === recipe.rule_statement);
        if (!main) throw new Error(`The manifest no longer has the rule "${recipe.rule_statement}"`);
        for (const [i, c] of recipe.cases.entries()) {
          const { run } = await runCase({ browser, env, manifest: own, folder, url: () => "" }, `${recipe.recipe_id}-${i + 1}`, "failing", c.inputs);
          result.cases.push({ label: c.label, role: c.role, inputs: c.inputs, results: run.stage_results, ...outcomeOfAll(run, main.id) });
        }
      } finally { await env.stop(); }
    } finally { await browser.close(); }
    const broken = result.cases.filter((c) => c.outcome === "violated"), unknown = result.cases.filter((c) => c.outcome === "not_evaluated");
    result.status = broken.length ? "failed" : unknown.length ? "inconclusive" : "passed";
    result.message = broken.length ? `${broken.length} of ${result.cases.length} cases break a rule. First: ${broken[0]!.label}. ${broken[0]!.message}`
      : unknown.length ? `${unknown.length} of ${result.cases.length} cases could not be judged. First: ${unknown[0]!.label}. ${unknown[0]!.message}` : `All ${result.cases.length} cases passed`;
  } catch (e) { result.message = (e as Error).message; }
  result.finished_at = new Date().toISOString();
  return result;
}
