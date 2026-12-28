/**
 * One notification of the operating system. On Windows a click opens the report in the default browser.
 * Nothing leaves the computer, and nothing is installed or registered: Windows shows the message as coming
 * from "Windows PowerShell", because Mtool has no installed application of its own.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";

export interface Notice { title: string; text: string; /** A local address to open on a click. */ url: string }
export interface Shown { shown: boolean; message: string }

const clean = (t: string, most: number) => t.replace(/[\u0000-\u001f\u007f\ufffe\uffff]+/g, " ").trim().slice(0, most);
const xml = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Project names and findings come from other people's files, so everything is escaped. */
export const toast = (n: Notice) => `<toast activationType="protocol" launch="${xml(n.url)}"><visual><binding template="ToastGeneric"><text>${xml(clean(n.title, 90))}</text><text>${xml(clean(n.text, 220))}</text></binding></visual></toast>`;

// The text arrives in an environment variable, never as part of the script. Reasons go to standard output,
// because PowerShell mixes its own progress records into the error stream.
const WINDOWS = `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'
$id='{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
try {
  [void][Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]
  [void][Windows.Data.Xml.Dom.XmlDocument,Windows.Data.Xml.Dom,ContentType=WindowsRuntime]
  $x=New-Object Windows.Data.Xml.Dom.XmlDocument
  $x.LoadXml($env:MTOOL_TOAST)
  $n=[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id)
  # Windows has no setting to report before the first notification, so an empty answer is not a refusal.
  $s=''; try { $s=[string]$n.Setting } catch {}
  if ($s -like 'Disabled*') { [Console]::Out.Write("Notifications are switched off in Windows settings ($s)"); exit 3 }
  $t=New-Object Windows.UI.Notifications.ToastNotification $x
  $t.Tag=$env:MTOOL_TAG; $t.Group='mtool'
  $n.Show($t)
  # Show() is silent when Windows drops the message. The notification list tells whether it arrived.
  $known=$null
  foreach ($i in 1..10) { Start-Sleep -Milliseconds 200; try { $known=@([Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory($id) | Where-Object { $_.Tag -eq $env:MTOOL_TAG }).Count } catch { break }; if ($known) { break } }
  if ($known -eq 0) { [Console]::Out.Write('Windows did not list the notification'); exit 3 }
} catch { [Console]::Out.Write($_.Exception.Message); exit 3 }`;

export function notify(n: Notice): Promise<Shown> {
  const title = clean(n.title, 90), text = clean(n.text, 220);
  const [program, args, env] =
    process.platform === "win32" ? ["powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(WINDOWS, "utf16le").toString("base64")], { MTOOL_TOAST: toast(n), MTOOL_TAG: randomBytes(6).toString("hex") }] as const
    : process.platform === "darwin" ? ["osascript", ["-e", 'display notification (system attribute "MTOOL_TEXT") with title (system attribute "MTOOL_TITLE")'], { MTOOL_TEXT: text, MTOOL_TITLE: title }] as const
    : ["notify-send", ["--app-name=Mtool", "--", title, text], {}] as const;
  return new Promise((done) => {
    let problem = "";
    const child = spawn(program, [...args], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, ...env }, timeout: 40_000 });
    child.stdout.on("data", (d) => { if (problem.length < 400) problem += d; });
    child.once("error", (e: NodeJS.ErrnoException) => done({ shown: false, message: e.code === "ENOENT" ? `${program} is not available on this computer` : e.message }));
    child.once("close", (code) => done(code === 0 ? { shown: true, message: "" } : { shown: false, message: code === 3 && problem ? clean(problem, 200) : "The system did not accept the notification" }));
  });
}
