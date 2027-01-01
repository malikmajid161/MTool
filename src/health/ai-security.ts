/**
 * AI/LLM security detectors for JS/TS and Python code that calls LLM providers or runs agent tools.
 * Covers: unsanitized user input going into a prompt; LLM output going into eval/exec/shell;
 * API keys in code near provider clients; missing budget limits on loops.
 */
import type { SourceFile } from "./source.ts";
import type { Found } from "./tools.ts";
import { placeAt, isTest } from "./source.ts";

const at = (files: SourceFile[], file: string, line: number, title: string, why: string, fix: string, severity: "problem" | "warning" | "note" = "problem"): Found =>
  ({ area: "security", severity, title, why, fix, evidence: [`${file}:${line}`], place: placeAt(files, file, line), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);

const LLM_CALL = /\b(?:openai|anthropic|groq|cohere|mistral|gemini|ollama)[\.\[]|\.(?:completions|messages|chat|generate|embed)\s*\.\s*create\b|new\s+(?:OpenAI|Anthropic|Groq|Mistral|Cohere)\b/;
const USER_IN = /\breq\.(?:body|params|query|headers)|request\.(?:body|params|query|headers)|ctx\.(?:request|body)|event\.body|input\.query/;

function check(f: SourceFile, files: SourceFile[]): Found[] {
  const out: Found[] = [];
  const lines = f.text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const window = lines.slice(Math.max(0, i - 4), i + 6).join("\n");

    // Direct prompt built from user input
    if (LLM_CALL.test(window) && /\bmessages\s*:\s*\[|\bprompt\s*:/.test(line) && USER_IN.test(line)) {
      out.push(at(files, f.file, i + 1, "A prompt is built directly from user input with no instruction to treat it as data", "An attacker can add instructions that the model follows (prompt injection) — to leak context, call tools, or ignore your rules.", "Add a system message that says the user text is untrusted data, wrap the user text in clear delimiters, and strip instruction phrases you don't allow.", "warning"));
    }

    // LLM output piped into eval/exec/shell/run
    if (/\b(?:exec|execSync|spawn|spawnSync|eval)\s*\(\s*(?:text|completion|response|answer|output|reply|result|content|message|msg)\b/.test(line)) {
      out.push(at(files, f.file, i + 1, "LLM output is passed to eval, exec, or a shell", "A model can be tricked into emitting any string. Executing that string is remote code execution.", "Never run model output. Parse it as JSON and act only on the fields you expect, or restrict execution to a named allowlist of tool calls.", "problem"));
    }

    // Provider keys hardcoded in code near a provider client
    if (LLM_CALL.test(window)) {
      const keyLit = /(?:api[_-]?key|apiKey|authorization)\s*[:=]\s*["'`]((?:sk-|gsk_|sk_live_|Bearer\s+)[A-Za-z0-9_\-]{10,})["'`]/.exec(line);
      if (keyLit) out.push(at(files, f.file, i + 1, "An AI provider key is written in the code", "Anyone with the repo can spend against your account. The key is live until rotated.", "Read the key from process.env and rotate the exposed one at the provider.", "problem"));
    }

    // Unbounded loop around an LLM call
    if (LLM_CALL.test(window) && /\b(?:while\s*\(\s*true\s*\)|while\s+True:|for\s*\(\s*;;\s*\))/.test(window) && line.includes(".create") || (LLM_CALL.test(line) && /while\s*\(\s*true\s*\)|while\s+True:|for\s*\(\s*;;\s*\)/.test(lines.slice(Math.max(0, i - 6), i + 1).join("\n"))) ) {
      out.push(at(files, f.file, i + 1, "An LLM call runs inside an unbounded loop", "A small number of long answers can drain a paid account, and the loop can run forever on pathological input.", "Add a maximum iteration count and a token/time budget that stops the loop.", "warning"));
    }
  }
  return out;
}

export function aiSecurityChecks(files: SourceFile[]): Found[] {
  const found: Found[] = [];
  for (const f of files) {
    if (isTest(f.file)) continue;
    if (!/\.(?:[cm]?[jt]sx?|py)$/.test(f.file)) continue;
    found.push(...check(f, files));
  }
  return found;
}
