import assert from "node:assert/strict";
import { test } from "node:test";
import { mobileSecurityChecks } from "../src/health/mobile-security.ts";
const f = (file: string, text: string) => ({ file, text, lines: text.split("\n") });
const titles = (file: string, text: string) => mobileSecurityChecks([f(file, text)]).map((p) => p.title);

test("Android manifest: allowBackup true, cleartext true, exported true without perm", () => {
  const t = titles("app/src/main/AndroidManifest.xml", `<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:allowBackup="true" android:usesCleartextTraffic="true" android:debuggable="true"><activity android:name=".Main" android:exported="true"/></application></manifest>`);
  assert.ok(t.some((x) => /allowBackup is true/.test(x)));
  assert.ok(t.some((x) => /usesCleartextTraffic is true/.test(x)));
  assert.ok(t.some((x) => /exported without a permission/.test(x)));
  assert.ok(t.some((x) => /debuggable is true/.test(x)));
});

test("Android WebView with addJavascriptInterface is a problem", () => {
  const t = titles("app/src/main/java/Main.java", `webView.getSettings().setJavaScriptEnabled(true);\nwebView.addJavascriptInterface(new Bridge(), "Native");`);
  assert.ok(t.some((x) => /JavaScript enabled/.test(x)));
  assert.ok(t.some((x) => /bridges JavaScript to native code/.test(x)));
});

test("iOS NSAllowsArbitraryLoads is flagged", () => {
  const t = titles("ios/App/Info.plist", `<key>NSAppTransportSecurity</key><dict><key>NSAllowsArbitraryLoads</key><true/></dict>`);
  assert.ok(t.some((x) => /NSAllowsArbitraryLoads is true/.test(x)));
});

test("Electron: nodeIntegration/contextIsolation/webSecurity/allowRunning/remoteModule", () => {
  const t = titles("main.js", `new BrowserWindow({ webPreferences: { nodeIntegration: true, contextIsolation: false, webSecurity: false, allowRunningInsecureContent: true, enableRemoteModule: true } });`);
  assert.ok(t.some((x) => /nodeIntegration is true/.test(x)));
  assert.ok(t.some((x) => /contextIsolation is false/.test(x)));
  assert.ok(t.some((x) => /webSecurity is false/.test(x)));
  assert.ok(t.some((x) => /allowRunningInsecureContent is true/.test(x)));
  assert.ok(t.some((x) => /enableRemoteModule is true/.test(x)));
});

test("React Native WebView with originWhitelist='*'", () => {
  const t = titles("App.tsx", `import { WebView } from "react-native-webview";\nexport const A = () => <WebView originWhitelist={["*"]} source={{ uri: url }} />;`);
  assert.ok(t.some((x) => /accepts any origin/.test(x)));
});
