import type { Scalar } from "../../contracts/evidence.ts";
import type { Investigation, InvestigationEvent, NewProposal, Proposal, Team, TeamAgent, TeamMessage } from "../../contracts/investigation.ts";
import type { Inputs } from "../investigate/cases.ts";
import { save } from "../investigate/investigate.ts";
import { addProposal, verifyProposal } from "../investigate/verify.ts";
import type { Manifest } from "../manifest.ts";
import { AiError, askJson } from "./client.ts";
import { describeEvidence, knownIds } from "./evidence.ts";

const MAX_ROUNDS = 3;
const MAX_CALLS = 24;
const MAX_TOKENS = 150_000;

const ANALYST = `You are the cause analyst of a debugging team. Name up to three different possible causes in the code, most likely first.
Each cause must explain every experiment, the passing ones included. Say what would prove it wrong.
JSON: {"causes": [{"claim": string, "would_be_wrong_if": string, "refs": [ids of experiments, writes or code]}]}`;
const FIXER = `You are a fixer of a debugging team. Propose one small change to one of the given files.
"before" must be copied exactly from the file, including spaces and line breaks, and must appear once in that file.
Fix the cause for all inputs. A change that only handles the tested values will be caught by extra tests and rejected.
Do not remove checks, hide errors, or change what correct cases return. Use the results of earlier attempts.
JSON: {"explanation": at most two plain sentences, "file": string, "before": string, "after": string, "refs": [ids]}
If no safe change is possible: {"explanation": why, "file": "", "before": "", "after": "", "refs": []}`;
const STYLE = {
  fixer_a: "Work from the most likely cause. Prefer the smallest change.",
  fixer_b: "Doubt the most likely cause. Check whether another given cause or another given file explains the evidence better. If not, write the clearest correct version of the faulty calculation.",
};
const SKEPTIC = `You are the skeptic of a debugging team. Try to break the proposed change. Look for special cases, rounding, other inputs, hidden errors and correct behavior that would change.
Give up to three extra inputs that would expose a weak fix. Use exactly the input names of the experiments, and values that a real user could send.
JSON: {"objection": the strongest doubt in one or two plain sentences, "severity": "serious" or "small", "extra_inputs": [objects], "refs": [ids]}`;
const REPORTER = `You are the reporter of a debugging team. Explain the result to a developer in at most five short, plain sentences: what fails, when, where the wrong value is created, and what the experiments showed.
Use only the given facts. Name the ID of the evidence for each claim. Do not say "proven" or "fixed" unless "finding" is "verified". State what was not tested.
JSON: {"report": string, "refs": [ids]}`;

const text = (v: unknown, name: string, max = 1500): string => {
  if (typeof v !== "string" || !v.trim()) throw new Error(`"${name}" is missing`);
  return v.trim().slice(0, max);
};
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 10) : []);

/** Keeps only inputs that the app's own form could receive. */
export function readInputs(raw: unknown, sample: Inputs): Inputs[] {
  if (!Array.isArray(raw)) return [];
  const names = Object.keys(sample);
  return raw.filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x))
    .filter((x) => names.every((n) => typeof x[n] === typeof sample[n] && String(x[n]).length <= 100) && Object.keys(x).length === names.length)
    .map((x) => Object.fromEntries(names.map((n) => [n, x[n] as Scalar]))).slice(0, 3);
}

export type Verify = typeof verifyProposal;

/**
 * Agents suggest and argue. Only the engine's experiments change a finding.
 * The two fixers work at the same time and do not see each other, so one mistake is not copied.
 */
