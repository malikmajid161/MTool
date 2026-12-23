import type { Scalar } from "../../../contracts/evidence.ts";
import { ToolError } from "../types.ts";

const MAX_BODY = 5_000_000;
export interface Answer { status: number; ok: boolean; headers: [string, string][]; text: string; json: unknown; ms: number }

/** Lines such as "Accept: application/json". */
export function readHeaders(text: string | undefined): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of (text ?? "").split(/\r?\n/).filter((l) => l.trim())) {
    const m = /^([!#$%&'*+.^_`|~\w-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!m) throw new ToolError(`"${line.trim()}" is not a header. Write one per line, such as Accept: application/json`);
    headers[m[1]!] = m[2]!;
  }
  return headers;
}

export async function send(url: URL, o: { method?: string; headers?: Record<string, string>; body?: string; seconds?: number } = {}): Promise<Answer> {
  const started = performance.now();
  let response: Response;
  try {
    response = await fetch(url, { method: o.method ?? "GET", headers: o.headers ?? {}, ...(o.body !== undefined && { body: o.body }), redirect: "manual", signal: AbortSignal.timeout((o.seconds ?? 30) * 1000) });
  } catch (e) {
    const cause = (e as { cause?: { code?: string } }).cause?.code;
    throw new ToolError(cause === "ECONNREFUSED" ? `Nothing answers at ${url.host}. Start your app first` : cause === "ENOTFOUND" ? `The address ${url.hostname} does not exist` : (e as Error).name === "TimeoutError" ? `${url.host} did not answer within ${o.seconds ?? 30} seconds` : `The request failed: ${(e as Error).message}${cause ? ` (${cause})` : ""}`);
  }
  let text = "";
  const decoder = new TextDecoder();
  for await (const part of response.body ?? []) { text += decoder.decode(part as Uint8Array, { stream: true }); if (text.length > MAX_BODY) throw new ToolError("The answer is larger than 5 MB"); }
  let json: unknown;
  try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: response.status, ok: response.ok, headers: [...response.headers], text, json, ms: Math.round(performance.now() - started) };
}

/** Asks a service and explains refusals in the words of the service. */
export async function service(name: string, url: URL, headers: Record<string, string> = {}, o: { method?: string; body?: unknown; seconds?: number } = {}): Promise<unknown> {
  const a = await send(url, { ...o, headers: { Accept: "application/json", ...(o.body !== undefined && { "Content-Type": "application/json" }), ...headers }, ...(o.body !== undefined && { body: JSON.stringify(o.body) }) } as Parameters<typeof send>[1]);
  if (a.status === 401 || a.status === 403) throw new ToolError(`${name} refused the key or token`);
  if (a.status === 404) throw new ToolError(`${name} does not know ${url.pathname}. Check the address and the names`);
  if (!a.ok) throw new ToolError(`${name} answered with status ${a.status}: ${a.text.slice(0, 200)}`);
  if (a.json === undefined) throw new ToolError(`${url.host} did not answer like ${name}`);
  return a.json;
}

/** Values of an answer that later steps can use. The first entry of a list is reachable as "items.0.id". */
export function pathValues(body: unknown, prefix = "", depth = 0): Record<string, Scalar> {
  if (Array.isArray(body)) return Object.assign({ [`${prefix}length`]: body.length }, ...body.slice(0, 5).map((x, i) => x !== null && typeof x === "object" ? (depth > 5 ? {} : pathValues(x, `${prefix}${i}.`, depth + 1)) : { [`${prefix}${i}`]: x as Scalar }));
  if (!body || typeof body !== "object" || depth > 5) return {};
  return Object.assign({}, ...Object.entries(body).map(([k, v]) => (v !== null && typeof v === "object" ? pathValues(v, `${prefix}${k}.`, depth + 1) : { [`${prefix}${k}`]: v as Scalar })));
}
