/**
 * Language-aware static security detectors. Each rule follows the same contract:
 * parse when possible (JS/TS via @babel/parser), match on AST; else a guarded regex.
 * Returns findings with a file+line `place`, never a vague "somewhere" claim.
 *
 * Coverage: batch 1 — Path Traversal, Command Injection, XSS (innerHTML/dangerouslySetInnerHTML),
 * Unsafe Dynamic Code (eval / new Function / setTimeout(string)), Insecure Random for secrets.
 */
import { parse } from "@babel/parser";
import type { SourceFile } from "./source.ts";
import { isTest, placeAt } from "./source.ts";
import type { Found } from "./tools.ts";

type Node = { type: string; start: number; end: number; loc?: { start: { line: number } }; [k: string]: unknown };
const JS = /\.(?:[cm]?[jt]s|[jt]sx)$/;

function tree(file: string, text: string): Node | null {
  const plugins: ("typescript" | "jsx")[] = /\.[cm]?ts$/.test(file) ? ["typescript"] : file.endsWith(".tsx") ? ["typescript", "jsx"] : ["jsx"];
  try { return parse(text, { sourceType: "unambiguous", plugins, errorRecovery: true }).program as unknown as Node; } catch { return null; }
}
function* walk(n: Node): Generator<Node> { yield n; for (const [k, v] of Object.entries(n)) { if (k === "loc" || k === "extra" || k.endsWith("Comments")) continue; for (const c of Array.isArray(v) ? v : [v]) if (c && typeof (c as Node).type === "string") yield* walk(c as Node); } }
const lineOf = (n: Node, text: string) => n.loc?.start.line ?? text.slice(0, n.start).split("\n").length;
const calleeName = (n: Node): string => {
  const c = n.callee as Node | undefined; if (!c) return "";
  if (c.type === "Identifier") return String(c.name);
  if (c.type === "MemberExpression") { const p = c.property as Node; return p?.type === "Identifier" ? String(p.name) : ""; }
  return "";
};
const memberRoot = (n: Node): string => n.type === "Identifier" ? String(n.name) : n.type === "MemberExpression" ? memberRoot(n.object as Node) : "";
const isStringLiteral = (n: Node | undefined) => !!n && (n.type === "StringLiteral" || (n.type === "TemplateLiteral" && (n.expressions as Node[]).length === 0));
const looksLikeUserInput = (n: Node | undefined, text: string): boolean => {
  if (!n) return false;
  if (n.type === "Identifier") { const name = String(n.name); return /^(?:input|user|arg|query|params|body|request|req|url|path|name|id|file|cmd|command)$/i.test(name); }
  if (n.type === "MemberExpression") {
    const excerpt = text.slice(n.start, n.end);
    return /\b(?:req|request|ctx|context)\.(?:params|query|body|headers|cookies|url|path)\b|\bprocess\.argv\b|\bwindow\.location\b|\blocation\.(?:href|search|hash|pathname)\b|\bdocument\.URL\b/.test(excerpt);
  }
  if (n.type === "BinaryExpression" && n.operator === "+") return looksLikeUserInput(n.left as Node, text) || looksLikeUserInput(n.right as Node, text);
  if (n.type === "TemplateLiteral") return (n.expressions as Node[]).some((e) => looksLikeUserInput(e, text));
  if (n.type === "CallExpression") { const callee = n.callee as Node; const name = calleeName(n); return name === "from" || /^(?:JSON|Buffer|Array|Object)$/i.test(memberRoot(callee)) ? false : looksLikeUserInput(callee, text); }
  return false;
};

