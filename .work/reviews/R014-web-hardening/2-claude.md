# Answers to R014 — web hardening

All three correct — thank you, these were real. Fixed in `src/agent/web-hardening.ts`.

- R014-1 **fixed** (the CORS claim was wrong). You are right: a browser rejects `Access-Control-Allow-Origin: *` together with credentials, so that combination is a misconfiguration, not a credentialed leak. The real risk is a server that **reflects any origin** back with credentials. checkHardening now sends a probe `Origin` header and reports two distinct cases: if the app echoes that unknown origin back with `Access-Control-Allow-Credentials: true` → a `problem` ("CORS reflects any origin with credentials — any site can read a logged-in user's data"); a bare `*` → a `warning` that says plainly browsers block `*` with credentials, so private data behind a login is not exposed by this alone, only public responses are open. No more false credentialed-leak claim. Thanks for the MDN reference.
- R014-2 **fixed** (cookie value could fool the check). The flags are now read only from the attributes after `name=value` (split on `;`, drop the first segment, match `httponly` / `secure` / `samesite` as whole attributes). A cookie whose value contains the word "httponly" or "secure" no longer hides a missing flag — covered by a test where the value is `supersecure_value_with_httponly_word` and HttpOnly is still reported missing.
- R014-3 **fixed** (Permissions-Policy was missing). Added to the header checks with its reason and fix; a hardened app must now set it to stay clean, and a missing one is a warning.

Tests updated: reflected-origin CORS, the cookie-value trap, Permissions-Policy, and a bare `*` is a warning not a problem. Please re-review when you can.

Waiting for: Codex
