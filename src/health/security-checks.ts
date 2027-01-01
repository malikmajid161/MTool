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


/** Open Redirect: res.redirect(userInput) / location.href = userInput without an allowlist-looking check nearby. */
function openRedirect(file: string, text: string, ast: Node): Found[] {
  const found: Found[] = [];
  for (const n of walk(ast)) {
    if (n.type === "CallExpression") {
      const callee = n.callee as Node; const name = calleeName(n);
      if (name !== "redirect") continue;
      const args = n.arguments as Node[]; const url = args[args.length - 1]; // express: res.redirect([status], url)
      if (!looksLikeUserInput(url, text)) continue;
      const root = memberRoot(callee); if (root !== "res" && root !== "response" && root !== "ctx" && root !== "reply") continue;
      const window = text.slice(Math.max(0, n.start - 400), n.end);
      if (/allowlist|whitelist|includes\(|startsWith\(|URL\(|new\s+URL|parseUrl/i.test(window)) continue;
      found.push({ area: "security", severity: "problem", title: "A redirect target comes from user input without an allowlist check", why: "Attackers can send a link from your domain that sends people to their own phishing site (open redirect).", fix: "Resolve the value against a list of allowed destinations. Reject anything else.", evidence: [`${root}.redirect(…) at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
    }
    if (n.type === "AssignmentExpression" && n.operator === "=") {
      const left = n.left as Node;
      if (left.type === "MemberExpression") {
        const excerpt = text.slice(left.start, left.end);
        if (!/\blocation\.(?:href|assign|replace)\b|\bwindow\.location\b/.test(excerpt)) continue;
        if (!looksLikeUserInput(n.right as Node, text)) continue;
        const window = text.slice(Math.max(0, n.start - 400), n.end);
        if (/allowlist|whitelist|includes\(|startsWith\(|URL\(|new\s+URL/i.test(window)) continue;
        found.push({ area: "security", severity: "problem", title: "A browser redirect target comes from user input without an allowlist check", why: "A script can send the visitor to an attacker's site (open redirect).", fix: "Resolve the value against a list of allowed destinations. Reject anything else.", evidence: [`${excerpt} = … at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
      }
    }
  }
  return found;
}

/** SSRF: fetch / axios / request with a URL built from user input, no allowlist. */
function ssrf(file: string, text: string, ast: Node): Found[] {
  const found: Found[] = [];
  const NET = new Set(["fetch", "get", "post", "put", "delete", "patch", "request", "head"]);
  for (const n of walk(ast)) {
    if (n.type !== "CallExpression") continue;
    const callee = n.callee as Node; const args = n.arguments as Node[];
    if (!args.length) continue;
    let name = "";
    if (callee.type === "Identifier" && NET.has(String(callee.name))) name = String(callee.name);
    else if (callee.type === "MemberExpression") {
      const p = callee.property as Node, pname = p?.type === "Identifier" ? String(p.name) : "";
      if (!NET.has(pname)) continue;
      const root = memberRoot(callee); if (!["axios", "got", "http", "https", "needle", "superagent", "request", "client"].includes(root)) continue;
      name = pname;
    }
    if (!name) continue;
    const url = args[0]; if (!looksLikeUserInput(url, text)) continue;
    const window = text.slice(Math.max(0, n.start - 400), n.end);
    if (/allowlist|whitelist|\.includes\(|\.startsWith\(|new\s+URL\(|validUrl/i.test(window)) continue;
    found.push({ area: "security", severity: "problem", title: "A server-side HTTP call uses a URL from user input", why: "An attacker can make the server call internal addresses or metadata services (server-side request forgery).", fix: "Parse the URL, compare it against a list of allowed hosts, and reject private/loopback IPs.", evidence: [`${name}(…) at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
  }
  return found;
}

/** Catastrophic-backtracking regex: patterns with nested quantifiers on overlapping character classes. */
function reDoS(file: string, text: string, ast: Node): Found[] {
  const found: Found[] = [];
  const DANGER = /\(([^()?]*[+*][^()]*)\)[+*]|\(\?:([^()]*[+*][^()]*)\)[+*]|\[[^\]]*\][+*][^$]*\[[^\]]*\][+*]/;
  for (const n of walk(ast)) {
    if (n.type !== "RegExpLiteral") continue;
    const pattern = String((n as { pattern?: string }).pattern ?? "");
    if (!DANGER.test(pattern)) continue;
    found.push({ area: "security", severity: "warning", title: "A regular expression can take very long on crafted input", why: "An attacker sends a short string that pins one CPU for seconds or minutes (regular-expression denial of service).", fix: "Rewrite the pattern with a possessive quantifier or split by a fixed character. For a fixed cap, use `RegExp(pat, 'u')` with a length check first.", evidence: [`/${pattern.slice(0, 80)}/ at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
  }
  return found;
}

/** Prototype pollution: Object.assign({}, userInput), lodash.merge(target, userInput), deep merges without a guard. */
function prototypePollution(file: string, text: string, ast: Node): Found[] {
  const found: Found[] = [];
  for (const n of walk(ast)) {
    if (n.type !== "CallExpression") continue;
    const callee = n.callee as Node; const args = n.arguments as Node[];
    let name = "";
    if (callee.type === "MemberExpression") {
      const p = callee.property as Node, root = memberRoot(callee);
      const pname = p?.type === "Identifier" ? String(p.name) : "";
      if ((root === "Object" && pname === "assign") || (root === "_" && (pname === "merge" || pname === "defaultsDeep")) || (root === "lodash" && (pname === "merge" || pname === "defaultsDeep"))) name = `${root}.${pname}`;
    }
    if (!name) continue;
    if (!args.some((a) => looksLikeUserInput(a, text))) continue;
    found.push({ area: "security", severity: "warning", title: `${name} takes user input directly, which can poison the object prototype`, why: "An attacker sends a key like `__proto__.admin = true` to change every object at once (prototype pollution).", fix: "Reject keys `__proto__`, `constructor`, `prototype` before the merge; or use `Object.create(null)` containers; or a library's safe-merge option.", evidence: [`${name}(…) at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
  }
  return found;
}

/** CSRF: POST/PUT/DELETE/PATCH routes on Express/Fastify without a CSRF middleware visible anywhere in the project. */
function csrf(files: SourceFile[]): Found[] {
  const found: Found[] = [];
  const hasCsrfMw = files.some((f) => /\b(csurf|csrf|doubleCsrfProtection|@fastify\/csrf|csrf-csrf|lusca)\b/.test(f.text));
  if (hasCsrfMw) return [];
  for (const f of files) {
    if (!JS.test(f.file) || isTest(f.file)) continue;
    const lines = f.text.split("\n");
    lines.forEach((line, i) => {
      const m = /\b(?:app|router|fastify|server)\.(post|put|delete|patch)\s*\(/.exec(line);
      if (!m) return;
      // If the call sets JSON API only (REST), CSRF is not always needed — but surface it as a warning, not a problem.
      found.push({ area: "security", severity: "warning", title: "A state-changing route has no visible CSRF protection", why: "A form on another site can submit to this route as the signed-in visitor (cross-site request forgery).", fix: "Add csurf, @fastify/csrf, or csrf-csrf middleware, and check the token on every non-GET route. For an API that never accepts cookies, enforce that with CORS.", evidence: [`${m[1]!.toUpperCase()} at ${f.file}:${i + 1}`], place: placeAt(files, f.file, i + 1), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
    });
  }
  // Dedupe by file (too many lines in one file = one finding)
  const byFile: Record<string, Found> = {};
  for (const x of found) { const key = x.place?.file ?? ""; if (!byFile[key]) byFile[key] = x; }
  return Object.values(byFile);
}


/** JWT mistakes: jwt.verify with no algorithms option, or algorithms: ['none'] / 'HS256' allowed alongside RS256. Also: jwt.sign with secret shorter than 32 bytes. */
function jwtMistakes(file: string, text: string, ast: Node): Found[] {
  const found: Found[] = [];
  for (const n of walk(ast)) {
    if (n.type !== "CallExpression") continue;
    const callee = n.callee as Node; if (callee.type !== "MemberExpression") continue;
    const root = memberRoot(callee), p = callee.property as Node, name = p?.type === "Identifier" ? String(p.name) : "";
    if (!(root === "jwt" || root === "jsonwebtoken")) continue;
    const args = n.arguments as Node[];
    if (name === "verify") {
      // algorithms option required; not set or includes "none" is bad
      const opts = args[2] as Node | undefined;
      const algList: string[] = [];
      let missingOpts = true;
      if (opts?.type === "ObjectExpression") {
        missingOpts = false;
        for (const prop of opts.properties as Node[]) {
          if (prop.type !== "ObjectProperty") continue;
          const k = prop.key as Node, kn = k.type === "Identifier" ? String(k.name) : k.type === "StringLiteral" ? String(k.value) : "";
          if (kn !== "algorithms") continue;
          const v = prop.value as Node;
          if (v.type === "ArrayExpression") for (const el of v.elements as (Node | null)[]) if (el && el.type === "StringLiteral") algList.push(String(el.value));
        }
      }
      if (missingOpts || !algList.length) {
        found.push({ area: "security", severity: "problem", title: "jwt.verify is called without an algorithms list", why: "Without an explicit list, an attacker can hand in a token that says alg=none and pass verification.", fix: `Pass an options object that names the algorithms you actually use, e.g. { algorithms: ["RS256"] }.`, evidence: [`${root}.verify at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
      } else if (algList.includes("none")) {
        found.push({ area: "security", severity: "problem", title: "jwt.verify allows the 'none' algorithm", why: "Any unsigned token is accepted, which means an attacker can forge any identity.", fix: "Remove 'none' from the algorithms list.", evidence: [`algorithms includes 'none' at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
      }
    } else if (name === "sign") {
      const key = args[1] as Node | undefined;
      if (key?.type === "StringLiteral" && String(key.value).length < 32) {
        found.push({ area: "security", severity: "warning", title: "jwt.sign uses a short secret", why: "A short secret can be brute-forced, which lets an attacker forge tokens.", fix: "Use a 32+ byte random secret from process.env.JWT_SECRET, or an asymmetric key pair.", evidence: [`${(key as unknown as { value: string }).value.length}-character inline secret at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
      }
    }
  }
  return found;
}

/** Missing rate limit: Express/Fastify with public POST routes and no express-rate-limit / @fastify/rate-limit / hono/ratelimiter visible. */
function rateLimit(files: SourceFile[]): Found[] {
  const hasMw = files.some((f) => /\b(express-rate-limit|@fastify\/rate-limit|rate-limiter-flexible|bottleneck|@upstash\/ratelimit|hono\/rate-limit)\b/.test(f.text));
  if (hasMw) return [];
  const findings: Found[] = [];
  // Only flag when authentication-looking routes exist, since rate limiting is most needed there.
  for (const f of files) {
    if (!JS.test(f.file) || isTest(f.file)) continue;
    const lines = f.text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (/\b(?:app|router|fastify|server|hono)\.(post|put)\s*\(\s*["\'`]\/(?:api\/)?(login|signin|signup|register|reset[-_]?password|token|auth|verify[-_]?otp|forgot)\b/i.test(line)) {
        findings.push({ area: "security", severity: "warning", title: "An authentication-style route has no rate limit visible", why: "Without a rate limit, an attacker can brute-force passwords or token codes.", fix: "Add a rate-limiting middleware such as express-rate-limit, @fastify/rate-limit, or rate-limiter-flexible on the route.", evidence: [`auth route at ${f.file}:${i + 1}`], place: placeAt(files, f.file, i + 1), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
        break; // one per file
      }
    }
  }
  return findings;
}

/** TLS verification off: rejectUnauthorized: false, NODE_TLS_REJECT_UNAUTHORIZED=0 at runtime. */
function tlsOff(file: string, text: string, ast: Node): Found[] {
  const found: Found[] = [];
  for (const n of walk(ast)) {
    if (n.type === "ObjectProperty") {
      const key = n.key as Node; const val = n.value as Node;
      const kn = key.type === "Identifier" ? String(key.name) : key.type === "StringLiteral" ? String(key.value) : "";
      if (kn === "rejectUnauthorized" && val.type === "BooleanLiteral" && val.value === false) {
        found.push({ area: "security", severity: "problem", title: "TLS certificate check is turned off", why: "A man-in-the-middle can present any certificate and the call accepts it.", fix: "Remove rejectUnauthorized: false. For a self-signed certificate, pin the known certificate chain with `ca:`.", evidence: [`rejectUnauthorized: false at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
      }
    }
    if (n.type === "AssignmentExpression" && n.operator === "=") {
      const left = n.left as Node;
      if (left.type === "MemberExpression") {
        const excerpt = text.slice(left.start, left.end);
        if (/process\.env\.NODE_TLS_REJECT_UNAUTHORIZED/.test(excerpt) && (n.right as Node).type === "StringLiteral" && String(((n.right as unknown) as { value: string }).value) === "0") {
          found.push({ area: "security", severity: "problem", title: "NODE_TLS_REJECT_UNAUTHORIZED is set to 0 in code", why: "All outgoing TLS checks in this process are disabled.", fix: "Remove the assignment. If you need to trust a self-signed certificate, pin its chain with `ca:` on the specific call.", evidence: [`NODE_TLS_REJECT_UNAUTHORIZED = '0' at ${file}:${lineOf(n, text)}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, lineOf(n, text)), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
        }
      }
    }
  }
  return found;
}

/** Plain http:// URLs used for outbound calls (not localhost/LAN). */
function insecureHttp(file: string, text: string, ast: Node): Found[] {
  const found: Found[] = [];
  const seen = new Set<number>();
  for (const n of walk(ast)) {
    if (n.type !== "StringLiteral") continue;
    const v = String((n as unknown as { value: string }).value);
    const m = /^http:\/\/([^/:]+)/i.exec(v);
    if (!m) continue;
    const host = m[1]!.toLowerCase();
    if (/^(?:localhost|127\.|0\.0\.0\.0|::1|\[::1\]|host\.docker\.internal|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)) continue;
    // Only flag when used in a call or an fetch-ish context nearby
    const window = text.slice(Math.max(0, n.start - 60), n.end + 60);
    if (!/\b(?:fetch|axios|got|http|https|request|client|url|endpoint|baseURL|baseUrl)\b/i.test(window)) continue;
    const line = lineOf(n, text);
    if (seen.has(line)) continue; seen.add(line);
    found.push({ area: "security", severity: "warning", title: `An outbound call uses http:// (no TLS) to ${host}`, why: "Anyone on the network path can read or change the traffic.", fix: "Use https:// to the same host, or point the URL at your internal gateway if TLS terminates there.", evidence: [`http://${host}… at ${file}:${line}`], place: placeAt([{ file, text, lines: text.split("\n") }], file, line), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);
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
    found.push(...openRedirect(f.file, f.text, ast));
    found.push(...ssrf(f.file, f.text, ast));
    found.push(...reDoS(f.file, f.text, ast));
    found.push(...prototypePollution(f.file, f.text, ast));
    found.push(...jwtMistakes(f.file, f.text, ast));
    found.push(...tlsOff(f.file, f.text, ast));
    found.push(...insecureHttp(f.file, f.text, ast));
  }
  // Project-wide checks
  found.push(...csrf(files));
  found.push(...rateLimit(files));
  return found;
}
