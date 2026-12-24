import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HOME = dirname(dirname(fileURLToPath(import.meta.url)));

/** Drive the MCP stdio server: send each request line, collect responses by id until `done` ids are all seen. */
function rpc(requests: object[], wantIds: (number | string)[], ms = 30_000): Promise<Map<unknown, any>> {
  return new Promise((resolve, reject) => {
    const child = spawn("node", ["--disable-warning=ExperimentalWarning", join(HOME, "src", "mcp.ts")], { cwd: HOME, env: { ...process.env } });
    const got = new Map<unknown, any>(); let buf = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("mcp timeout")); }, ms);
    child.stdout.on("data", (d) => {
      buf += d.toString();
      for (const line of buf.split("\n")) { const t = line.trim(); if (!t) continue; try { const m = JSON.parse(t); if (m.id !== undefined) got.set(m.id, m); } catch { /* partial */ } }
      buf = buf.slice(buf.lastIndexOf("\n") + 1);
      if (wantIds.every((i) => got.has(i))) { clearTimeout(timer); child.kill(); resolve(got); }
    });
    child.stderr.on("data", () => {});
    for (const r of requests) child.stdin.write(JSON.stringify(r) + "\n");
  });
}

test("MCP server: initialize, tools/list, and a read-only context tool call over stdio", async () => {
  const got = await rpc([
    { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "mtool_context", arguments: { folder: HOME } } },
  ], [1, 2, 3]);

  const init = got.get(1);
  assert.equal(init.result.protocolVersion, "2024-11-05", "initialize returns the protocol version");
  assert.equal(init.result.serverInfo.name, "mtool", "server identifies as mtool");

  const list = got.get(2).result.tools.map((t: any) => t.name);
  assert.deepEqual(list.sort(), ["mtool_context", "mtool_secrets", "mtool_survey"], "all three read-only tools are listed");

  const call = got.get(3).result;
  assert.ok(Array.isArray(call.content) && call.content[0].type === "text", "tools/call returns text content");
  const graph = JSON.parse(call.content[0].text);
  assert.ok(Array.isArray(graph.nodes) && graph.nodes.length > 0 && Array.isArray(graph.edges), "the context graph of Mtool's own source came back");
});

test("MCP server: a bad folder is a clean tool error, not a crash", async () => {
  const got = await rpc([
    { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "mtool_survey", arguments: { folder: "relative/not/absolute" } } },
  ], [1, 2]);
  const res = got.get(2).result;
  assert.equal(res.isError, true, "a bad folder returns isError, not a protocol crash");
  assert.match(res.content[0].text, /absolute path/i, "the message explains what was wrong");
});