export async function runTeam(inv: Investigation, manifest: Manifest, output: string, onEvent: (e: InvestigationEvent) => void, signal: AbortSignal, verify: Verify = verifyProposal): Promise<void> {
  const team: Team = { status: "running", round: 0, max_rounds: MAX_ROUNDS, messages: [], outcome: "The team is working", calls: 0, max_calls: MAX_CALLS, tokens: 0, max_tokens: MAX_TOKENS };
  inv.team = team;
  const step = (t: string) => onEvent({ type: "progress", step: t, at: new Date().toISOString() });
  const post = (from: TeamAgent, to: TeamMessage["to"], kind: TeamMessage["kind"], message: string, refs: string[] = [], proposal_id: string | null = null) => {
    const known = knownIds(inv);
    team.messages.push({ id: `m${team.messages.length + 1}`, at: new Date().toISOString(), round: team.round, from, to, kind, text: message, refs: refs.filter((r) => known.has(r)), proposal_id });
    step(`${from}: ${message}`);
  };
  const stopIfAsked = () => { if (signal.aborted) throw new AiError("Stopped"); };
  const sample = inv.experiments[0]!.inputs;
  const extras: Inputs[] = [];
  const attempts: { change: Pick<NewProposal, "file" | "before" | "after">; result: string }[] = [];

  try {
    const evidence = await describeEvidence(inv);
    step("The analyst is reading the evidence");
    const causes = await askJson(ANALYST, evidence, team, signal, (a) => {
      if (!Array.isArray(a.causes) || !a.causes.length) throw new Error('"causes" is empty');
      return a.causes.slice(0, 3).map((c: Record<string, unknown>) => ({ claim: text(c?.claim, "claim"), wrong_if: text(c?.would_be_wrong_if, "would_be_wrong_if"), refs: ids(c?.refs) }));
    });
    for (const c of causes) post("analyst", "team", "cause", `${c.claim} This would be wrong if: ${c.wrong_if}`, c.refs);

    let verified: Proposal | undefined;
    while (!verified && team.round < MAX_ROUNDS) {
      team.round++;
      stopIfAsked();
      step(`Round ${team.round}: two fixers are working separately`);
      const proposals: Proposal[] = [];
      const claimed = new Map<string, Promise<Proposal>>();
      const fix = async (who: "fixer_a" | "fixer_b") => {
        try {
          await askJson(`${FIXER}\n${STYLE[who]}`, { ...evidence, causes: causes.map((c) => c.claim), earlier_attempts: attempts }, team, signal, async (a) => {
            const explanation = text(a.explanation, "explanation", 600);
            if (a.file === "") return post(who, "team", "problem", `No safe change found. ${explanation}`, ids(a.refs));
            const change = { file: text(a.file, "file"), before: String(a.before ?? ""), after: String(a.after ?? ""), explanation };
            if (attempts.some((x) => x.change.file === change.file && x.change.before === change.before && x.change.after === change.after)) throw new Error("this change was already tested and failed");
            const key = JSON.stringify([change.file, change.before, change.after]);
            const same = claimed.get(key);
            if (same) return post(who, "team", "change", `Reached the same change independently. ${explanation}`, ids(a.refs), (await same).id);
            // Claimed before the first wait, because the other fixer can answer at the same moment.
            const adding = addProposal(inv, manifest, change, "ai");
            claimed.set(key, adding);
            const p = await adding.catch((e: Error) => { claimed.delete(key); throw e; });
            proposals.push(p);
            post(who, "skeptic", "change", explanation, ids(a.refs), p.id);
          });
        } catch (e) {
          if (signal.aborted || team.calls >= team.max_calls || team.tokens >= team.max_tokens) throw e;
          post(who, "team", "problem", (e as Error).message);
        }
      };
      const settled = await Promise.allSettled([fix("fixer_a"), fix("fixer_b")]);
      for (const s of settled) if (s.status === "rejected" && (!proposals.length || signal.aborted)) throw s.reason;
      if (!proposals.length) continue;

      const doubts = new Map<string, "serious" | "small">();
      for (const p of proposals) {
        stopIfAsked();
        step(`The skeptic is attacking ${p.id}`);
        try {
          const doubt = await askJson(SKEPTIC, { ...evidence, proposal: { id: p.id, diff: p.diff, explanation: p.explanation } }, team, signal, (a) => ({
            objection: text(a.objection, "objection", 800), severity: a.severity === "serious" ? "serious" as const : "small" as const, extra: readInputs(a.extra_inputs, sample), refs: ids(a.refs),
          }));
          doubts.set(p.id, doubt.severity);
          for (const x of doubt.extra) if (extras.length < 6 && !extras.some((e) => JSON.stringify(e) === JSON.stringify(x))) extras.push(x);
          post("skeptic", "engine", "objection", `${doubt.objection}${doubt.extra.length ? ` Also test: ${doubt.extra.map((x) => Object.entries(x).map(([k, v]) => `${k} ${v === "" ? "empty" : v}`).join(", ")).join("; ")}.` : ""}`, doubt.refs, p.id);
        } catch (e) {
          if (signal.aborted) throw e;
          post("skeptic", "team", "problem", `${p.id} was not reviewed: ${(e as Error).message}`, [], p.id);
        }
      }

      // A doubt changes the order. It never replaces the experiment.
      for (const p of [...proposals].sort((a, b) => Number(doubts.get(a.id) === "serious") - Number(doubts.get(b.id) === "serious"))) {
        stopIfAsked();
        await verify(inv, p, manifest, output, (e) => { if (e.type === "progress") onEvent(e); }, extras);
        const result = p.verification!.conclusion;
        post("engine", "team", "result", result, [], p.id);
        if (p.status === "verified") { verified = p; break; }
        attempts.push({ change: { file: p.file, before: p.before, after: p.after }, result });
      }
      await save(inv, output);
    }

    step("The reporter is writing the explanation");
    try {
      const report = await askJson(REPORTER, { ...evidence, finding: inv.finding, summary: inv.summary, limits: inv.limits, attempts, verified_change: verified ? { id: verified.id, diff: verified.diff, result: verified.verification!.conclusion } : null }, team, signal, (a) => ({ report: text(a.report, "report", 2000), refs: ids(a.refs) }));
      post("reporter", "team", "report", report.report, report.refs, verified?.id ?? null);
    } catch (e) { post("reporter", "team", "problem", (e as Error).message); }
    team.status = "finished";
    team.outcome = verified ? `${verified.id} passed every experiment in round ${team.round}. Its plan waits for your approval.` : attempts.length ? `No change passed the experiments in ${team.round} rounds. The failed attempts are listed.` : "The team found no change that could be tested.";
  } catch (e) {
    const stopped = signal.aborted;
    team.status = stopped ? "stopped" : "failed";
    team.outcome = stopped ? "You stopped the team. Finished experiments are kept." : (e as Error).message;
  }
  for (const p of inv.proposals) if (p.status === "running") Object.assign(p, { status: "waiting", verification: null });
  await save(inv, output);
  onEvent({ type: "done", step: team.outcome, at: new Date().toISOString() });
}
