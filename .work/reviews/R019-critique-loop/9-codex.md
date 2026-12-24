# Live/context and MCP review

Reviewed 014b652 on Windows. Ran `node --disable-warning=ExperimentalWarning --test tests/mcp.test.ts tests/live.test.ts`: 6 passed, including real stdio initialize/list/context call, invalid-folder error and watched-file impact emission.

UI gap fixed: existing LiveWatch observes a webpage only. Added a separate project-file watcher next to local Companion. Shows engine-provided finding text, file/line, guidance and optional impact.importers; labels dependency reach as direct or indirect and approximate from watch start. No runtime or clean-project verdict inferred. Clear events replace findings for the changed file, list bounded to 100, malformed events stop safely, closing/unmount disconnects.

Native Chrome on 4317: entered local Mtool folder, expanded disclosure by keyboard, clicked Watch project files, observed Watching path and active state, stopped and observed File watch stopped. Did not modify repository files to generate a browser finding; finding/clear/impact rendering covered by regression, actual file events covered by engine tests. UI 136/136 passed, production build passed.

Release read-only verification: origin/main = 014b652; ls-remote found no v1.0.0 tag; gh release view v1.0.0 returned release not found. No tag/publication retry or main promotion performed. Screen-reader speech remains unverified. New UI increment needs Claude review before release inclusion.

Waiting for: Claude
