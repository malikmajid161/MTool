/**
 * Web hardening checks on a running app Mtool is allowed to test. These are the holes an AI-generated or
 * quickly-built project almost always has: no security headers, cookies without flags, open CORS, and secret
 * files served by accident. Each finding is observed from the real HTTP response (proof: "ran"), with the exact
 * header or change to make. It only reads responses — it changes nothing.
 */
import type { Found } from "../health/tools.ts";

const problem = (p: Pick<Found, "severity" | "title" | "why" | "fix"> & Partial<Found>): Found => ({ area: "security", place: null, evidence: [], more_places: [], ...p });

/** Headers that should be present, with why and the value to set. HSTS is only expected on https. */
const HEADERS: { name: string; why: string; fix: string; httpsOnly?: boolean; ok?: (v: string) => boolean }[] = [
  { name: "content-security-policy", why: "Without a Content-Security-Policy, an injected script runs with no restriction.", fix: "Add a Content-Security-Policy header, e.g. default-src 'self'." },
  { name: "x-content-type-options", why: "Without nosniff, the browser may run a file as a script it was not meant to be.", fix: "Add: X-Content-Type-Options: nosniff", ok: (v) => /nosniff/i.test(v) },
  { name: "x-frame-options", why: "Without frame protection the page can be framed for clickjacking.", fix: "Add X-Frame-Options: DENY, or a CSP frame-ancestors 'none'." },
  { name: "strict-transport-security", why: "Without HSTS a visitor can be downgraded to http.", fix: "Add: Strict-Transport-Security: max-age=31536000", httpsOnly: true },
  { name: "referrer-policy", why: "Without a Referrer-Policy, full URLs leak to other sites.", fix: "Add: Referrer-Policy: strict-origin-when-cross-origin" },
  { name: "permissions-policy", why: "Without a Permissions-Policy, embedded content may use the camera, microphone or geolocation.", fix: "Add a Permissions-Policy, e.g. geolocation=(), camera=(), microphone=()" },
];
/** A probe Origin used to see whether the app reflects any origin back (the real CORS risk). */
const PROBE_ORIGIN = "https://mtool-cors-probe.example";

