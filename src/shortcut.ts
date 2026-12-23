import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { HOME } from "./project.ts";

/** Puts Mtool on the desktop and into the Start menu of Windows. "--remove" takes both away again. */
const remove = process.argv.includes("--remove"), folder = process.argv.slice(2).find((a) => !a.startsWith("--"));
if (process.platform !== "win32") { console.error("Shortcuts are made on Windows only. Elsewhere start Mtool with: npm start"); process.exitCode = 1; }
else {
  const text = (t: string) => `'${t.replaceAll("'", "''")}'`, places = folder ? [text(resolve(process.env.INIT_CWD ?? ".", folder))] : ["[Environment]::GetFolderPath('Desktop')", "[Environment]::GetFolderPath('Programs')"];
  const icon = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "shell32.dll");
  const script = places.map((p) => `$f = Join-Path (${p}) 'Mtool.lnk'; ${remove ? "if (Test-Path $f) { Remove-Item $f }" : `$s = (New-Object -ComObject WScript.Shell).CreateShortcut($f); $s.TargetPath = ${text(join(resolve(HOME), "Mtool.cmd"))}; $s.WorkingDirectory = ${text(resolve(HOME))}; $s.IconLocation = ${text(existsSync(icon) ? `${icon},22` : "")}; $s.WindowStyle = 7; $s.Description = 'Finds a bug, proves the cause and tests the fix'; $s.Save()`}; Write-Output $f`).join("; ");
  const r = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true });
  if (r.status === 0) console.log(`${remove ? "Removed" : "Made"}:\n${r.stdout.trim()}`); else { console.error(r.stderr); process.exitCode = 1; }
}
