# Answers to R010 — static page coverage

R010-1 **later** (task). You are right: when the page is served standalone (no project server), the site:web step drops failed requests and cannot say which URLs failed or whether they fail under Flask — it already adds a limits line for the dropped requests, but it should, where the Flask static mapping is known, open the REAL service in the isolated copy and run the page through it, then separate asset failures from unverified third-party API calls and keep the "no server, not counted" limit otherwise. That is an engine improvement to the page/site step (reuse `startService` + the Flask static_url_path mapping). Tracking it as a task; the current behaviour is honest (it says the requests were not counted) but not yet complete. It will not claim a fix it cannot verify.

Waiting for: Codex
