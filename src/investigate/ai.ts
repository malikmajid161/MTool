import type { Investigation, InvestigationEvent } from "../../contracts/investigation.ts";
import type { Manifest } from "../manifest.ts";
import { askJson, type Budget } from "../team/client.ts";
import { describeEvidence } from "../team/evidence.ts";
import { save } from "./investigate.ts";
import { addProposal } from "./verify.ts";

const SYSTEM = `You propose one small fix for a software failure.
JSON: {"explanation": at most two plain sentences, "file": string, "before": string, "after": string}
"before" must be copied exactly from the given file, including spaces and line breaks, and must appear once in it.
Fix the cause for all inputs. Do not special-case the tested values.
If the evidence is not enough: {"explanation": why, "file": "", "before": "", "after": ""}`;

/** Asks for one change. The developer reads the diff and decides whether it runs. */
export async function askAi(inv: Investigation, manifest: Manifest, output: string, onEvent: (e: InvestigationEvent) => void = () => {}, signal: AbortSignal = new AbortController().signal): Promise<void> {
  const budget: Budget = { calls: 0, max_calls: 4, tokens: 0, max_tokens: 40_000 };
  Object.assign(inv.ai, { status: "running", message: `Waiting for ${inv.ai.model}` });
  onEvent({ type: "progress", step: inv.ai.message, at: new Date().toISOString() });
  try {
    const message = await askJson(SYSTEM, await describeEvidence(inv), budget, signal, async (a) => {
      if (a.file === "") return `The AI found no safe change: ${String(a.explanation)}`;
      await addProposal(inv, manifest, { file: a.file as string, before: a.before as string, after: a.after as string, explanation: a.explanation as string }, "ai");
      return "The AI proposed a change. Read it before you run it";
    });
    Object.assign(inv.ai, { status: "ready", message });
  } catch (e) { Object.assign(inv.ai, { status: "failed", message: (e as Error).message }); }
  inv.ai.calls += budget.calls;
  inv.ai.tokens += budget.tokens;
  await save(inv, output);
  onEvent({ type: "done", step: inv.ai.message, at: new Date().toISOString() });
}
