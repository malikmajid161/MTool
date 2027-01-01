// Fixes that follow from the syntax of one file. No model and no text search: the file is parsed, only
// constructs that Mtool fully understands are changed, and everything else is refused with a reason.
import { parse } from "@babel/parser";
import type { SourceFile } from "../health/source.ts";

type Node = { type: string; start: number; end: number; [key: string]: unknown };
interface Edit { start: number; end: number; text: string }
export type CodeFix = { changed: string; diff: string } | { reason: string };

export const CODE_FIXES: Record<string, "reliability" | "database" | "structure"> = {
  "An error is caught and thrown away": "reliability",
  "A call to another service has no time limit": "reliability",
  "A lost database connection can stop the whole app": "reliability",
  "A value is written into the text of a query": "database",
  "A test is switched off": "structure",
  "Only one test runs, the others are switched off": "structure",
};
const JS = /\.(?:[cm]?[jt]s|[jt]sx)$/;

function read(file: string, text: string): Node | null {
  const plugins: ("typescript" | "jsx")[] = /\.[cm]?ts$/.test(file) ? ["typescript"] : file.endsWith(".tsx") ? ["typescript", "jsx"] : ["jsx"];
  try { return parse(text, { sourceType: "unambiguous", plugins }).program as unknown as Node; } catch { return null; }
}
function* nodes(node: Node): Generator<Node> {
  yield node;
  for (const [key, value] of Object.entries(node)) {
    if (key === "loc" || key === "extra" || key.endsWith("Comments")) continue;
    for (const child of Array.isArray(value) ? value : [value]) if (child && typeof (child as Node).type === "string") yield* nodes(child as Node);
  }
}
const name = (n: unknown) => (n as Node)?.type === "Identifier" ? String((n as Node).name) : "";

function savesTheme(block: Node): boolean {
  const statements = block.body as Node[];
  if (statements.length !== 1 || statements[0]?.type !== "ExpressionStatement") return false;
  const call = statements[0].expression as Node;
  if (call.type !== "CallExpression") return false;
  const method = call.callee as Node;
  if (method.type !== "MemberExpression" || method.computed || name(method.property) !== "setItem") return false;
  const store = method.object as Node;
  if (name(store) !== "localStorage" && !(store.type === "MemberExpression" && !store.computed &&
      name(store.object) === "window" && name(store.property) === "localStorage")) return false;
  const args = call.arguments as Node[], key = args[0];
  return args.length === 2 && key?.type === "StringLiteral" && /(?:^|[-_.:])theme$/i.test(String(key.value));
}

function emptyCatches(tree: Node, text: string): Edit[] | string {
  const edits: Edit[] = [];
  for (const statement of nodes(tree)) if (statement.type === "TryStatement" && statement.handler) {
    const n = statement.handler as Node;
    const body = n.body as Node;
    if (text.slice(body.start + 1, body.end - 1).trim()) continue;
    if (n.param && !name(n.param)) return "The caught error is taken apart in the catch, so Mtool cannot name it safely.";
    const block = statement.block as Node;
    if (savesTheme(block) && name(n.param) !== "document") {
      const indent = text.slice(text.lastIndexOf("\n", statement.start) + 1, statement.start).match(/^\s*/)?.[0] ?? "";
      const lookup = 'document.querySelector("[data-theme-save-warning]")';
      edits.push({ start: block.end - 1, end: block.end - 1,
        text: `${text.slice(block.start, block.end - 1).trimEnd().endsWith(";") ? "" : ";"} if (typeof document !== "undefined") ${lookup}?.remove(); ` });
      edits.push({ start: body.start, end: body.end, text: [
        "{",
        '  if (typeof document !== "undefined" && document.body) {',
        `    const notice = ${lookup} || document.createElement("div");`,
        '    notice.setAttribute("data-theme-save-warning", "");',
        '    notice.setAttribute("role", "alert");',
        '    notice.textContent = "We could not save your theme. It may reset when you reload.";',
        '    document.body.prepend(notice);',
        "  }",
        "}",
      ].join("\n" + indent) });
      continue;
    }
    const error = name(n.param) || "error";
    edits.push(n.param ? { start: body.start, end: body.end, text: `{ console.error(${error}); }` } : { start: n.start, end: n.end, text: `catch (${error}) { console.error(${error}); }` });
  }
  return edits;
}