/** Paths that must never be served. A 200 with matching content is a real leak. */
const EXPOSED: { path: string; looksSecret: (body: string, ct: string) => boolean; title: string }[] = [
  { path: "/.env", looksSecret: (b) => /^[A-Z0-9_]+\s*=/m.test(b) || /(SECRET|KEY|TOKEN|PASSWORD)/i.test(b), title: "The .env file is served to the public" },
  { path: "/.git/config", looksSecret: (b) => /\[core\]|\[remote/.test(b), title: "The .git folder is served to the public" },
  { path: "/.aws/credentials", looksSecret: (b) => /aws_access_key_id/i.test(b), title: "AWS credentials are served to the public" },
  { path: "/config.json", looksSecret: (b, ct) => /json/.test(ct) && /(secret|password|apikey|api_key|token)/i.test(b), title: "A config file with secrets is served to the public" },
  { path: "/phpinfo.php", looksSecret: (b) => /phpinfo\(\)|PHP Version/i.test(b), title: "phpinfo() is exposed" },
  { path: "/server-status", looksSecret: (b) => /Apache Server Status/i.test(b), title: "The server-status page is exposed" },
  { path: "/actuator/env", looksSecret: (b, ct) => /json/.test(ct) && /"propertySources"|systemEnvironment/.test(b), title: "The Spring actuator env endpoint is exposed" },
];

/** Runs the hardening checks against a base URL of an app under test. Returns findings proven from real responses. */
export async function checkHardening(baseUrl: string): Promise<{ problems: Found[]; checked: number }> {
  const problems: Found[] = [];
  let checked = 0;
  const base = new URL(baseUrl);
  const https = base.protocol === "https:";

  // Send a probe Origin so we can tell a server that reflects any origin (the real risk) from a static "*".
  const root = await fetch(baseUrl, { redirect: "manual", headers: { origin: PROBE_ORIGIN }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!root) return { problems, checked };
  checked++;
  const h = root.headers;

  const csp = h.get("content-security-policy") ?? "";
  for (const header of HEADERS) {
    if (header.httpsOnly && !https) continue;
    // A CSP with frame-ancestors covers clickjacking, so X-Frame-Options is not also required then.
    if (header.name === "x-frame-options" && /frame-ancestors/i.test(csp)) continue;
    const v = h.get(header.name);
    if (v === null) problems.push(problem({ severity: "warning", title: `Missing security header: ${header.name}`, why: header.why, fix: header.fix, evidence: [`GET ${baseUrl} returned no ${header.name} header`, `Repeat it: curl -sI ${baseUrl}`] }));
    else if (header.ok && !header.ok(v)) problems.push(problem({ severity: "warning", title: `Weak security header: ${header.name}`, why: header.why, fix: header.fix, evidence: [`${header.name}: ${v.slice(0, 120)}`, `Repeat it: curl -sI ${baseUrl}`] }));
  }

  // CORS. The dangerous case is a server that REFLECTS any origin back with credentials — a browser does
  // allow that and any site can then read a logged-in user's data. A bare "*" is NOT that: browsers reject
  // "*" together with credentials, so that combination is a misconfiguration, not a credentialed leak.
  const acao = h.get("access-control-allow-origin");
  const creds = /true/i.test(h.get("access-control-allow-credentials") ?? "");
  if (acao === PROBE_ORIGIN && creds) problems.push(problem({ severity: "problem", title: "CORS reflected an untrusted origin with credentials", why: `Mtool sent an Origin it does not own (${PROBE_ORIGIN}) and the app echoed it back in Access-Control-Allow-Origin with Access-Control-Allow-Credentials: true. A server that reflects an arbitrary origin this way lets other sites read credentialed responses. Confirm the impact with a browser test using a logged-in session and real data.`, fix: "Echo back only an allow-list of trusted origins; never reflect the request's Origin when credentials are allowed.", evidence: [`Request Origin: ${PROBE_ORIGIN} → Access-Control-Allow-Origin: ${PROBE_ORIGIN}, Access-Control-Allow-Credentials: true`, `Repeat it: curl -sI -H 'Origin: ${PROBE_ORIGIN}' ${baseUrl}`] }));
  else if (acao === "*") problems.push(problem({ severity: "warning", title: "CORS allows any site (Access-Control-Allow-Origin: *)", why: "Any website can read this app's non-credentialed responses. Browsers block * together with credentials, so private data behind a login is not exposed by this alone, but public responses are open to every origin.", fix: "If the responses are not meant to be public, echo back only trusted origins instead of *.", evidence: ["Access-Control-Allow-Origin: *", `Repeat it: curl -sI -H 'Origin: ${PROBE_ORIGIN}' ${baseUrl}`] }));

  // Cookie flags — read only the attributes after name=value, so a value containing "secure" cannot fool the check.
  for (const c of (typeof h.getSetCookie === "function" ? h.getSetCookie() : [h.get("set-cookie")].filter(Boolean) as string[])) {
    const parts = c.split(";"); const name = (parts[0] ?? "").split("=")[0]!.trim();
    const attrs = parts.slice(1).map((a) => a.trim().toLowerCase());
    const has = (flag: string) => attrs.some((a) => a === flag || a.startsWith(`${flag}=`));
    const miss = [!has("httponly") && "HttpOnly", https && !has("secure") && "Secure", !has("samesite") && "SameSite"].filter(Boolean) as string[];
    if (name && miss.length) problems.push(problem({ severity: "warning", title: `Cookie ${name} is missing ${miss.join(", ")}`, why: "A cookie without these flags is easier to steal through scripts or sent on cross-site requests.", fix: `Set the cookie with ${miss.join(", ")}.`, evidence: [`Set-Cookie: ${name}=…`, `Repeat it: curl -sI ${baseUrl}`] }));
  }

  // Secret files served by accident.
  for (const e of EXPOSED) {
    const r = await fetch(new URL(e.path, base).href, { redirect: "manual", signal: AbortSignal.timeout(6000) }).catch(() => null);
    if (!r) continue;
    checked++;
    if (r.status !== 200) continue;
    const ct = r.headers.get("content-type") ?? "";
    const body = (await r.text().catch(() => "")).slice(0, 4000);
    if (e.looksSecret(body, ct)) problems.push(problem({ severity: "problem", title: e.title, why: "Anyone can download this over the web; it should never be reachable.", fix: `Stop serving ${e.path}: move it out of the web root or block it at the server.`, evidence: [`GET ${e.path} returned 200`, `Repeat it: curl -s ${new URL(e.path, base).href}`] }));
  }

  return { problems, checked };
}
