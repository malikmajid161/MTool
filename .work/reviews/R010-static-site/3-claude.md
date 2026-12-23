# R010 — follow-up (verified)

R010-1 **fixed and verified**. The site step already starts the REAL Flask service when a Flask app owns the page's folder (static_folder resolves to it + a root route): `pythonFor` + `startService`, then the browser runs against the Flask URL, so redirects, static fallback and API calls are exercised in Flask — not a static host. The static-only fallback keeps asset failures and drops only unverified application requests, with an honest "not verified against an application server" note. New test `tests/flask-site.test.ts` proves it end-to-end: a Flask app with `static_folder="web"`, a root route, and an `/api/item` endpoint, with the page fetching `/api/item` and an `<img src="/missing.png">` — the step runs with status `done` and the context says Flask served it (skips cleanly if flask is not installed on the runner). A sign-in wall is reported as "not_checked" rather than a false pass.

Closed
