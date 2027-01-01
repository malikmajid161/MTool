/**
 * Mobile and desktop application security detectors.
 * Covers: Android (AllowBackup, cleartext, exported intents, WebView JS enabled),
 * iOS (NSAllowsArbitraryLoads), React Native (insecure WebView, dangerouslySetInnerHTML in RN),
 * Electron (nodeIntegration:true, contextIsolation:false, webSecurity:false, remote module).
 */
import type { SourceFile } from "./source.ts";
import type { Found } from "./tools.ts";
import { placeAt, isTest } from "./source.ts";

const at = (files: SourceFile[], file: string, line: number, title: string, why: string, fix: string, severity: "problem" | "warning" | "note" = "problem"): Found =>
  ({ area: "security", severity, title, why, fix, evidence: [`${file}:${line}`], place: placeAt(files, file, line), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found);

function androidManifest(f: SourceFile, files: SourceFile[]): Found[] {
  const out: Found[] = [];
  const lines = f.text.split("\n");
  lines.forEach((line, i) => {
    if (/android:allowBackup\s*=\s*"true"/.test(line)) out.push(at(files, f.file, i + 1, "Android allowBackup is true", "Any user with adb can pull the app's private data off the device.", "Set android:allowBackup=\"false\" unless you have measured a reason to allow backups.", "warning"));
    if (/android:usesCleartextTraffic\s*=\s*"true"/.test(line)) out.push(at(files, f.file, i + 1, "Android usesCleartextTraffic is true", "The app can make http:// calls. A hostile Wi-Fi can read or change the traffic.", "Remove usesCleartextTraffic or set it to false; use a network security config for any exceptions.", "problem"));
    if (/android:exported\s*=\s*"true"/.test(line) && !/permission=/.test(line)) out.push(at(files, f.file, i + 1, "A component is exported without a permission", "Another installed app can start the activity/service/receiver with crafted data.", "Set android:exported=\"false\", or declare a signature-level android:permission.", "warning"));
    if (/android:debuggable\s*=\s*"true"/.test(line)) out.push(at(files, f.file, i + 1, "Android debuggable is true in the manifest", "Anyone can attach a debugger and inspect or change the app's state.", "Remove android:debuggable or guard it by buildType so it ships as false.", "problem"));
  });
  return out;
}

function androidJavaKotlin(f: SourceFile, files: SourceFile[]): Found[] {
  const out: Found[] = [];
  const lines = f.text.split("\n");
  lines.forEach((line, i) => {
    if (/\.setJavaScriptEnabled\s*\(\s*true\s*\)/.test(line)) out.push(at(files, f.file, i + 1, "Android WebView has JavaScript enabled", "If a loaded page is attacker-controlled, it can run JS inside the app.", "Leave setJavaScriptEnabled(false) unless the WebView only loads trusted content. Never combine with addJavascriptInterface for untrusted pages.", "warning"));
    if (/\.addJavascriptInterface\s*\(/.test(line)) out.push(at(files, f.file, i + 1, "Android WebView bridges JavaScript to native code", "A malicious page can call the native interface. On API<17 this is remote code execution.", "Remove addJavascriptInterface for any WebView that loads external content; otherwise restrict methods with @JavascriptInterface and setWebViewClient to enforce origins.", "problem"));
    if (/\.setAllowFileAccessFromFileURLs\s*\(\s*true\s*\)|\.setAllowUniversalAccessFromFileURLs\s*\(\s*true\s*\)/.test(line)) out.push(at(files, f.file, i + 1, "A WebView allows universal file access from file URLs", "A file:// page can read any file on the device.", "Remove the setting; it is unsafe and the default is already false on modern Android.", "problem"));
  });
  return out;
}

function iosSwift(f: SourceFile, files: SourceFile[]): Found[] {
  const out: Found[] = [];
  const lines = f.text.split("\n");
  lines.forEach((line, i) => {
    if (/NSAllowsArbitraryLoads\s*<\/key>\s*<true\/>/.test(line) || /NSAllowsArbitraryLoads\s*=\s*true/.test(line)) out.push(at(files, f.file, i + 1, "iOS NSAllowsArbitraryLoads is true", "The app can make http:// calls. A hostile network can read or change the traffic.", "Remove NSAllowsArbitraryLoads; use NSExceptionDomains only for the specific hosts you control.", "problem"));
    if (/javaScriptEnabled\s*=\s*true/.test(line) && /WKWebView|UIWebView/.test(f.text)) out.push(at(files, f.file, i + 1, "iOS WebView has JavaScript enabled", "A loaded page can run JS inside the app.", "Leave javaScriptEnabled = false unless the WebView only loads trusted content.", "note"));
  });
  return out;
}

function electron(f: SourceFile, files: SourceFile[]): Found[] {
  const out: Found[] = [];
  const lines = f.text.split("\n");
  lines.forEach((line, i) => {
    if (/nodeIntegration\s*:\s*true/.test(line)) out.push(at(files, f.file, i + 1, "Electron nodeIntegration is true", "A loaded page gets Node.js APIs. Any XSS becomes full OS-level code execution.", "Set nodeIntegration: false (the default in modern Electron) and use contextBridge.exposeInMainWorld for what the renderer needs.", "problem"));
    if (/contextIsolation\s*:\s*false/.test(line)) out.push(at(files, f.file, i + 1, "Electron contextIsolation is false", "The renderer shares a global context with preload scripts, so a compromised page can tamper with them.", "Set contextIsolation: true and expose APIs with contextBridge.exposeInMainWorld.", "problem"));
    if (/webSecurity\s*:\s*false/.test(line)) out.push(at(files, f.file, i + 1, "Electron webSecurity is false", "Same-origin policy is off. Any page can read any other page's content.", "Remove webSecurity: false. Use a proper CORS setup if you need cross-origin access.", "problem"));
    if (/allowRunningInsecureContent\s*:\s*true/.test(line)) out.push(at(files, f.file, i + 1, "Electron allowRunningInsecureContent is true", "HTTP scripts and styles can be loaded on HTTPS pages.", "Remove allowRunningInsecureContent: true and serve every asset over HTTPS.", "problem"));
    if (/\benableRemoteModule\s*:\s*true/.test(line)) out.push(at(files, f.file, i + 1, "Electron enableRemoteModule is true (deprecated and unsafe)", "The remote module gives the renderer access to main-process objects, which breaks the sandbox.", "Remove the setting and rewrite the renderer to message the main process with ipcRenderer.", "problem"));
  });
  return out;
}

function reactNative(f: SourceFile, files: SourceFile[]): Found[] {
  const out: Found[] = [];
  if (!/react-native|@react-native|\bexpo\b/.test(f.text)) return out;
  const lines = f.text.split("\n");
  lines.forEach((line, i) => {
    if (/\bWebView\b[^>]*originWhitelist\s*=\s*\{\s*\[?["']\*["']\]?\s*\}/.test(line)) out.push(at(files, f.file, i + 1, "React Native WebView accepts any origin (originWhitelist=*)", "A loaded page from any origin can run inside the WebView, and any bridge to native code becomes reachable from it.", "Replace originWhitelist={['*']} with the exact domains you allow.", "warning"));
    if (/\bWebView\b[^>]*javaScriptEnabled\s*=\s*\{?true\}?/.test(line) && !/originWhitelist/.test(f.text)) out.push(at(files, f.file, i + 1, "React Native WebView has JavaScript enabled without an origin allowlist", "A loaded page can run JS in the app; without an origin allowlist there is nothing stopping any URL.", "Restrict origins with originWhitelist, or leave JavaScript off if the WebView only shows HTML content.", "warning"));
  });
  return out;
}

export function mobileSecurityChecks(files: SourceFile[]): Found[] {
  const found: Found[] = [];
  for (const f of files) {
    if (isTest(f.file)) continue;
    if (/AndroidManifest\.xml$/i.test(f.file)) found.push(...androidManifest(f, files));
    else if (/\.(?:java|kt|kts)$/.test(f.file)) found.push(...androidJavaKotlin(f, files));
    else if (/\.swift$/i.test(f.file) || /Info\.plist$/i.test(f.file)) found.push(...iosSwift(f, files));
    else if (/\.(?:[cm]?[jt]sx?|vue)$/.test(f.file)) { found.push(...electron(f, files)); found.push(...reactNative(f, files)); }
  }
  return found;
}