function timeLimits(tree: Node): Edit[] | string {
  const edits: Edit[] = [], limit = "signal: AbortSignal.timeout(10_000)";
  for (const n of nodes(tree)) if (n.type === "CallExpression" && name(n.callee) === "fetch") {
    const [url, options, ...rest] = n.arguments as Node[];
    const start = url?.type === "StringLiteral" ? String(url.value) : url?.type === "TemplateLiteral" ? String(((url.quasis as Node[])[0]!.value as { raw: string }).raw) : "";
    if (!/^https?:\/\/(?!127\.|localhost)/.test(start)) continue;
    if (rest.length || (options && options.type !== "ObjectExpression")) return "The options of this call come from elsewhere, so a time limit there could be overwritten.";
    if (!options) { edits.push({ start: url!.end, end: url!.end, text: `, { ${limit} }` }); continue; }
    const items = options.properties as Node[];
    if (items.some((p) => p.type === "SpreadElement")) return "The options of this call are spread in from elsewhere, so a time limit there could be overwritten.";
    edits.push({ start: options.start + 1, end: options.start + 1, text: items.length ? ` ${limit},` : ` ${limit} ` });
  }
  return edits;
}

function poolErrors(tree: Node): Edit[] | string {
  const edits: Edit[] = [];
  const isPool = (n: unknown) => { const x = n as Node | null; return x?.type === "NewExpression" && (name(x.callee) === "Pool" || ((x.callee as Node).type === "MemberExpression" && name((x.callee as Node).property) === "Pool")); };
  const total = [...nodes(tree)].filter(isPool).length;
  for (const top of tree.body as Node[]) {
    const declared = top.type === "ExportNamedDeclaration" ? top.declaration as Node | null : top;
    if (declared?.type !== "VariableDeclaration") continue;
    for (const d of declared.declarations as Node[]) if (isPool(d.init) && name(d.id)) edits.push({ start: top.end, end: top.end, text: `\n${name(d.id)}.on("error", (error) => console.error(error));` });
  }
  return edits.length === total ? edits : "The pool is not a constant at the top of the file, so Mtool cannot tell where to listen for its errors.";
}

/** The pieces of a string that is built from text and values. null: it is built in another way. */
function pieces(n: Node): (string | Node)[] | null {
  if (n.type === "StringLiteral") return [String(n.value)];
  if (n.type === "TemplateLiteral") {
    const text = n.quasis as Node[], values = n.expressions as Node[];
    if (text.some((q) => (q.value as { cooked: string | null }).cooked == null)) return null;
    return text.flatMap((q, i) => [(q.value as { cooked: string }).cooked, ...(values[i] ? [values[i]!] : [])]);
  }
  if (n.type === "BinaryExpression" && n.operator === "+") {
    const left = pieces(n.left as Node), right = pieces(n.right as Node);
    return left && right ? [...left, ...right] : null;
  }
  return ["Identifier", "MemberExpression", "OptionalMemberExpression", "CallExpression", "NumericLiteral"].includes(n.type) ? [n] : null;
}
const receiver = (call: Node) => { const c = call.callee as Node; return c?.type === "MemberExpression" && ["query", "execute"].includes(name(c.property)) ? name(c.object) || (((c.object as Node).type === "MemberExpression") ? name((c.object as Node).property) : "") : ""; };

