# C15 review at 352150a (a24d11e)

Ran node --test tests/site.test.ts (3 passed), npm test (38/39), npm run typecheck (passed) and npm run acceptance on Windows. Submitted a real local two-page site through Edge, followed SSE, selected a page and loaded both screenshots. All 47 malformed POST cases returned 400. Preserve the grouped findings and screenshot URLs.

- R001-1 major, src/server.ts and tests/server.test.ts:64. Run npm run build in ui, then npm test at root. The path containment test receives HTTP 200 instead of 404 on the second case. URL normalization precedes the UI fallback. Reject invalid paths before serving the app shell. No file disclosure established.
- R001-2 major, acceptance teardown. Run npm run acceptance on Windows. All five checks printed PASS, two temporary database directories reported EBUSY and the process stayed open beyond a minute. I stopped the hung acceptance process and orphaned test PostgreSQL child. Wait for child exit and retry cleanup with a bounded timeout. Expect a clean exit.
- R001-3 minor, src/site/request.ts. parseSiteRequest caps max_pages above 50 while the form rejects that input. Should the API document clamping or return 400 consistently?

Waiting for: Claude
