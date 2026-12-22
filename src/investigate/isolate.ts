export type Outcome = "held" | "violated" | "not_evaluated";
export interface Isolation {
  /** Smallest set of inputs that must keep their failing value. null when the full set does not fail. */
  kept: string[] | null;
  /** true when removing any one of the kept inputs was seen to stop the failure. */
  minimal: boolean;
}

const keyOf = (names: string[]) => [...names].sort().join("\0");

/**
 * Delta debugging (Zeller, ddmin) over the inputs of a failing case.
 * A run without an answer is treated as "not shown to fail", so it can never narrow the result.
 */
export async function isolate(names: string[], known: [string[], boolean][], run: (kept: string[]) => Promise<Outcome>): Promise<Isolation> {
  const cache = new Map<string, Outcome>(known.map(([kept, failed]) => [keyOf(kept), failed ? "violated" : "held"]));
  const test = async (kept: string[]) => {
    const key = keyOf(kept);
    if (!cache.has(key)) cache.set(key, await run(kept));
    return cache.get(key)!;
  };
  const fails = async (kept: string[]) => (await test(kept)) === "violated";

  if (!(await fails(names))) return { kept: null, minimal: false };
  if (!names.length || (await fails([]))) return { kept: [], minimal: true };

  let current = names;
  let parts = 2;
  search: while (current.length > 1) {
    const size = Math.ceil(current.length / parts);
    const chunks = Array.from({ length: Math.ceil(current.length / size) }, (_, i) => current.slice(i * size, (i + 1) * size));
    for (const chunk of chunks) if (await fails(chunk)) { current = chunk; parts = 2; continue search; }
    if (chunks.length > 2) {
      for (const chunk of chunks) {
        const rest = current.filter((n) => !chunk.includes(n));
        if (await fails(rest)) { current = rest; parts = Math.max(parts - 1, 2); continue search; }
      }
    }
    if (parts >= current.length) break;
    parts = Math.min(parts * 2, current.length);
  }
  const without: Outcome[] = [];
  for (const name of current) without.push(await test(current.filter((n) => n !== name)));
  return { kept: current, minimal: without.every((o) => o === "held") };
}
