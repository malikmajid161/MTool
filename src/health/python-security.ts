/**
 * Python security detectors. Line-based regex matching on source, with exclusions for tests and comments.
 * Covers: pickle.loads on untrusted, yaml.load (unsafe default), subprocess shell=True with user input,
 * Flask/Django DEBUG=True, hardcoded Fernet/Django SECRET_KEY, requests verify=False, MD5/SHA1 for passwords.
 */
import type { SourceFile } from "./source.ts";
import type { Found } from "./tools.ts";
import { placeAt, isTest } from "./source.ts";

const PY = /\.py$/;
const at = (files: SourceFile[], file: string, line: number, title: string, why: string, fix: string, severity: "problem" | "warning" | "note" = "problem"): Found => ({ area: "security", severity, title, why, fix, evidence: [`${file}:${line}`], place: placeAt(files, file, line), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);

function check(f: SourceFile, files: SourceFile[]): Found[] {
  const out: Found[] = [];
  const lines = f.text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const line = raw.replace(/#.*$/, "");
    // pickle.loads / cPickle.loads — always dangerous on any external source
    if (/\b(?:pickle|cPickle|_pickle)\.(?:loads|load)\s*\(/.test(line)) {
      out.push(at(files, f.file, i + 1, "pickle is used to deserialize data", "pickle runs code while loading. Any untrusted input means remote code execution.", "Use a text format like JSON. If binary is required, use msgpack or protobuf with a schema.", "problem"));
    }
    // yaml.load without a Loader, or with yaml.Loader (unsafe)
    if (/\byaml\.load\s*\(/.test(line) && !/SafeLoader|safe_load|BaseLoader/.test(line)) {
      out.push(at(files, f.file, i + 1, "yaml.load is called without SafeLoader", "A crafted YAML document can construct arbitrary Python objects (code execution).", "Use yaml.safe_load(...) or pass Loader=yaml.SafeLoader.", "problem"));
    }
    // subprocess with shell=True + user input suggestion
    if (/\bsubprocess\.(?:run|call|check_call|check_output|Popen)\s*\(/.test(line) && /shell\s*=\s*True/.test(line)) {
      // Only warn if argument looks built from a variable (contains + or f-string or format)
      if (/\+|f["']|\.format\(|%[sd]/.test(line)) {
        out.push(at(files, f.file, i + 1, "subprocess is called with shell=True and a built string", "An attacker who controls part of the string can add shell operators and run their own commands.", "Pass a list of arguments (shell=False) and never let user input build the command string.", "problem"));
      } else {
        out.push(at(files, f.file, i + 1, "subprocess is called with shell=True", "shell=True runs through /bin/sh. It is error-prone even for static commands.", "Prefer shell=False with a list of arguments.", "warning"));
      }
    }
    // os.system with a built string
    if (/\bos\.system\s*\(/.test(line) && /\+|f["']|\.format\(|%[sd]/.test(line)) {
      out.push(at(files, f.file, i + 1, "os.system is called with a built string", "The command runs through a shell. Any variable part is a command-injection hole.", "Use subprocess.run([...]) with a list of arguments instead.", "problem"));
    }
    // Flask DEBUG
    if (/\bapp\.run\s*\([^)]*debug\s*=\s*True/.test(line)) {
      out.push(at(files, f.file, i + 1, "Flask app.run is called with debug=True", "Flask's debug mode enables a Werkzeug debugger that runs arbitrary code from the browser when an exception happens.", "Never run debug=True outside local development. Set debug from an env var only in development.", "problem"));
    }
    if (/\bFLASK_DEBUG\s*=\s*["']?1/.test(line) || /\bDJANGO_DEBUG\s*=\s*["']?True/i.test(line) || /\bDEBUG\s*=\s*True\b/.test(line)) {
      out.push(at(files, f.file, i + 1, "DEBUG is set to True in code", "A debugger or stack traces would be visible to users in production.", "Read DEBUG from os.environ only, and default to False.", "warning"));
    }
    // Django SECRET_KEY hardcoded
    if (/^\s*SECRET_KEY\s*=\s*["'][^"']{8,}["']/.test(line) && !/os\.environ|env\(/.test(line)) {
      out.push(at(files, f.file, i + 1, "SECRET_KEY is written in the code", "Anyone who reads the repo can forge sessions, CSRF tokens and signed URLs.", "Set SECRET_KEY = os.environ['DJANGO_SECRET_KEY'], and rotate the exposed one.", "problem"));
    }
    // requests / httpx verify=False
    if (/\b(?:requests|httpx|aiohttp)\.[a-z_]+\s*\([^)]*verify\s*=\s*False/.test(line)) {
      out.push(at(files, f.file, i + 1, "A Python HTTP call disables TLS verification", "A man-in-the-middle can present any certificate and the call accepts it.", "Remove verify=False, or pass verify='/path/to/ca-bundle.pem' if you pin a specific CA.", "problem"));
    }
    // MD5 or SHA1 for password hashing
    if (/\bhashlib\.(?:md5|sha1)\s*\(/.test(line) && /password|passwd|passphrase|secret/i.test(line)) {
      out.push(at(files, f.file, i + 1, "A weak hash (MD5/SHA1) is used on a credential", "MD5 and SHA1 are fast and broken for passwords. Cracking is cheap.", "Use passlib.hash.argon2 or bcrypt with a work factor >= 12.", "warning"));
    }
    // eval() or exec() on any non-literal
    const evalM = /\b(?:eval|exec)\s*\(\s*([^)]+)\)/.exec(line);
    if (evalM && !/^\s*["'][^"']*["']\s*$/.test(evalM[1]!.trim())) {
      out.push(at(files, f.file, i + 1, `Python ${evalM[0].split("(")[0]}(...) is called`, "Any string passed runs as Python code. With user input this is remote code execution.", "Remove eval/exec. Use a proper parser (ast.literal_eval for literals) or a restricted expression evaluator.", "problem"));
    }
    // insecure random for security context
    if (/\brandom\.(?:random|choice|randrange|randint|getrandbits|sample)\s*\(/.test(line)) {
      const window = lines.slice(Math.max(0, i - 3), i + 2).join("\n");
      if (/\b(?:token|secret|password|passcode|apikey|api[_-]?key|session[_-]?id|reset[_-]?code|otp|nonce|csrf|salt|cookie|authcode)\b/i.test(window)) {
        out.push(at(files, f.file, i + 1, "random module is used for a value that protects access", "Python's `random` is not cryptographically secure. An attacker can predict it.", "Use the `secrets` module (e.g., secrets.token_urlsafe(32)).", "warning"));
      }
    }
  }
  return out;
}

export function pythonSecurityChecks(files: SourceFile[]): Found[] {
  const found: Found[] = [];
  for (const f of files) {
    if (!PY.test(f.file) || isTest(f.file)) continue;
    found.push(...check(f, files));
  }
  return found;
}
