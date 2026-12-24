/**
 * Mtool as an MCP server (stdio, JSON-RPC 2.0) so other tools and agents can connect Mtool directly and get its
 * project analysis. Dependency-free: a minimal, correct subset of MCP (initialize, tools/list, tools/call) over
 * newline-delimited JSON on stdio — no SDK, matching the project's no-needless-dependency bar.
 *
 * v1 exposes READ-ONLY analysis only (survey, context graph, committed-secret scan). Nothing here mutates a
 * project or runs its code, so it is safe to connect to any client. Mutating flows (cleanup apply, fix) stay
 * behind the approval-gated HTTP API, never exposed to an arbitrary MCP client.
 *
 * Run: `node src/mcp.ts` (or `npm run mcp`). Connect from an MCP client as a stdio server with that command.
 */
import { createInterface } from "node:readline";
import { stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { realFolder } from "./project.ts";

const PROTOCOL = "2024-11-05";
const folderSchema = { type: "object", properties: { folder: { type: "string", description: "Absolute path of the project folder to analyse" } }, required: ["folder"] } as const;

const TOOLS = [
  { name: "mtool_survey", description: "Survey a project folder: its languages, frameworks, layout, services and clutter. Reads only, runs nothing.", inputSchema: folderSchema },
  { name: "mtool_context", description: "Build the cross-file context graph from real import statements: file→file edges, blast radius, orphan files, import cycles and hub modules. No guessing, nothing run.", inputSchema: folderSchema },
  { name: "mtool_secrets", description: "Scan recent git history for secrets that were ever committed. Values are masked (never returned raw).", inputSchema: { type: "object", properties: { folder: folderSchema.properties.folder, max_commits: { type: "number", description: "How many recent commits to scan (default 300)" } }, required: ["folder"] } },
];

function send(msg: unknown) { process.stdout.write(JSON.stringify(msg) + "\n"); }
const ok = (id: unknown, result: unknown) => send({ jsonrpc: "2.0", id, result });
const fail = (id: unknown, code: number, message: string) => send({ jsonrpc: "2.0", id, error: { code, message } });
const textResult = (id: unknown, data: unknown) => ok(id, { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });

/** Validate a client-supplied folder the same way the HTTP routes do: absolute, real, a directory. */
async function validFolder(raw: unknown): Promise<string | null> {
  if (typeof raw !== "string" || !isAbsolute(raw.trim())) return null;
  const real = realFolder(raw.trim());
  try { return (await stat(real)).isDirectory() ? real : null; } catch { return null; }
}

async function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  const folder = await validFolder(args.folder);
  if (!folder) throw new Error("Give `folder` as the absolute path of an existing project folder");
  if (name === "mtool_survey") { const { survey } = await import("./agent/survey.ts"); return survey(folder); }
  if (name === "mtool_context") { const { contextGraph } = await import("./agent/context-graph.ts"); return contextGraph(folder); }
  if (name === "mtool_secrets") { const { scanHistory } = await import("./agent/secret-history.ts"); const max = typeof args.max_commits === "number" && args.max_commits > 0 && args.max_commits <= 2000 ? args.max_commits : 300; return scanHistory(folder, max); }
  throw new Error(`Unknown tool: ${name}`);
}

async function handle(req: { id?: unknown; method?: string; params?: Record<string, unknown> }): Promise<void> {
  const { id, method, params } = req;
  if (method === "initialize") return ok(id, { protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: "mtool", version: "1.0.0" } });
  if (method === "notifications/initialized" || method === "notifications/cancelled") return; // notifications: no reply
  if (method === "ping") return ok(id, {});
  if (method === "tools/list") return ok(id, { tools: TOOLS });
  if (method === "tools/call") {
    const name = params?.name as string, args = (params?.arguments as Record<string, unknown>) ?? {};
    try { textResult(id, await callTool(name, args)); }
    catch (e) { ok(id, { isError: true, content: [{ type: "text", text: (e as Error).message }] }); } // tool errors ride in the result, per MCP
    return;
  }
  if (id !== undefined) fail(id, -32601, `Method not found: ${method}`); // ignore unknown notifications silently
}

const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => { const t = line.trim(); if (!t) return; let req; try { req = JSON.parse(t); } catch { return; } void handle(req); });
rl.on("close", () => process.exit(0));
