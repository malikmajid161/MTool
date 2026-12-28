/**
 * One notification of the operating system. On Windows a click opens the report in the default browser.
 * Nothing leaves the computer, and nothing is installed or registered: Windows shows the message as coming
 * from "Windows PowerShell", because Mtool has no installed application of its own.
 */
import { spawn } from "node:child_process";

export interface Notice { title: string; text: string; /** A local address to open on a click. */ url: string }
export interface Shown { shown: boolean; message: string }

const clean = (t: string, most: number) => t.replace(/[\u0000-\u001f\u007f\ufffe\uffff]+/g, " ").trim().slice(0, most);
const xml = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Project names and findings come from other people's files, so everything is escaped. */
export const toast = (n: Notice) => `<toast activationType="protocol" launch="${xml(n.url)}"><visual><binding template="ToastGeneric"><text>${xml(clean(n.title, 90))}</text><text>${xml(clean(n.text, 220))}</text></binding></visual></toast>`;

// The text arrives in an environment variable, never as part of the script.
const WINDOWS = `$ErrorActionPreference='Stop'
[void][Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]
[void][Windows.Data.Xml.Dom.XmlDocument,Windows.Data.Xml.Dom,ContentType=WindowsRuntime]
$x=New-Object Windows.Data.Xml.Dom.XmlDocument
$x.LoadXml($env:MTOOL_TOAST)
$n=[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe')
try { $s=[string]$n.Setting } catch { $s='Enabled' }
if ($s -ne 'Enabled') { [Console]::Error.Write("Notifications are switched off in Windows ($s)"); exit 3 }
$n.Show((New-Object Windows.UI.Notifications.ToastNotification $x))`;

export function notify(n: Notice): Promise<Shown> {
  const title = clean(n.title, 90), text = clean(n.text, 220);
  const [program, args, env] =
    process.platform === "win32" ? ["powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(WINDOWS, "utf16le").toString("base64")], { MTOOL_TOAST: toast(n) }] as const
    : process.platform === "darwin" ? ["osascript", ["-e", 'display notification (system attribute "MTOOL_TEXT") with title (system attribute "MTOOL_TITLE")'], { MTOOL_TEXT: text, MTOOL_TITLE: title }] as const
    : ["notify-send", ["--app-name=Mtool", "--", title, text], {}] as const;
  return new Promise((done) => {
    let problem = "";
    const child = spawn(program, [...args], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, ...env }, timeout: 20_000 });
    child.stderr.on("data", (d) => { if (problem.length < 400) problem += d; });
    child.once("error", (e: NodeJS.ErrnoException) => done({ shown: false, message: e.code === "ENOENT" ? `${program} is not available on this computer` : e.message }));
    child.once("close", (code) => done(code === 0 ? { shown: true, message: "" } : { shown: false, message: code === 3 ? problem : "The system did not accept the notification" }));
  });
}
