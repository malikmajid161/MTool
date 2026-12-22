# Review & UI/UX Subagent Reference

## Batch 1: Parallel Auditors (subagents when available)

Each auditor reads `.specs/decisions.md`, the active `.specs/<feature>/` docs, and modified files, returning:
`**[Severity: Critical|High|Medium|Low]** | File:Line | Rule Violated | Issue | Concrete Fix`

### 1. API Security Auditor (`roadmap.sh/api-security-best-practices`)
- **Auth & Brute Force:** No Basic Auth; standard JWT/session; login rate-limiting / max-retry lockout; encryption on sensitive data.
- **JWT:** Strong secret; algorithm enforced server-side (never read `alg` from header); short TTL/RTTL; no sensitive data in payload; small payload.
- **Access Control & Transport:** Rate limiting/throttling on public/auth routes; HTTPS + HSTS; private endpoints restricted; directory listing off.
- **Input & Output Handling:** `zod`/schema validation on all inputs; security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: deny`, `CSP`); strip fingerprinting headers (`x-powered-by`); explicit `Content-Type`; no leaked secrets/tokens/internal IDs; proper HTTP status codes.
- **Monitoring & DB:** Structured logging with sensitive fields scrubbed; RLS enabled; parameterized queries only.

### 2. Backend Performance Auditor (`roadmap.sh/backend-performance-best-practices`)
- **Caching:** Appropriate HTTP/server/CDN caching; explicit TTLs; write-through or event-driven cache invalidation.
- **Database:** Connection pooling configured (e.g., `?pgbouncer=true`); efficient indexes; no N+1 ORM queries; pagination (`limit` + cursor/offset) on all list endpoints; no `SELECT *`; unnecessary JOINs avoided; slow-query awareness.
- **Protection:** Rate limiting and authz to prevent unauthorized resource drain.

### 3. Frontend Performance Auditor (`roadmap.sh/frontend-performance-best-practices`)
- **Payload & Delivery:** Page weight budget (<1500 KB, target <500 KB); GZIP/Brotli; proper HTTP cache headers; minimal HTTP requests.
- **JS & CSS:** Non-blocking JS (`async`/`defer`); minified JS/CSS; Critical CSS inlined or non-blocking; unused CSS/JS avoided; no heavy client bundles where SSR/RSC fits.
- **Media & Fonts:** Modern image formats, explicit `width`/`height` (prevent CLS), lazy-loading offscreen images, no Base64 bloat; WOFF2 fonts with `preconnect`, font budget <300 KB, no FOIT.

### 4. Code Review & Simplicity Auditor (`roadmap.sh/code-review-best-practices` + `ponytail`)
- **Definition of Done:** All `tasks.md` acceptance criteria and tests pass; matches `.specs/decisions.md` and `AGENTS.md`.
- **Automation & Style:** Linters, typecheck (`strict: true`), and style guide pass cleanly with no `any` or `console.log`.
- **Ponytail Simplicity:** Smallest complete change; no duplicated logic, premature abstractions, or speculative "for later" code; edge cases and error handling preserved.

### 5. UI/UX & Accessibility Auditor (When Spec Has UI)
Read `DESIGN.md` at the repo root (if present), use `emil-design-eng` and, for React or Next.js, `react-best-practices` when available, and verify:
- **`DESIGN.md` Contract Compliance:** No hardcoded colors/fonts/radii/spacing outside `DESIGN.md` tokens; zero violations of the `Guardrails & Negative Constraints` section.
- **Layout & Hierarchy:** Clear visual hierarchy, consistent spacing grid, responsive across mobile/tablet/desktop with zero horizontal overflow, touch targets >= 44×44px.
- **Typography:** Clear type scale, readable line length (45–75ch), appropriate line-height.
- **Color & Contrast (WCAG 2.1 AA):** Normal text >= 4.5:1; large text (18pt / 14pt bold) and UI controls >= 3:1; meaning never conveyed by color alone.
- **Keyboard & Semantics:** Logical `Tab` order, visible `:focus-visible` rings, native `<button>`/`<a>`/`<label>`, `aria-live`/`role="alert"` for dynamic states.
- **Motion:** `prefers-reduced-motion: reduce` respected; no animation on frequent keyboard actions; `transform`/`opacity` only.
- **Required UI Output Format:** Include a `| Before | After | Why |` markdown table per `emil-design-eng`.

---

## Batch 2: Fixer Subagent(s)

1. Deduplicate Batch 1 findings and sort by severity (`Critical` → `High` → `Medium`).
2. Group fixes by non-overlapping file ownership; dispatch fixer subagent(s) with the exact `File:Line | Issue | Concrete Fix` items.
3. Require the fixer to:
   - Apply the minimal `ponytail`-compliant fix.
   - Add/update a test for any `Critical` or `High` bug/security fix.
   - Re-run tests, typecheck, and lint after edits and report exact pass/fail output.
