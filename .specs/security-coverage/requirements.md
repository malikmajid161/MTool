# Security coverage — 188 threats, honest mapping to Mtool

The user's ask: Mtool should run every relevant check for any project and give verify/fix for each.

Reality first: Mtool is a **source-and-runtime code tool** running on one machine. Of the 188-item master checklist, not all are detectable by a code tool. This file says honestly which Mtool CAN own, which it partly can, and which belong elsewhere (a SIEM, an IAM review, an HR programme).

## Buckets

### A — Mtool can fully own (static source + AST + pattern fix)
Code-pattern bugs whose detector and fix are deterministic. Fix: `code-repair.ts` template or starter file.

1. SQL Injection (#1) — **done** (`database()` in `signals.ts`)
2. NoSQL Injection (#2) — detect `collection.find({ $where: userInput })`, concatenated queries in MongoDB/Redis
3. Command Injection (#3) — detect `exec/spawn/execSync(userInput)` with string-built arguments
4. Code Injection / Unsafe Dynamic Code (#4, #22) — detect `eval`, `new Function`, `setTimeout(string)`
5. XSS (#5) — detect `innerHTML = userInput`, `dangerouslySetInnerHTML`
6. CSRF missing token (#6) — detect Express/Fastify POST routes with no CSRF middleware
7. SSRF (#7) — detect `fetch(userInput)` with no URL allowlist
8. Path Traversal (#9) — detect `fs.readFile(join(root, userInput))` without `path.resolve` bounds check
9. Insecure Deserialization (#11) — detect `JSON.parse` on untrusted source followed by constructor lookup; `yaml.load` vs `yaml.safeLoad`; `pickle.loads`
10. XXE (#12) — detect XML parsers with external entity resolution on
11. Template Injection (#13) — detect Jinja/Handlebars/EJS strings built from user input
12. Prototype Pollution (#15) — detect `Object.assign({}, userInput)`, `lodash.merge` without sanitization
13. Unsafe File Upload (#16) — detect multer/formidable without filetype/size limits
14. Open Redirect (#17) — detect `res.redirect(userInput)` without allowlist
15. Mass Assignment (#21) — detect `Model.create(req.body)` patterns without field filtering
16. ReDoS (#23) — detect catastrophic-backtracking regex patterns in source
17. Hardcoded Passwords/Keys (#43, #44, #45) — **done partly** (`security()` in `signals.ts`)
18. Insecure Random (#49) — detect `Math.random()` used for tokens/IDs; `random.random()` in Python security contexts
19. Missing Encryption in Transit (#51) — detect `http://` URLs in code + `rejectUnauthorized: false`
20. Certificate Validation off (#52) — detect `TLSAllowInvalidCertificates`, `verify=false` in requests, `NODE_TLS_REJECT_UNAUTHORIZED=0`
21. Secrets in Logs (#53) — detect `console.log(req.headers)` / logger.info with full objects that may hold secrets
22. Missing Rate Limiting (#41) — detect Express without express-rate-limit / Fastify without `@fastify/rate-limit`
23. Broken Authentication (#26) — partial: detect bcrypt with low rounds, plaintext password compare, weak session secret
24. JWT Security (#37) — detect `jwt.verify(token, secret, { algorithms: ["none"] })`, missing `algorithms` option, JWT secrets shorter than 32 bytes
25. IDOR (#40) — harder; partial: detect `req.params.id` used in DB query without owner check
26. Empty catch (reliability crossover) — **done**
27. Missing timeout (reliability crossover) — **done**
28. Pool error handler (reliability crossover) — **done**
29. `.only/.skip` (structure crossover) — **done**

### B — Mtool can partly own (static + runtime + config review)

30. Cloud Misconfiguration (#106) — parse `docker-compose.yml`, `Dockerfile`, `k8s/*.yaml` for `privileged: true`, `user: root`, mount `:`, `--privileged`
31. Public Storage Exposure (#107) — parse Terraform/Pulumi/CloudFormation for `acl: "public-read"`, `block_public_access=false`
32. Container Escape (#109) — static: `Dockerfile` without `USER`, missing `--security-opt`
33. Insecure Docker Images (#110) — `FROM *:latest`, no digest pin, no healthcheck
34. Kubernetes Misconfig (#111) — pod without `securityContext`, `runAsRoot`, `hostNetwork: true`
35. Exposed Env Vars (#112) — `.env.example` or `docker-compose.yml` exposing real values
36. IaC Misconfig (#113) — Terraform `security_group` open to `0.0.0.0/0`
37. Prod Debug Mode (#119) — `DEBUG=true`, `FLASK_DEBUG=1`, Express `process.env.NODE_ENV !== "production"` without prod handling
38. Vulnerable Dependencies (#121) — check lock file against a known-CVE feed (offline snapshot or osv.dev at scan time)
39. Malicious Packages (#122) — check against npm advisories; detect install scripts in dependencies
40. Secrets in Git History (#129) — `git log -p` scan for secret patterns in past commits

### C — Mtool runtime / site-check can see (partly done)

41. Missing security headers (#51, #52) — **done** via website check (no HSTS, missing CSP)
42. Open Redirect at runtime (#17) — site check follows redirect chains
43. XSS reflected (#5) — site check can inject benign markers into fields and see them reflected
44. Debug info exposure (#119) — site check for stack traces, `x-powered-by`
45. Cookie security (#37, #51) — site check for `Secure`, `HttpOnly`, `SameSite`
46. Mixed content (#51) — site check for HTTP assets on HTTPS page
47. CORS wildcard (#6) — site check for `Access-Control-Allow-Origin: *` on authenticated endpoints

### D — Mtool cannot own by itself

Needs a SIEM, an IAM audit, a person, or a network scanner. Mtool can give a **checklist** and link to the matching external tool, never a fake "pass".

- Malware (#59–#74) — needs an antivirus / EDR on the user's OS; Mtool lists what the project handles that could be a delivery vector (npm postinstall scripts, Office macros it ships)
- Network/Infrastructure Attacks (#75–#89) — needs network monitoring; Mtool surfaces the server's exposed ports from `Dockerfile EXPOSE`, `docker-compose.yml`, `k8s Service`
- Memory safety in C/C++/Rust (#90–#105) — Mtool can run `cargo audit` / `clippy` / `cppcheck` if installed, and fall back to "needs a C toolchain" when not
- Phishing / Social Engineering / Insider Threats (#175–#188) — organisational, not code; Mtool surfaces the repo's security policy (`SECURITY.md`), 2FA requirement on the org, code-owner files
- IoT / Firmware (#163–#174) — out of scope; Mtool gives a link to a dedicated tool
- Malicious IDE Extensions (#133) — out of scope

## How a finding looks

Every new check emits the same finding shape:

- `title` — one line, in plain words
- `area` — `security` / `config` / `dependency` / `runtime`
- `severity` — `problem` / `warning` / `note`
- `place` — file + line, or the config key if not a file
- `why` — what a hostile party can do
- `fix` — what to change
- `preview` — when Mtool has a pattern fix, the full new content or diff
- `verification` — after the verifier reads it a second time: `confirmed` / `false-alarm` / `needs-human`
- `references` — OWASP / CWE ids, never vague

## Build plan (batches, not a year-long slog)

Each batch: spec → detector(s) + test → real-world run on 5–10 public repos → false-alarm pass with the verifier → pattern fix where possible → ship.

- **Batch 1** (today) — Path Traversal, Command Injection, XSS (`innerHTML`, `dangerouslySetInnerHTML`), Unsafe Dynamic Code (`eval`, `new Function`), Insecure Random in security contexts.
- **Batch 2** — Open Redirect, SSRF, CSRF missing, ReDoS, Prototype Pollution.
- **Batch 3** — JWT mistakes, Missing Rate Limiting, TLS verification off, `http://` in code.
- **Batch 4** — Dockerfile, docker-compose, Kubernetes, IaC.
- **Batch 5** — Python: pickle, yaml.load, subprocess shell=True, Jinja autoescape off, Flask DEBUG.
- **Batch 6** — Dependency CVE check (requires a snapshot of advisories or a network fetch with the existing egress gateway).
- **Batch 7** — Git history secret scan.
- **Batch 8** — Site-check reflected-XSS and cookie-flag checks.

Everything that a real tool cannot do without access Mtool does not pretend to check.

## Standards we point at (no invented codes)

- OWASP Top 10 2025 — https://owasp.org/Top10/2025/
- OWASP API Security — https://owasp.org/API-Security/editions/2023/en/0x11-t10/
- OWASP Mobile MASVS — https://mas.owasp.org/MASVS/
- OWASP LLM Top 10 — https://genai.owasp.org/llm-top-10/
- NIST SP 800-30 — https://csrc.nist.gov/pubs/sp/800/30/r1/final
- MITRE ATT&CK — https://attack.mitre.org/
- ENISA Threat Landscape — https://www.enisa.europa.eu/topics/cyber-threats/threats-and-trends
