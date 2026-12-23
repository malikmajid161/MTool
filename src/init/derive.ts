import type { FieldKind, Scalar, StageRule } from "../../contracts/evidence.ts";
import { sameAmount } from "../analyze.ts";
import { firstNumber } from "../capture.ts";
import type { ApiField, Manifest, Shown } from "../manifest.ts";
import { InitError } from "./detect.ts";
import type { Observation, WrittenRow } from "./observe.ts";

export interface Suggestion {
  rule: StageRule;
  working: [Scalar, Scalar];
  failing: [Scalar, Scalar];
  /** The two values differ in the failing case. This is probably the bug. */
  differs: boolean;
  /** Names agree and the value is not only a copy of an input. */
  likely: boolean;
}
export interface Draft {
  link: string;
  table: string;
  api: { method: string; path: string; fields: ApiField[] };
  database: Manifest["database"];
  browser: { outcome: string; fields: Record<string, Shown> };
  kinds: Record<string, FieldKind>;
  suggestions: Suggestion[];
}

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;
export const snake = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const NOISE = new Set(["data", "order", "result", "value", "the", "id", "saved", "confirmed", "displayed", "amount", "item"]);
const tokens = (name: string) => new Set(snake(name).split("_").map((t) => t.replace(/s$/, "")).filter((t) => t && !NOISE.has(t)));
export const similar = (a: string, b: string) => { const x = tokens(a), y = tokens(b); return [...x].some((t) => y.has(t)) || snake(a.split(".").at(-1)!) === snake(b); };
const last = (path: string) => path.split(".").at(-1)!;
const empty = (v: Scalar | undefined) => v === null || v === undefined || v === "";
const simple = (type = "") => !/json|ARRAY|bytea|timestamp|date|time/i.test(type);

/** The saved row that the answer names, and the value that names it. */
function findLink(o: Observation): { path: string; row: WrittenRow; column: string } | null {
  const ids = Object.entries(o.api!.values).filter(([, v]) => !empty(v) && typeof v !== "boolean");
  const named = (path: string) => /(^|_)(id|uuid|number|no|code|ref|reference)$/.test(snake(last(path)));
  for (const byKey of [true, false]) for (const [path, value] of ids.filter(([p]) => named(p))) {
    for (const row of o.rows.filter((r) => r.operation === "INSERT")) {
      const column = byKey ? row.key : Object.keys(row.row).find((c) => named(c) && c !== row.key && !/_id$/.test(c));
      // A number such as 1 also fits other tables, so a foreign key with the same number does not count.
      if (column && String(row.row[column]) === String(value)) return { path, row, column };
    }
  }
  return null;
}

/**
 * Turns three observed uses into a draft: the same working case twice and the failing case once.
 * Nothing here is a fact about what is correct. The developer confirms each rule.
 */
