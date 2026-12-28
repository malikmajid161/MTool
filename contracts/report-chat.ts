/**
 * Report-scoped chat contract. Endpoint: GET /api/examinations/:id/chat?q=<question> — Server-Sent Events.
 * The answer is grounded ONLY in that examination's findings and streamed. Opt-in: if no AI key is configured
 * the stream is a single `status{state:"off"}` then `done` (nothing is sent to any provider). Project text is
 * redacted before it leaves the server; the key stays server-side. A client disconnect cancels the provider call.
 *
 * Event order on success: status{ready} → sources{ids} → delta{text}* → done. On failure: … → error{message}.
 * Missing report → HTTP 404 before the stream opens; missing question → HTTP 400.
 */
export interface ChatEvent {
  kind: "status" | "sources" | "delta" | "done" | "error";
  /** status only: whether AI is ready or off. */
  state?: "ready" | "off";
  /** status/error: a human message (e.g. how to enable AI, or the provider error). */
  message?: string;
  /** sources only: the finding ids the answer is grounded in (cite targets in the report). */
  ids?: string[];
  /** delta only: the next chunk of the streamed answer. */
  text?: string;
}
