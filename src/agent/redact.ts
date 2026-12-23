/**
 * Masks secrets before any text leaves Mtool — live-watch events, command output and the audit log all pass
 * through here. A page's console line, a server log or a command's output can contain a token or a URL with a
 * password; streaming it raw would leak it to every client watching. This replaces the secret with a short hint.
 */
/** Secret shapes with no capture group — the whole match is masked. */
const WHOLE: RegExp[] = [
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----[\s\S]*?-----END[^-]*-----/g,
  /AKIA[0-9A-Z]{16}/g,
  /\bASIA[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{36,}/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/g,
  /\bAIza[0-9A-Za-z_\-]{35}/g,
  /\bsk-[A-Za-z0-9]{20,}/g,
  /\bsk_live_[A-Za-z0-9]{16,}/g,
  /\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}/g,
];
/** key = "value" — only the value (group 2) is masked, the label is kept so the line still reads. */
const KEY_VALUE = /((?:password|passwd|secret|token|api[_-]?key|authorization|bearer)\s*[:=]\s*["']?)([^"'\s,}&]{8,})/gi;
/** scheme://user:password@host — only the password is masked. */
const URL_CREDS = /(\b[a-z][a-z0-9+.\-]*:\/\/[^/\s:@]+:)([^/\s@]+)(@)/gi;

const hint = (s: string) => `${s.slice(0, 3)}…[redacted ${s.length}]`;

/** Returns the text with any secret-shaped value or URL password replaced by a short hint. Safe on any string. */
export function redact(text: string): string {
  if (!text) return text;
  let out = text.replace(URL_CREDS, (_m, a: string, _pw: string, c: string) => `${a}[redacted]${c}`);
  for (const re of WHOLE) out = out.replace(re, (m: string) => hint(m));
  out = out.replace(KEY_VALUE, (_m, label: string, value: string) => `${label}${hint(value)}`);
  return out;
}
