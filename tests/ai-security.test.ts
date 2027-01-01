import assert from "node:assert/strict";
import { test } from "node:test";
import { aiSecurityChecks } from "../src/health/ai-security.ts";
const f = (file: string, text: string) => ({ file, text, lines: text.split("\n") });
const titles = (text: string, file = "app.ts") => aiSecurityChecks([f(file, text)]).map((p) => p.title);

test("prompt built from req.body.prompt is flagged as injection surface", () => {
  const t = titles(`import OpenAI from "openai"; const openai = new OpenAI();\napp.post("/ask", async (req, res) => { const r = await openai.chat.completions.create({ model: "gpt-4", messages: [{ role: "user", content: req.body.prompt }] }); res.json(r); });\n`);
  assert.ok(t.some((x) => /prompt is built directly from user input/.test(x)));
});

test("LLM output piped into exec is flagged as RCE", () => {
  const t = titles(`const completion = await openai.chat.completions.create({...}); const text = completion.choices[0].message.content; exec(text, cb);\n`);
  assert.ok(t.some((x) => /LLM output is passed to eval, exec, or a shell/.test(x)), t.join("|"));
});

test("hardcoded provider key near a provider client is flagged", () => {
  const t = titles(`import OpenAI from "openai";\nconst openai = new OpenAI({ apiKey: "sk-abcdef1234567890ABCDEFGH" });\n`);
  assert.ok(t.some((x) => /AI provider key is written in the code/.test(x)), t.join("|"));
});

test("LLM call inside while(true) is a budget risk", () => {
  const t = titles(`while (true) { const r = await openai.chat.completions.create({...}); if (done(r)) break; }\n`);
  assert.ok(t.some((x) => /unbounded loop/.test(x)));
});