function queries(tree: Node, text: string, files: SourceFile[]): Edit[] | string {
  const manifests = files.filter((f) => /(^|\/)package\.json$/.test(f.file)).map((f) => { try { const p = JSON.parse(f.text); return Object.keys({ ...p.dependencies, ...p.devDependencies }); } catch { return []; } }).flat();
  const pg = manifests.includes("pg"), mysql = manifests.some((d) => d === "mysql" || d === "mysql2");
  if (pg === mysql) return "Mtool cannot tell which database driver runs this query, so it does not know how the driver writes a parameter.";
  // A wrapper such as db.query(text) may drop a second argument. Another call has to show that it takes one.
  const takes = new Set<string>();
  for (const f of files.filter((x) => JS.test(x.file) && /\.(?:query|execute)\s*\(/.test(x.text))) {
    const other = f.text === text ? tree : read(f.file, f.text);
    if (other) for (const n of nodes(other)) if (n.type === "CallExpression" && (n.arguments as Node[]).length === 2 && (n.arguments as Node[])[1]!.type === "ArrayExpression" && receiver(n)) takes.add(receiver(n));
    if (other) for (const n of nodes(other)) if (n.type === "VariableDeclarator" && (n.init as Node | null)?.type === "NewExpression" && /^(Pool|Client)$/.test(name((n.init as Node).callee) || name(((n.init as Node).callee as Node).property)) && name(n.id) && f.text === text) takes.add(name(n.id));
  }
  const edits: Edit[] = [];
  for (const n of nodes(tree)) {
    if (n.type !== "CallExpression" || !receiver(n)) continue;
    const args = n.arguments as Node[], parts = args[0] && pieces(args[0]);
    if (!parts || parts.length < 2 || !/^\s*(?:SELECT|INSERT|UPDATE|DELETE|WITH)\b/i.test(String(parts[0])) || !parts.some((p) => typeof p !== "string")) continue;
    if (args.length > 1) return "This query already has parameters. Mixing in another one can shift their order.";
    if (!takes.has(receiver(n))) return `No other call in the project passes parameters to ${receiver(n)}.query, so Mtool cannot tell whether it accepts them.`;
    let sql = "", drop = false; const values: string[] = [];
    for (const [i, part] of parts.entries()) {
      if (typeof part === "string") { sql += drop ? part.slice(1) : part; drop = false; continue; }
      const source = text.slice(part.start, part.end), following = parts.slice(i + 1).find((p) => p !== "");
      const next = typeof following === "string" ? following : following ? "x" : "";
      const inside = (sql.match(/'/g)?.length ?? 0) % 2 === 1, quoted = inside && sql.endsWith("'");
      if (inside !== quoted || quoted !== next.startsWith("'")) return "A value is joined with other text inside quotes, so it cannot become one parameter.";
      const head = quoted ? sql.slice(0, -1) : sql, tail = quoted ? next.slice(1) : next;
      const compared = /(?:=|<>|!=|<|>|\bI?LIKE)\s*$/i.test(head), inserted = /\bVALUES\s*\((?:[^()]*,)?\s*$/i.test(head), counted = pg && /\b(?:LIMIT|OFFSET)\s*$/i.test(head);
      if (!(compared || inserted || counted) || !/^(?:$|[\s,);]|::)/.test(tail)) return "A value stands where the name of a table or column can stand. A parameter does not work there.";
      if (/(?:sql|clause|where|columns?|tables?|tablename|orderby|sortby|direction)\W*$/i.test(source)) return `${source} may hold a piece of SQL and not a value, so a person has to decide.`;
      values.push(source); sql = `${head}${pg ? `$${values.length}` : "?"}`; drop = quoted;
    }
    const literal = sql.includes("\n") ? `\`${sql.replace(/[\\`]/g, "\\$&")}\`` : JSON.stringify(sql);
    edits.push({ start: args[0]!.start, end: args[0]!.end, text: `${literal}, [${values.join(", ")}]` });
  }
  return edits;
}

function testMarkers(tree: Node, text: string): Edit[] | string {
  const edits: Edit[] = [];
  for (const n of nodes(tree)) {
    if (n.type !== "CallExpression") continue;
    const callee = n.callee as Node;
    if (callee?.type !== "MemberExpression") continue;
    const base = callee.object as Node, prop = callee.property as Node;
    if (base?.type !== "Identifier" || !["it", "test", "describe"].includes(name(base))) continue;
    if (prop?.type !== "Identifier" || !["only", "skip"].includes(name(prop))) continue;
    // Remove from the "." that starts the accessor up to (but not including) the "(" that opens the call.
    // callee.end is the end of "<base>.<prop>", i.e. right before the "(" of the call — that is where we stop cutting.
    const cutStart = base.end;
    const cutEnd = callee.end;
    if (text.slice(cutStart, cutEnd) !== `.${name(prop)}`) continue; // odd whitespace: safer to skip
    edits.push({ start: cutStart, end: cutEnd, text: "" });
  }
  return edits;
}

