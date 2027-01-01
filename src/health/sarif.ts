/**
 * Emits a SARIF 2.1.0 report for a finished HealthReview. GitHub Code Scanning and most CI vendors read this.
 * Also maps each finding title to an OWASP Top 10 or CWE id where one fits; others land under a generic rule.
 */
import type { HealthProblem, HealthReview } from "../../contracts/health.ts";

/** Title → OWASP 2021 category + CWE where it fits. Conservative — leave unknown ones to the fallback rule. */
const MAP: { test: RegExp; owasp: string; cwe: string }[] = [
  { test: /value is written into the text of a query|SQL injection/i, owasp: "A03:2021-Injection", cwe: "CWE-89" },
  { test: /shell command is built from user input|shell=True and a built string|os\.system is called with a built string/i, owasp: "A03:2021-Injection", cwe: "CWE-78" },
  { test: /innerHTML is set from user input|dangerouslySetInnerHTML receives user input/i, owasp: "A03:2021-Injection", cwe: "CWE-79" },
  { test: /eval is called|new Function|setTimeout is called with a string|Python (?:eval|exec)/i, owasp: "A03:2021-Injection", cwe: "CWE-94" },
  { test: /safe-path check|Path Traversal/i, owasp: "A01:2021-Broken Access Control", cwe: "CWE-22" },
  { test: /redirect target comes from user input|browser redirect target/i, owasp: "A01:2021-Broken Access Control", cwe: "CWE-601" },
  { test: /server-side HTTP call uses a URL from user input|SSRF/i, owasp: "A10:2021-Server-Side Request Forgery", cwe: "CWE-918" },
  { test: /poison the object prototype|prototype pollution/i, owasp: "A08:2021-Software and Data Integrity Failures", cwe: "CWE-1321" },
  { test: /regular expression can take very long|ReDoS/i, owasp: "A05:2021-Security Misconfiguration", cwe: "CWE-1333" },
  { test: /state-changing route has no visible CSRF|CSRF/i, owasp: "A01:2021-Broken Access Control", cwe: "CWE-352" },
  { test: /jwt\.verify|jwt\.sign uses a short secret/i, owasp: "A07:2021-Identification and Authentication Failures", cwe: "CWE-345" },
  { test: /authentication-style route has no rate limit/i, owasp: "A04:2021-Insecure Design", cwe: "CWE-307" },
  { test: /TLS certificate check is turned off|NODE_TLS_REJECT_UNAUTHORIZED|disables TLS verification/i, owasp: "A02:2021-Cryptographic Failures", cwe: "CWE-295" },
  { test: /outbound call uses http:\/\/ \(no TLS\)|not protected by HTTPS/i, owasp: "A02:2021-Cryptographic Failures", cwe: "CWE-319" },
  { test: /Math.random is used for a value that protects access|random module is used for a value that protects access/i, owasp: "A02:2021-Cryptographic Failures", cwe: "CWE-338" },
  { test: /A secret is written in the code|key is written in the code|SECRET_KEY is written in the code|provider key is written in the code|is stored in Git|committed to Git history/i, owasp: "A02:2021-Cryptographic Failures", cwe: "CWE-798" },
  { test: /pickle is used to deserialize|yaml.load is called without SafeLoader/i, owasp: "A08:2021-Software and Data Integrity Failures", cwe: "CWE-502" },
  { test: /Flask app.run is called with debug=True|DEBUG is set to True in code/i, owasp: "A05:2021-Security Misconfiguration", cwe: "CWE-16" },
  { test: /weak hash \(MD5\/SHA1\)/i, owasp: "A02:2021-Cryptographic Failures", cwe: "CWE-327" },
  { test: /Strict-Transport-Security|Content-Security-Policy|X-Content-Type-Options|X-Powered-By|Cookie .* is missing/i, owasp: "A05:2021-Security Misconfiguration", cwe: "CWE-16" },
  { test: /Dockerfile|docker-compose|Kubernetes|privileged|hostNetwork|runAsUser|0\.0\.0\.0\/0|publicly reachable|without encryption at rest/i, owasp: "A05:2021-Security Misconfiguration", cwe: "CWE-732" },
  { test: /Scoped dependencies look internal|dependency confusion/i, owasp: "A08:2021-Software and Data Integrity Failures", cwe: "CWE-829" },
  { test: /packages? have known weaknesses|Rust crate .* has a known weakness/i, owasp: "A06:2021-Vulnerable and Outdated Components", cwe: "CWE-1104" },
  { test: /A prompt is built directly from user input|LLM output is passed to eval|An LLM call runs inside an unbounded loop|An AI provider key is written in the code/i, owasp: "A03:2021-Injection", cwe: "CWE-1039" },
  { test: /allowBackup|usesCleartextTraffic|exported without a permission|debuggable is true|NSAllowsArbitraryLoads|nodeIntegration|contextIsolation|webSecurity|allowRunningInsecureContent|enableRemoteModule|WebView/i, owasp: "A05:2021-Security Misconfiguration", cwe: "CWE-1059" },
];

interface SarifResult { ruleId: string; level: "error" | "warning" | "note"; message: { text: string }; locations: { physicalLocation: { artifactLocation: { uri: string }; region: { startLine: number } } }[]; properties: { severity: string; owasp?: string; cwe?: string } }

function mapRule(title: string): { ruleId: string; owasp?: string; cwe?: string } {
  for (const m of MAP) if (m.test.test(title)) return { ruleId: m.owasp, owasp: m.owasp, cwe: m.cwe };
  return { ruleId: "mtool.finding" };
}

export function toSarif(review: HealthReview): object {
  const results: SarifResult[] = [];
  const rules = new Map<string, { id: string; name: string; shortDescription: { text: string }; properties: { owasp?: string; cwe?: string } }>();
  for (const p of review.problems as HealthProblem[]) {
    const rule = mapRule(p.title);
    if (!rules.has(rule.ruleId)) rules.set(rule.ruleId, { id: rule.ruleId, name: rule.ruleId, shortDescription: { text: rule.ruleId === "mtool.finding" ? "Mtool finding" : rule.ruleId }, properties: { owasp: rule.owasp, cwe: rule.cwe } });
    const level = p.severity === "problem" ? "error" : p.severity === "warning" ? "warning" : "note";
    if (!p.place) continue;
    results.push({ ruleId: rule.ruleId, level, message: { text: `${p.title} — ${p.why}` }, locations: [{ physicalLocation: { artifactLocation: { uri: p.place.file }, region: { startLine: p.place.line } } }], properties: { severity: p.severity, ...(rule.owasp ? { owasp: rule.owasp } : {}), ...(rule.cwe ? { cwe: rule.cwe } : {}) } });
  }
  return {
    version: "2.1.0",
    $schema: "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json",
    runs: [{
      tool: { driver: { name: "Mtool", version: "1.0.0", informationUri: "https://github.com/malikmajid161/MTool", rules: [...rules.values()] } },
      results,
      invocations: [{ executionSuccessful: review.status === "finished", endTimeUtc: review.finished_at ?? undefined, exitCode: review.verdict === "broken" ? 1 : 0 }],
      properties: { verdict: review.verdict, summary: review.summary },
    }],
  };
}
