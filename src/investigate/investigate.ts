import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Browser } from "playwright-core";
import type { Check, Run, Scalar } from "../../contracts/evidence.ts";
import type { DatabaseWrite, Experiment, EvidenceRef, Investigation, InvestigationEvent, Suspect } from "../../contracts/investigation.ts";
import { sameAmount } from "../analyze.ts";
import { openBrowser } from "../capture.ts";
import { PROJECT } from "../project.ts";
import { startEnvironment, type Environment } from "../environment.ts";
import { RequestError } from "../errors.ts";
import type { Manifest } from "../manifest.ts";
import { newId } from "../store.ts";
import { aiState } from "../team/client.ts";
import type { RawWrite } from "./audit.ts";
import { outcomeOf, runCase, sameInputs, type Inputs } from "./cases.ts";
import { findStatement } from "./code.ts";
import { isolate, type Outcome } from "./isolate.ts";

export const screenshotUrl = (id: string) => (name: string) => `/api/investigations/${id}/screenshots/${name}`;
export const save = (inv: Investigation, output: string) => writeFile(join(output, inv.investigation_id, "investigation.json"), JSON.stringify(inv, null, 2));

export function newInvestigation(check: Check): Investigation {
  if (check.verdict !== "VIOLATION" || !check.violation) throw new RequestError(400, "no_violation", "Only a check with a violation can be investigated");
  const v = check.violation;
  return {
    schema_version: 1, investigation_id: newId(), check_id: check.check_id, build: check.build, status: "running", finding: "observed",
    started_at: new Date().toISOString(), finished_at: null, rule_id: v.rule_id, rule_statement: v.statement, observed_at: v.observed_at,
    summary: "The investigation is running", trigger: null, suspects: [], experiments: [], writes: [], code: [], proposals: [],
    ai: aiState(), team: null, limits: [], error: null,
  };
}

const list = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
const say = (name: string, value: Scalar) => `${name} is ${value === "" || value === null ? "empty" : value}`;

/** Suspects about the inputs. Each one states what it predicts before anything runs. */
function inputSuspects(names: string[], failing: Inputs): { suspect: Suspect; predicts: (kept: string[]) => "held" | "violated" | null }[] {
  const make = (id: string, title: string, prediction: string): Suspect => ({ id, title, prediction, status: "open", reason: "", evidence: [] });
  const all = (kept: string[]) => kept.length === names.length;
  return [
    { suspect: make("chance", "The failure is random", "The same order sometimes succeeds"), predicts: (kept) => (all(kept) ? "held" : null) },
    { suspect: make("any", "No special input is needed", "The order fails with every input at its harmless value"), predicts: () => "violated" },
    ...names.map((n) => ({
      suspect: make(`only-${n}`, `"${say(n, failing[n]!)}" is enough on its own`, `The order fails when only ${n} keeps its failing value`),
      predicts: (kept: string[]) => (kept.includes(n) ? "violated" as const : "held" as const),
    })),
    ...(names.length > 1 ? [{
      suspect: make("together", "Several inputs must come together", "The order succeeds when any one of them is harmless"),
      predicts: (kept: string[]) => (all(kept) ? "violated" as const : kept.length <= 1 ? "held" as const : null),
    }] : []),
  ];
}

function toWrites(raw: RawWrite[], judged: string | null, correct: Scalar): DatabaseWrite[] {
  const start = raw.length ? Date.parse(raw[0]!.at) : 0;
  return raw.map((w, i) => {
    const fields = [...new Set([...Object.keys(w.before ?? {}), ...Object.keys(w.after ?? {})])];
    const changes = fields.map((field) => ({ field, before: w.before?.[field] ?? null, after: w.after?.[field] ?? null })).filter((c) => c.before !== c.after);
    const value = judged ? changes.find((c) => c.field === judged) : undefined;
    return {
      id: `w${i + 1}`, at: w.at, offset_ms: Date.parse(w.at) - start, operation: w.operation, table: w.table, transaction_id: w.transaction_id,
      application: w.application, statement: w.statement, changes, wrote_wrong_value: !!value && correct !== null && !sameAmount(value.after, correct),
    };
  });
}

/** The column behind a query alias such as saved_total: the one that matches the value read in every run. */
function judgedColumn(samples: { writes: RawWrite[]; value: Scalar }[]): string | null {
  const usable = samples.filter((s) => s.writes.at(-1)?.after && s.value !== null);
  const names = Object.keys(usable[0]?.writes.at(-1)?.after ?? {});
  const fit = names.filter((n) => usable.every((s) => sameAmount(s.writes.at(-1)!.after![n], s.value)));
  return usable.length > 1 && fit.length === 1 ? fit[0]! : null;
}

