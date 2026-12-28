import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { reportChat, type ChatEvent } from "../src/team/report-chat.ts";

// A tiny fake OpenAI/Groq endpoint that streams two content chunks then a usage frame then [DONE].
function fakeGroq(): Promise<{ url: string; close: () => void }> {
  return new Promise((resolve) => {
    const server: Server = createServer((req, res) => {
      let body = ""; req.on("data", (d) => (body += d));
      req.on("end", () => {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write('data: {"choices":[{"delta":{"content":"The report "}}]}\n\n');
        res.write('data: {"choices":[{"delta":{"content":"flags SQL injection [p1]."}}]}\n\n');
        res.write('data: {"choices":[{"delta":{}}],"usage":{"total_tokens":42}}\n\n');
        res.write("data: [DONE]\n\n");
        res.end();
      });
    });
    server.listen(0, "127.0.0.1", () => { const a = server.address() as { port: number }; resolve({ url: `http://127.0.0.1:${a.port}`, close: () => server.close() }); });
  });
}

const examination = {
  folder: "/tmp/x", runs: false, problems: [
    { id: "p1", title: "SQL injection in the users query", why: "User input is put into the SQL string", fix: "Use a parameterised query", place: { file: "db.js", line: 10 }, severity: "problem", evidence: [], more_places: [] },
    { id: "p2", title: "No timeout on the HTTP call", why: "A hung upstream blocks forever", fix: "Add a timeout", place: { file: "api.js", line: 4 }, severity: "warning", evidence: [], more_places: [] },
  ],
} as never;

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void>): Promise<void> {
  const saved: Record<string, string | undefined> = {};
  for (const k of Object.keys(vars)) { saved[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  return fn().finally(() => { for (const k of Object.keys(vars)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });
}

test("report chat streams a grounded answer from a (fake) provider, with cited sources", async () => {
  const groq = await fakeGroq();
  await withEnv({ MTOOL_AI_URL: groq.url, MTOOL_AI_KEY: "test-key", GROQ_API_KEY: undefined }, async () => {
    const events: ChatEvent[] = [];
    await reportChat(examination, "is there a sql injection?", (e) => events.push(e), new AbortController().signal);
    const kinds = events.map((e) => e.kind);
    assert.ok(events.some((e) => e.kind === "status" && e.state === "ready"), "status ready first");
    const sources = events.find((e) => e.kind === "sources");
    assert.ok(sources && sources.ids?.includes("p1"), "the SQLi finding p1 is retrieved and cited as a source");
    const deltas = events.filter((e) => e.kind === "delta");
    assert.ok(deltas.length >= 2, `multiple deltas streamed before done (got ${deltas.length})`);
    assert.ok(kinds.indexOf("done") === kinds.length - 1, "done is the last event");
    assert.match(deltas.map((d) => d.text).join(""), /\[p1\]/, "the streamed answer cites the finding id");
  });
  groq.close();
});

test("report chat is cleanly off when no key is configured — never calls out", async () => {
  await withEnv({ MTOOL_AI_URL: undefined, MTOOL_AI_KEY: undefined, GROQ_API_KEY: undefined }, async () => {
    const events: ChatEvent[] = [];
    await reportChat(examination, "anything", (e) => events.push(e), new AbortController().signal);
    assert.deepEqual(events.map((e) => e.kind), ["status", "done"], "off → status then done, nothing streamed");
    assert.equal(events[0]!.state, "off", "status reports off");
    assert.match(events[0]!.message ?? "", /GROQ_API_KEY/, "and tells the user how to turn it on");
  });
});
