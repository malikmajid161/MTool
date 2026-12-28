/**
 * Report-scoped chat: answer questions about ONE examination, grounded only in that report's findings, with the
 * answer streamed token by token. This is not a free chatbot — the model is given only the matched findings and
 * told to cite their ids and to say when the report does not cover something. Opt-in: off (and says so) unless a
 * key is configured. Project text is redacted before it leaves the server; credentials stay server-side.
 */
import type { Examination, ExaminedProblem } from "../../contracts/examination.ts";
import type { ChatEvent } from "../../contracts/report-chat.ts";
export type { ChatEvent };
import { streamChat, aiState, hideSecrets, type Budget, type Message } from "./client.ts";


/** Deterministic local retrieval: the findings whose text overlaps the question most (no model involved). */
function relevant(e: Examination, question: string): ExaminedProblem[] {
  const words = [...new Set((question.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? []))];
  const scored = e.problems.map((p) => {
    const hay = `${p.title} ${p.why} ${p.fix} ${p.place?.file ?? ""}`.toLowerCase();
    return { p, score: words.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0) };
  });
  const hits = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).map((s) => s.p);
  return (hits.length ? hits : e.problems).slice(0, 8); // no keyword hit → fall back to the top findings
}

/** Stream a grounded answer to `question` about examination `e`. Emits status→sources→delta*→done, or error. */
export async function reportChat(e: Examination, question: string, onEvent: (ev: ChatEvent) => void, signal: AbortSignal): Promise<void> {
  const ai = aiState();
  if (ai.status === "off" || !ai.model) { onEvent({ kind: "status", state: "off", message: ai.message }); onEvent({ kind: "done" }); return; }
  onEvent({ kind: "status", state: "ready", message: `Answering from this report with ${ai.model}` });
  const picked = relevant(e, question);
  onEvent({ kind: "sources", ids: picked.map((p) => p.id) });
  const context = picked.map((p) => ({ id: p.id, title: p.title, why: p.why, fix: p.fix, where: p.place ? `${p.place.file}:${p.place.line}` : null, severity: p.severity }));
  const system = `You answer questions about one code-examination report. Use ONLY the findings given below; never invent facts or go beyond them. When you refer to a finding, cite its id in square brackets, e.g. [${picked[0]?.id ?? "p1"}]. If the report does not cover the question, say that plainly. Be brief.`;
  const messages: Message[] = [
    { role: "system", content: system },
    { role: "user", content: hideSecrets(JSON.stringify({ question: String(question).slice(0, 2000), findings: context })) },
  ];
  const budget: Budget = { calls: 0, max_calls: 2, tokens: 0, max_tokens: 20_000 };
  try {
    const full = await streamChat(messages, budget, signal, (text) => onEvent({ kind: "delta", text }));
    if (!full) onEvent({ kind: "delta", text: "The model returned no answer." });
    onEvent({ kind: "done" });
  } catch (err) {
    if (signal.aborted) return; // client left; nothing more to send
    onEvent({ kind: "error", message: (err as Error).message });
  }
}