/** Path Traversal: fs.readFile/createReadStream/openSync/etc. called with user input, and no `path.resolve(...).startsWith(root)` containment nearby. */
function pathTraversal(file: string, text: string, ast: Node): Found[] {
  const found: Found[] = [];
  const IO = new Set(["readFile", "readFileSync", "createReadStream", "writeFile", "writeFileSync", "createWriteStream", "unlink", "unlinkSync", "rm", "rmSync", "open", "openSync"]);
  for (const n of walk(ast)) {
    if (n.type !== "CallExpression") continue;
    const name = calleeName(n), args = n.arguments as Node[]; if (!IO.has(name) || !args.length) continue;
    const root = memberRoot(n.callee as Node); if (root !== "fs" && root !== "fsPromises" && root !== "promises" && root !== "fsp") continue;
    if (!looksLikeUserInput(args[0], text)) continue;
    const excerpt = text.slice(Math.max(0, n.start - 600), n.end + 200);
    if (/path\.resolve\([^)]*\)\s*\.startsWith\(|\.normalize\(|path\.isAbsolute\(/.test(excerpt)) continue; // looks guarded
    found.push({ area: "security", severity: "problem", title: "A file path comes from user input without a safe-path check", why: "An attacker can ask for files outside the project folder (path traversal), such as `../../etc/passwd`.", fix: "Resolve the path and require it to start with a fixed project folder. Reject anything else.", evidence: [`fs.${name}(…) at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
  }
  return found;
}

/** Command Injection: child_process.exec/spawn/execSync with a string built from user input. */
function commandInjection(file: string, text: string, ast: Node): Found[] {
  const found: Found[] = [];
  const DANGER = new Set(["exec", "execSync", "execFile", "execFileSync", "spawn", "spawnSync"]);
  for (const n of walk(ast)) {
    if (n.type !== "CallExpression") continue;
    const callee = n.callee as Node;
    const args = n.arguments as Node[];
    let named = "";
    if (callee.type === "Identifier" && DANGER.has(String(callee.name))) named = String(callee.name);
    else if (callee.type === "MemberExpression") {
      const root = memberRoot(callee), p = callee.property as Node, pname = p?.type === "Identifier" ? String(p.name) : "";
      if (DANGER.has(pname) && (root === "child_process" || root === "cp" || root === "childProcess")) named = pname;
    }
    if (!named || !args.length) continue;
    const name = named;
    // exec/execSync take one string; spawn/spawnSync take the command and an args array — both dangerous if built from input.
    if (!looksLikeUserInput(args[0], text) && !(args[1] && args[1].type === "ArrayExpression" && (args[1].elements as (Node | null)[]).some((e) => e && looksLikeUserInput(e, text)))) continue;
    found.push({ area: "security", severity: "problem", title: "A shell command is built from user input", why: "An attacker can add shell operators (`;`, `&&`, `|`) to run their own commands (command injection).", fix: `Use the argument-array form of spawn or execFile, and pass the value as an array entry. Never build a string with user input for exec.`, evidence: [`child_process.${name}(…) at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
  }
  return found;
}

/** XSS: x.innerHTML = user, x.outerHTML = user, dangerouslySetInnerHTML={{__html: user}}. */
function xss(file: string, text: string, ast: Node): Found[] {
  const found: Found[] = [];
  for (const n of walk(ast)) {
    if (n.type === "AssignmentExpression" && n.operator === "=") {
      const left = n.left as Node;
      if (left.type === "MemberExpression") {
        const prop = left.property as Node, name = prop?.type === "Identifier" ? String(prop.name) : "";
        if ((name === "innerHTML" || name === "outerHTML") && !isStringLiteral(n.right as Node) && looksLikeUserInput(n.right as Node, text)) {
          found.push({ area: "security", severity: "problem", title: `${name} is set from user input`, why: "A page can run an attacker's script on visitors (cross-site scripting).", fix: `Set textContent instead, or sanitize the HTML with a library such as DOMPurify.`, evidence: [`.${name} = … at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
        }
      }
    }
    if (n.type === "JSXAttribute") {
      const nm = (n.name as Node); if (nm?.type !== "JSXIdentifier" || String(nm.name) !== "dangerouslySetInnerHTML") continue;
      const val = (n.value as Node | null); if (val?.type !== "JSXExpressionContainer") continue;
      const expr = val.expression as Node; if (expr.type !== "ObjectExpression") continue;
      const prop = (expr.properties as Node[]).find((p) => p.type === "ObjectProperty" && ((p.key as Node).type === "Identifier" ? (p.key as Node).name === "__html" : false) && !isStringLiteral(p.value as Node));
      if (prop && looksLikeUserInput((prop as unknown as { value: Node }).value, text)) {
        found.push({ area: "security", severity: "problem", title: "dangerouslySetInnerHTML receives user input", why: "The attacker's script runs inside the page (cross-site scripting).", fix: "Render as text inside an element, or sanitize the HTML with a library such as DOMPurify before passing it in.", evidence: [`dangerouslySetInnerHTML at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
      }
    }
  }
  return found;
}

/** Unsafe dynamic code: eval, new Function, setTimeout/setInterval with a string. */
function unsafeDynamicCode(file: string, text: string, ast: Node): Found[] {
  const found: Found[] = [];
  for (const n of walk(ast)) {
    if (n.type === "CallExpression") {
      const callee = n.callee as Node, args = n.arguments as Node[];
      if (callee.type === "Identifier" && String(callee.name) === "eval") {
        found.push({ area: "security", severity: "problem", title: "eval is called", why: "Any string passed to eval runs as code. With user input this is a remote-code-execution hole; even without, it blocks optimisation and static analysis.", fix: "Remove eval. Use a real parser, JSON.parse, or a restricted expression evaluator.", evidence: [`eval(…) at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
      }
      if (callee.type === "Identifier" && (String(callee.name) === "setTimeout" || String(callee.name) === "setInterval") && args[0]?.type === "StringLiteral") {
        found.push({ area: "security", severity: "problem", title: `${String((callee as Node).name)} is called with a string, which runs as code`, why: "The string is eval'd at the interval's trigger time. A changing value there becomes remote code execution.", fix: "Pass a function instead of a string.", evidence: [`${String((callee as Node).name)}("…") at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
      }
    }
    if (n.type === "NewExpression" && (n.callee as Node).type === "Identifier" && String((n.callee as Node).name) === "Function") {
      found.push({ area: "security", severity: "problem", title: "new Function(...) is used", why: "Any string passed to it runs as code, the same as eval. With user input it is remote code execution.", fix: "Remove new Function. Use a proper function, a parser, or a restricted expression evaluator.", evidence: [`new Function(…) at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
    }
  }
  return found;
}

/** Math.random used where a cryptographic value is stored into: token, secret, code, password, nonce, id that becomes auth. */
function insecureRandom(file: string, text: string, ast: Node): Found[] {
  const found: Found[] = [];
  for (const n of walk(ast)) {
    if (n.type !== "CallExpression") continue;
    const callee = n.callee as Node;
    if (callee?.type !== "MemberExpression") continue;
    const obj = callee.object as Node, prop = callee.property as Node;
    if (obj?.type !== "Identifier" || String(obj.name) !== "Math") continue;
    if (prop?.type !== "Identifier" || String(prop.name) !== "random") continue;
    // Look at the enclosing context: is this written into a variable whose name says it is a security-sensitive value?
    const NEAR = /\b(?:token|secret|password|passcode|apikey|api[_-]?key|session[_-]?id|reset[_-]?code|otp|nonce|csrf|salt|cookie|authcode)\b/i;
    const window = text.slice(Math.max(0, n.start - 200), n.end + 20);
    if (!NEAR.test(window)) continue;
    found.push({ area: "security", severity: "warning", title: "Math.random is used for a value that protects access", why: "Math.random is predictable. An attacker can guess the next value, which means guessed tokens/codes/session IDs.", fix: `Use crypto.randomBytes / crypto.randomUUID (Node) or crypto.getRandomValues (browser).`, evidence: [`Math.random() near a security word at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
  }
  return found;
}

export function securityChecks(files: SourceFile[]): Found[] {
  const found: Found[] = [];
  for (const f of files) {
    if (!JS.test(f.file) || isTest(f.file)) continue;
    const ast = tree(f.file, f.text); if (!ast) continue;
    found.push(...pathTraversal(f.file, f.text, ast));
    found.push(...commandInjection(f.file, f.text, ast));
    found.push(...xss(f.file, f.text, ast));
    found.push(...unsafeDynamicCode(f.file, f.text, ast));
    found.push(...insecureRandom(f.file, f.text, ast));
  }
  return found;
}
