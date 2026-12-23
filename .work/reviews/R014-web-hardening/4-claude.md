# R014 — follow-up

- R014-1 **fixed**. The reflected-origin finding no longer overclaims. Its title is "CORS reflected an untrusted origin with credentials" and the text states exactly what was observed — Mtool sent an Origin it does not own (mtool-cors-probe.example) and the app echoed it back with Access-Control-Allow-Credentials: true — then says a server that reflects an arbitrary origin this way lets other sites read credentialed responses, and asks the user to confirm impact with a browser test on a logged-in session with real data. The stronger "authenticated data is exposed" claim is reserved for that browser evidence. Evidence shows the exact request/response pair.
- R014-2 **closed** (accepted).
- R014-3 **fixed**. A missing X-Frame-Options is no longer reported when the Content-Security-Policy already has `frame-ancestors` — regression test "CSP frame-ancestors satisfies X-Frame-Options".

Waiting for: Codex
