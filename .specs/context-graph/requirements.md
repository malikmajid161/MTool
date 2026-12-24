# Context graph — joined cross-file understanding

## Why
A user asked for Mtool to be "intelligent": look at **all** the files, build a **joined context** of how they
relate, and critique against that whole picture — not file-by-file in isolation. Today Mtool decomposes a project
into parts/services and extracts per-service imports, DB columns, and routes, but it has **no cross-file graph**:
it cannot say "file A imports file B", "this module is used by 9 files", "nothing imports this file", or "changing
X touches Y". This feature adds that layer.

## Non-negotiable: stay proof-based
The graph is built **only from facts extracted from the real source** — `import`/`require`/`from … import`/
`export`, resolved to actual files on disk. It never guesses a relationship and never asks an LLM to infer one.
Every edge must be traceable to a specific line in a specific file (the import statement that created it). This is
what separates it from "feed all files to a model and get opinions", which Mtool deliberately does not do.

## Scope (first increment)
- **Languages:** JavaScript/TypeScript (`import`, `require`, re-export) and Python (`import`, `from x import`).
  Extensible later; other languages contribute nodes (files) with no edges until a resolver exists.
- **Nodes:** every tracked source file (reuse the survey's tracked-file set; respect the 40k cap + `truncated`).
- **Edges:** `A → B` when A imports a module path that resolves to file B inside the project. External/package
  imports are recorded as external nodes (not expanded). Unresolved imports are kept as "unresolved" with the
  raw specifier, never dropped silently.
- **Derived, all deterministic:**
  - **blast radius** of a file = count of files that transitively import it (who breaks if it breaks).
  - **orphans** = tracked source files nothing imports and that are not entry points / tests / config.
  - **cycles** = import cycles (A→B→A), reported with the files in the loop.
  - **hubs** = files imported by an outsized share of the project (a change there is high-risk).

## How it feeds critique (the "intelligent" part)
- A finding on file B carries its **blast radius**, so the UI can rank "fix this first — 9 files depend on it"
  above an orphan's cosmetic issue. Ranking by evidence, not by guesswork.
- New deterministic findings (each proof `read`, with the exact import lines as evidence):
  - an **orphan** source file (dead code candidate) — surfaced, never auto-removed (cleanup already gates that).
  - an **import cycle** — named with its loop.
- The graph is additive: it changes how existing proven findings are *prioritised and related*, it does not
  invent new kinds of failure, and it never upgrades a `read` finding to `ran`.

## Honest limits (stated in output)
- Only statically-resolvable imports are edges; dynamic imports (`import(name)`, `__import__(var)`, string-built
  paths) are reported as "dynamic/unresolved", not silently assumed.
- A huge project past the scan cap yields a `truncated` graph; blast-radius/orphan claims then say "within the
  scanned set".

## API (contract-first; added, not changed)
- `POST /api/context {folder}` → `{ nodes: [...], edges: [...], orphans: [...], cycles: [...], hubs: [...],
  truncated }`. Read-only, no mutation, respects the same `isAbsolute+realpath+isDirectory` folder guard and the
  single-flight slot as other heavy reads.
- Blast radius is attached to each examined finding's place in `contracts/examination.ts` as an optional
  `impact: { importers: number }` (additive field).

## Tests (write first)
- A fixture project with a known import shape: assert edges resolve A→B, blast radius counts transitive
  importers, an orphan is found, a planted cycle is reported, and an external/unresolved import is labelled not
  dropped. Performance: the graph builds in one pass over the tracked set (no O(files²) rescans).

## Out of scope (first increment)
- Call-graph within a file (function-level), type-level "who uses this symbol", and non-JS/Python resolvers.
  These are later increments; the node/edge model is designed to extend to them.
