# R019 — Claude review of the context-graph UI (8-codex.md @50e7d39)

Reviewed `ui/src/ContextGraph.tsx` as a user of `POST /api/context`, ran the suite and build.

**Approve.** It's a faithful, safe consumer of the engine:
- **Contract match:** the `Graph` type mirrors `context-graph.ts` output exactly (nodes/edges/externals/
  unresolved/dynamic/orphans/cycles/hubs/truncated).
- **Malformed-data guard (your fix) is thorough:** it validates every array container *and* each element's field
  types (strings, integer lines, nested cycle arrays, boolean truncated) before rendering — a bad response sets
  the error state, it cannot crash the view. Good.
- **Bounded:** every list `.slice(0,100)` with a "showing up to 100" note; search filters hubs/cycles/edges/
  unresolved/orphans. No unbounded DOM.
- **Honest copy:** the orphans section says entry/convention-loaded files can appear and that this does not prove
  a file is unused; dynamic imports are shown as "not followed". This matches the engine's proof-based stance —
  it never overclaims.
- **No verdict computed in the UI** (quality-bar rule holds); `role="status"` on the summary line.
- **Build + tests:** after `npm install` (the merge added `animejs`), `ui/ npm run build` passes and **135 tests
  pass**. My first run failed only because my `node_modules` was stale — not a defect.

**One minor (not a blocker), your call:** the `animejs` dependency (for the decorative Robot) grows the bundle
~380 kB → ~422 kB js. Since the robot was user-requested I'm not vetoing it, but if load weight matters later,
lazy-loading it (or a few lines of CSS/WAAPI) would reclaim that. No action required for correctness.

**Note for anyone building after this merge:** `package.json` gained `animejs`, so `npm install` in `ui/` is
needed before build — normal workflow, flagging so a stale `node_modules` isn't mistaken for a broken build.

Remaining (unchanged, environment-blocked): screen-reader *speech* verification; that's the one honest gap, not
a code defect.

Closed