export function derive([first, second, failing]: [Observation, Observation, Observation]): Draft {
  for (const [o, name] of [[first, "working"], [second, "working"], [failing, "failing"]] as const) {
    if (o.problem) throw new InitError(`The ${name} case did not get far enough: ${o.problem}`);
  }
  const found = findLink(first);
  if (!found) {
    const tables = [...new Set(first.rows.map((r) => r.table))];
    throw new InitError(tables.length
      ? `The answer of ${first.api!.method} ${first.api!.path} names no saved row. Mtool needs the ID of the new row in the answer to connect the evidence. Saved in: ${tables.join(", ")}`
      : "The app answered, but wrote nothing to the temporary database. It may use another database, or this form saves nothing");
  }
  const { path: idPath, row, column } = found;
  const rowIn = (o: Observation) => {
    const id = String(o.api!.values[idPath]);
    const same = o.rows.filter((r) => r.table === row.table && r.schema === row.schema && String(r.row[column]) === id);
    return same.at(-1)?.row ?? null;
  };
  const rows = [rowIn(first), rowIn(second), rowIn(failing)] as const;
  const singular = snake(row.table).replace(/ies$/, "y").replace(/(ss|us)$/, "$1_").replace(/s$/, "").replace(/_$/, "");
  const link = snake(last(idPath)) === "id" ? `${singular}_id` : snake(last(idPath));
  const stable = (a: Scalar | undefined, b: Scalar | undefined) => String(a) === String(b);
  const copiesInput = (name: string, get: (o: Observation, i: number) => Scalar | undefined) => Object.keys(first.inputs).find((input) => similar(input, name) && [first, failing].every((o, i) => String(get(o, i ? 2 : 0) ?? "") === String(o.inputs[input] ?? "")));

  const apiFields = new Map<string, string>([[link, idPath]]);
  const nameFor = (path: string) => {
    const known = [...apiFields].find(([, p]) => p === path);
    if (known) return known[0];
    let name = snake(last(path));
    if (apiFields.has(name)) name = snake(path);
    apiFields.set(name, path);
    return name;
  };
  const kinds: Record<string, FieldKind> = { [link]: "identity" };
  const columns = Object.keys(rows[0] ?? {}).filter((c) => c !== column);
  const kept = columns.filter((c) => {
    if (/timestamp|date|time/i.test(row.types[c] ?? "")) { kinds[snake(c)] = "time"; return true; }
    if (!stable(rows[0]?.[c], rows[1]?.[c])) return false; // Different on every run, so it proves nothing.
    if (copiesInput(c, (_, i) => rows[i]?.[c])) kinds[snake(c)] = "input";
    return simple(row.types[c]);
  });

  const suggestions: Suggestion[] = [];
  const browserFields: Record<string, Shown> = {};
  const values = Object.entries(first.api!.values).filter(([p, v]) => p !== idPath && !empty(v) && typeof v !== "boolean" && stable(v, second.api!.values[p]));
  for (const [path, value] of values) {
    const other = failing.api!.values[path] ?? null;
    const input = copiesInput(last(path), (o) => o.api!.values[path]);
    const number = firstNumber(String(value)) !== null && !Number.isNaN(Number(value));
    // A small whole number is equal to many things by chance.
    const telling = number ? Math.abs(Number(value)) >= 10 : String(value).length > 3;

    const matches = kept.filter((c) => simple(row.types[c]) && !empty(rows[0]?.[c]) && sameAmount(value, rows[0]![c]));
    const saved = matches.find((c) => similar(path, c)) ?? (matches.length === 1 && telling && !input && !kinds[snake(matches[0]!)] ? matches[0] : undefined);
    if (saved) {
      const name = nameFor(path), db = snake(saved), then = rows[2]?.[saved] ?? null;
      suggestions.push({
        rule: { id: `saved-${db.replace(/_/g, "-")}`, statement: `The saved ${saved} equals the ${last(path)} in the API answer.`, left: { source: "api", field: name }, right: { source: "database", field: db } },
        working: [value, rows[0]![saved]!], failing: [other, then], differs: !sameAmount(other, then), likely: !input && similar(path, saved),
      });
    }

    const reads = (t: string) => (number ? firstNumber(t) : t);
    const exact = first.texts.filter((t) => telling && !input && sameAmount(value, reads(t.text)) && (number || t.text === value));
    const shown = exact.sort((a, b) => a.text.length - b.text.length)[0];
    if (shown) {
      const name = nameFor(path), field = `shown_${name}`;
      browserFields[field] = number ? { at: shown.place, take: "number" } : shown.place;
      const then = failing.texts.find((t) => t.place === shown.place)?.text;
      const seen = then === undefined ? null : reads(then);
      suggestions.push({
        rule: { id: `shown-${name.replace(/_/g, "-")}`, statement: `The page shows the ${last(path)} of the API answer.`, left: { source: "api", field: name }, right: { source: "browser", field } },
        working: [value, reads(shown.text)], failing: [other, seen], differs: seen === null || !sameAmount(other, seen), likely: true,
      });
    }
  }
  if (!suggestions.length) throw new InitError(`No value of the answer appears in the saved row or on the page, so there is nothing to compare. The answer has: ${Object.keys(first.api!.values).join(", ")}. The table ${row.table} has: ${columns.join(", ")}`);
  // Two rules of one name would hide each other.
  const seen = new Set<string>();
  for (const s of suggestions) { let id = s.rule.id; for (let i = 2; seen.has(id); i++) id = `${s.rule.id}-${i}`; seen.add(s.rule.id = id); }

  const place = (s: Shown) => (typeof s === "string" ? s : s.at);
  const firstShown = Object.values(browserFields)[0];
  const outcome = first.texts.find((t) => /status|message|alert|result|success|confirm/i.test(t.place) && failing.texts.some((f) => f.place === t.place))?.place
    ?? (firstShown ? place(firstShown) : first.texts.find((t) => failing.texts.some((f) => f.place === t.place))?.place);
  if (!outcome) throw new InitError("The page showed nothing new after the click, so Mtool cannot see when the answer has arrived");

  const alias = (c: string) => `${quote(c)} AS ${quote(snake(c))}`;
  return {
    link, table: row.table,
    api: { method: first.api!.method, path: first.api!.path, fields: [...apiFields].map(([name, path]) => (name === path ? name : { name, path })) },
    database: { sql: `SELECT ${[`${quote(column)} AS ${quote(link)}`, ...kept.filter((c) => snake(c) !== link).map(alias)].join(", ")} FROM ${quote(row.schema)}.${quote(row.table)} WHERE ${quote(column)} = $1`, param: link, saved_in: { table: row.table, key: column, columns: Object.fromEntries(kept.map((c) => [snake(c), c])) } },
    browser: { outcome, fields: browserFields }, kinds, suggestions: suggestions.sort((a, b) => Number(b.differs) - Number(a.differs) || Number(b.likely) - Number(a.likely)),
  };
}