/** A unified diff of the lines that the edits touch. */
function show(file: string, text: string, edits: Edit[]): string {
  const old = text.split("\n"), at = (offset: number) => text.slice(0, offset).split("\n").length - 1;
  const blocks: { from: number; to: number; edits: Edit[] }[] = [];
  for (const e of edits) { const from = at(e.start), to = at(e.end), last = blocks.at(-1); if (last && from <= last.to + 6) { last.to = Math.max(last.to, to); last.edits.push(e); } else blocks.push({ from, to, edits: [e] }); }
  const offsets = [0]; for (const line of old) offsets.push(offsets.at(-1)! + line.length + 1);
  let grown = 0; const out = [`--- a/${file}`, `+++ b/${file}`];
  for (const b of blocks) {
    const base = offsets[b.from]!, before = text.slice(base, offsets[b.to]! + old[b.to]!.length), after = apply(before, b.edits.map((e) => ({ ...e, start: e.start - base, end: e.end - base })));
    const head = old.slice(Math.max(0, b.from - 3), b.from), tail = old.slice(b.to + 1, b.to + 4); if (b.to + 4 >= old.length && tail.at(-1) === "") tail.pop();
    // Lines between two edits stay as they are, so they are shown once.
    const a = before.split("\n"), c = after.split("\n"), rows: string[] = [];
    if (a.length === c.length) { for (let i = 0; i < a.length;) { if (a[i] === c[i]) { rows.push(` ${a[i++]}`); continue; } let j = i; while (j < a.length && a[j] !== c[j]) j++; rows.push(...a.slice(i, j).map((l) => `-${l}`), ...c.slice(i, j).map((l) => `+${l}`)); i = j; } }
    else rows.push(...a.filter((l, i) => c[i] !== l).map((l) => `-${l}`), ...(c[0] === a[0] ? [` ${a[0]}`, ...c.slice(1).map((l) => `+${l}`)] : c.map((l) => `+${l}`)));
    out.push(`@@ -${b.from - head.length + 1},${head.length + a.length + tail.length} +${b.from - head.length + 1 + grown},${head.length + c.length + tail.length} @@`, ...head.map((l) => ` ${l}`), ...rows, ...tail.map((l) => ` ${l}`));
    grown += c.length - a.length;
  }
  return out.map((l) => l.replace(/\r$/, "")).join("\n");
}
const apply = (text: string, edits: Edit[]) => [...edits].sort((a, b) => b.start - a.start).reduce((t, e) => t.slice(0, e.start) + e.text + t.slice(e.end), text);

/** The change that a finding asks for in one file, or the reason why a person has to make it. */
export function codeFix(title: string, file: string, files: SourceFile[]): CodeFix {
  if (!Object.hasOwn(CODE_FIXES, title)) return { reason: "This finding needs a decision about how your project should work, so Mtool does not change it by itself." };
  if (!JS.test(file)) return { reason: `Mtool can only change JavaScript and TypeScript by itself. ${file} needs a change by hand.` };
  const text = files.find((f) => f.file === file)?.text;
  if (text === undefined) return { reason: `${file} could not be read again.` };
  const tree = read(file, text);
  if (!tree) return { reason: `${file} could not be parsed, so Mtool does not change it.` };
  const made =
    title === "An error is caught and thrown away" ? emptyCatches(tree, text)
    : title === "A call to another service has no time limit" ? timeLimits(tree)
    : title === "A lost database connection can stop the whole app" ? poolErrors(tree)
    : title === "A test is switched off" || title === "Only one test runs, the others are switched off" ? testMarkers(tree, text)
    : queries(tree, text, files);
  if (typeof made === "string") return { reason: made };
  if (!made.length) return { reason: "The code at this place is built in a way that Mtool does not change by itself." };
  const edits = made.sort((a, b) => a.start - b.start), changed = apply(text, edits);
  if (!read(file, changed)) return { reason: "The changed file could not be parsed, so Mtool threw the change away." };
  return { changed, diff: show(file, text, edits) };
}