/** Works without AI. Never throws: a failure is stored in inv.error. */
export async function runInvestigation(inv: Investigation, check: Check, manifest: Manifest, output: string, onEvent: (e: InvestigationEvent) => void = () => {}): Promise<Investigation> {
  const folder = join(output, inv.investigation_id);
  const step = (text: string) => onEvent({ type: "progress", step: text, at: new Date().toISOString() });
  let env: Environment | undefined;
  let browser: Browser | undefined;
  try {
    await mkdir(folder, { recursive: true });
    const failing = check.runs.find((r) => r.role === "failing")!.inputs;
    const working = check.runs.find((r) => r.role === "working")!.inputs;
    const rule = manifest.stage_rules.find((r) => r.id === inv.rule_id);
    if (!rule) throw new Error(`The manifest no longer has the rule "${inv.rule_id}"`);
    // Without a harmless value in the manifest, the working case supplies one.
    const neutral: Inputs = Object.fromEntries(Object.keys(failing).map((n) => [n, manifest.neutral[n] ?? working[n] ?? failing[n]!]));
    const names = Object.keys(failing).filter((n) => String(failing[n]) !== String(neutral[n]));
    const suspects = inputSuspects(names, failing);
    inv.suspects = suspects.map((s) => s.suspect);

    step("Starting a fresh database and the app");
    env = await startEnvironment(manifest, inv.build, PROJECT);
    browser = await openBrowser();
    const runner = { browser, env, manifest, folder, url: screenshotUrl(inv.investigation_id) };
    const samples: { writes: RawWrite[]; value: Scalar }[] = [];
    let failingRun: { run: Run; writes: RawWrite[] } | undefined;

    const experiment = async (question: string, inputs: Inputs, kept: string[] | null, known?: Run): Promise<Experiment> => {
      const e: Experiment = {
        id: `e${inv.experiments.length + 1}`, question, inputs, kept: kept ?? [], executed: !known, run: null, outcome: "not_evaluated", message: "",
        predictions: kept ? suspects.flatMap(({ suspect, predicts }) => { const p = predicts(kept); return p && suspect.status !== "rejected" ? [{ suspect_id: suspect.id, predicts: p }] : []; }) : [],
      };
      step(`${question}`);
      const result = known ? { run: known, writes: [] } : await runCase(runner, e.id, "failing", inputs, true);
      Object.assign(e, { run: result.run, ...outcomeOf(result.run, inv.rule_id) });
      if (!known) samples.push({ writes: result.writes, value: result.run.database.fields[manifest.stage_rules.find((r) => r.right.source === "database")?.right.field ?? ""] ?? null });
      if (!failingRun && e.outcome === "violated" && !known) failingRun = result;
      inv.experiments.push(e);
      // Only a result that contradicts a prediction decides. Agreement alone proves nothing.
      if (e.outcome !== "not_evaluated") {
        for (const p of e.predictions) {
          const suspect = inv.suspects.find((s) => s.id === p.suspect_id)!;
          const ref: EvidenceRef = { kind: "experiment", id: e.id, text: `${e.question} Predicted ${p.predicts}, observed ${e.outcome}` };
          suspect.evidence.push(ref);
          if (p.predicts !== e.outcome && suspect.id !== "chance") Object.assign(suspect, { status: "rejected", reason: `${e.id} contradicts it: ${e.message}` });
        }
      }
      return e;
    };
    const withKept = (kept: string[]): Inputs => Object.fromEntries(Object.keys(failing).map((n) => [n, kept.includes(n) ? failing[n]! : neutral[n]!]));

    const repeat = await experiment("Does the same order fail again?", failing, names);
    const chance = inv.suspects.find((s) => s.id === "chance")!;
    if (repeat.outcome !== "violated") {
      if (repeat.outcome === "held") Object.assign(chance, { status: "supported", reason: "The same order failed in the check and succeeded now" });
      inv.finding = "inconclusive";
      inv.summary = repeat.outcome === "held" ? "The failure did not happen again, so its trigger cannot be isolated." : `The failure could not be judged again: ${repeat.message}.`;
    } else {
      Object.assign(chance, { status: "rejected", reason: "The same order failed in the check and again in e1" });
      if (names.length) {
        const known: [string[], boolean][] = [[names, true]];
        const workingKept = names.filter((n) => String(working[n]) === String(failing[n]));
        if (sameInputs(withKept(workingKept), working)) {
          known.push([workingKept, false]);
          await experiment(`Does it fail with only ${list(workingKept.map((n) => say(n, failing[n]!))) || "harmless inputs"}?`, working, workingKept, check.runs.find((r) => r.role === "working")!);
        }
        const result = await isolate(names, known, async (kept): Promise<Outcome> => (await experiment(`Does it fail with only ${list(kept.map((n) => say(n, failing[n]!))) || "harmless inputs"}?`, withKept(kept), kept)).outcome);
        if (result.kept) {
          const facts = list(result.kept.map((n) => say(n, failing[n]!)));
          inv.trigger = {
            inputs: withKept(result.kept), kept: result.kept,
            statement: !result.kept.length ? "It fails with every tested input." : `It fails when ${facts}.${result.kept.length > 1 && result.minimal ? " Making any one of these harmless stops the failure." : ""}`,
          };
          if (!result.minimal) inv.limits.push("Some experiments gave no answer, so a smaller trigger is possible");
          const id = !result.kept.length ? "any" : result.kept.length === 1 ? `only-${result.kept[0]}` : result.kept.length === names.length ? "together" : null;
          for (const s of inv.suspects) if (s.id === id && s.status === "open") Object.assign(s, { status: "supported", reason: result.minimal ? "Every experiment agreed with it, and each one ruled out another suspect" : "The experiments that gave an answer agreed with it" });
        }
      }
      for (const c of manifest.known_cases) {
        if (!inv.experiments.some((e) => sameInputs(e.inputs, c.inputs))) await experiment(`Does "${c.label}" fail as well?`, c.inputs, null);
      }

      step("Reading the recorded database writes");
      const dbRule = manifest.stage_rules.find((r) => r.right.source === "database");
      const column = dbRule ? manifest.database.saved_in?.columns[dbRule.right.field] ?? judgedColumn(samples) : null;
      const confirmed = dbRule && failingRun ? failingRun.run.stage_results.find((s) => s.rule_id === dbRule.id)!.left : null;
      inv.writes = toWrites(failingRun?.writes ?? [], inv.observed_at === "database" ? column : null, confirmed);
      const wrong = inv.writes.filter((w) => w.wrote_wrong_value);
      if (inv.observed_at === "database" && column && inv.writes.length) {
        const first = inv.writes.findIndex((w) => w.changes.some((c) => c.field === column));
        const late = wrong.length > 0 && inv.writes[first] !== wrong[0];
        const ref = (w: DatabaseWrite): EvidenceRef => ({ kind: "write", id: w.id, text: `${w.operation} on ${w.table} set ${column} to ${w.changes.find((c) => c.field === column)?.after}` });
        const seen = wrong.map(ref);
        inv.suspects.push(
          { id: "first-write", title: "The value is wrong from the first write", prediction: `The first write already sets ${column} to a wrong value`, status: !wrong.length ? "open" : late ? "rejected" : "supported", reason: !wrong.length ? "" : late ? "The first write was correct" : `${wrong[0]!.id} wrote the wrong value first`, evidence: inv.writes[first] ? [ref(inv.writes[first])] : [] },
          { id: "later-write", title: "A later write replaces a correct value", prediction: `A second write changes ${column} after a correct first write`, status: !wrong.length ? "open" : late ? "supported" : "rejected", reason: !wrong.length ? "" : late ? `${wrong[0]!.id} replaced the correct value` : "No correct value was ever written", evidence: seen },
        );
      }

      step("Looking for the code");
      if (manifest.source.length) {
        const stage = inv.observed_at;
        const api = manifest.api.fields.map((f) => (typeof f === "string" ? { name: f, path: f } : f)).find((f) => f.name === rule.right.field);
        const shown = manifest.browser.fields[rule.right.field];
        const place = (typeof shown === "string" ? shown : shown?.at ?? "").replace(/^css=/, "");
        // The code may use the page's element or the last part of a nested name instead of the name in the rule.
        const fields = [rule.right.field, ...(stage === "browser" ? [place.match(/[\w-]{3,}/g)?.at(-1) ?? ""] : []), ...(stage === "api" ? [manifest.api.path, api?.path.split(".").at(-1) ?? ""] : [])].filter(Boolean);
        inv.code = await findStatement(PROJECT, manifest.source, wrong[0]?.statement ?? "", fields);
        if (inv.code.length && inv.code[0]!.match === "mention") inv.limits.push("The exact code was not located. The listed lines only share a name with the evidence");
      } else inv.limits.push('Add "source" to the manifest to locate code and test a fix');

      inv.finding = inv.trigger && (inv.trigger.kept.length || !names.length || inv.trigger.kept.length === 0) ? "localized" : "observed";
      const where = wrong[0] && inv.code[0]?.match === "statement" ? ` The wrong value is written at ${inv.code[0].file}:${inv.code[0].start_line}.` : wrong[0] ? ` Write ${wrong[0].id} on ${wrong[0].table} stores the wrong value.` : "";
      inv.summary = `${inv.trigger?.statement ?? "The failure repeats, but its trigger is not known."}${where}`;
      const unjudged = inv.experiments.filter((e) => e.outcome === "not_evaluated").length;
      if (unjudged) inv.limits.push(`${unjudged} experiments could not be judged. Add their correct values to "known_cases" in the manifest`);
      inv.limits.push("Only the listed inputs were changed. A cause outside them, such as time or load, was not tested", "The cause is not proven until a change removes the failure");
    }
    inv.status = "finished";
  } catch (error) {
    Object.assign(inv, { status: "error", summary: "The investigation could not finish", error: (error as Error).message });
  }
  await browser?.close().catch(() => {});
  await env?.stop().catch((e: Error) => console.error(`Cleanup failed: ${e.message}`));
  inv.finished_at = new Date().toISOString();
  await save(inv, output).catch((e: Error) => { inv.error ??= `The result could not be saved: ${e.message}`; });
  onEvent({ type: "done", step: inv.summary, at: inv.finished_at });
  return inv;
}
