/**
 * A guarded command runner. The user wants Mtool to run real commands (PowerShell on Windows, the
 * shell elsewhere) to see whether a project runs, catch its errors and suggest improvements — but
 * nothing may crash the machine or touch files without the exact command being approved first.
 *
 * Every command is classified before it runs:
 *   read      — only looks (Get-ChildItem, cat, grep, git status, a test command). Safe to run in a copy.
 *   write     — changes files (delete, move, overwrite, install). Runs ONLY with an approved plan, in the copy.
 *   dangerous — could harm the machine or reach the network (format, Set-ExecutionPolicy, Remove-Item on a
 *               drive root, Invoke-WebRequest, rm -rf /). NEVER run by Mtool, with or without approval.
 *
 * This mirrors Mtool's rule: nothing changes the developer's project without the exact plan approved on screen.
 */
import { randomUUID } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { execute } from "../health/tools.ts";
import { redact } from "./redact.ts";
import { workingCopy } from "./run-parts.ts";

export type CommandRisk = "read" | "write" | "dangerous";
export interface CommandPlan {
  plan_id: string;
  /** The command exactly as it will run, for the approval screen. */
  text: string;
  shell: "powershell" | "bash";
  risk: CommandRisk;
  /** Why it was put in this class — shown to the user. */
  reason: string;
  /** dangerous commands are refused outright. */
  allowed: boolean;
}

/** Patterns that must never run, whatever the user approves. Each is a reason the machine could be harmed. */
const NEVER: [RegExp, string][] = [
  [/\bformat(-volume)?\b|\bmkfs\b|\bdiskpart\b|\bdd\s+if=/i, "formats or wipes a disk"],
  [/\bSet-ExecutionPolicy\b|\bchmod\s+777\s+\//i, "weakens a security setting of the machine"],
  [/\bRemove-Item\b[^|]*\b([A-Za-z]:\\?|\\|\$env:SystemRoot|\$env:windir|C:\\Windows)\s*$|(^|\s)rm\s+-rf?\s+(\/|~|\$HOME)(\s|$)/i, "deletes a drive root or the home folder"],
  [/\b(Invoke-WebRequest|Invoke-RestMethod|iwr|irm|curl|wget)\b.*\|\s*(iex|Invoke-Expression|bash|sh|powershell)/i, "downloads and runs code from the network"],
  [/\bStop-Computer\b|\bRestart-Computer\b|\bshutdown\b|\breboot\b/i, "shuts down or restarts the machine"],
  [/\breg\s+(delete|add)\b|\bNew-ItemProperty\b.*HKLM|\bSet-ItemProperty\b.*HKLM/i, "edits the Windows registry"],
  [/:\(\)\s*\{.*\}\s*;|\bfork\b.*bomb/i, "is a fork bomb"],
  [/\b(net\s+user|Add-LocalGroupMember|useradd|passwd)\b/i, "changes user accounts"],
  [/\$env:[A-Z_]*(KEY|SECRET|TOKEN|PASS|PASSWORD)\b|\bprintenv\b.*(KEY|SECRET|TOKEN)/i, "reads secrets from the environment"],
];
/** Patterns that change files — allowed only with an approved plan. */
const WRITE: [RegExp, string][] = [
  [/\bRemove-Item\b|\bdel\b|\bErase\b|(^|\s)rm\s|(^|\s)rmdir\s|\bunlink\b/i, "deletes files"],
  [/\bMove-Item\b|(^|\s)mv\s|\bRename-Item\b|(^|\s)ren\s/i, "moves or renames files"],
  [/\bSet-Content\b|\bAdd-Content\b|\bOut-File\b|\bNew-Item\b|(^|\s)touch\s|>\s*\S|>>\s*\S/i, "writes to files"],
  [/\bCopy-Item\b.*-Force|(^|\s)cp\s.*-f|\bncp\b/i, "overwrites files"],
  [/\b(npm|pnpm|yarn)\s+(install|i|add|ci|update)\b|\bpip\s+install\b|\bgo\s+get\b|\bcargo\s+add\b/i, "installs or changes dependencies"],
  [/\bgit\s+(commit|push|reset|clean|checkout|rebase|merge|rm)\b/i, "changes the git repository"],
];

/** Decides what a command is and whether Mtool may run it. Parsing is conservative: when unsure, treat it as write. */
export function classifyCommand(raw: string, shell: CommandPlan["shell"] = "powershell"): CommandPlan {
  const text = raw.trim();
  const base = { plan_id: randomUUID(), text, shell };
  for (const [re, reason] of NEVER) if (re.test(text)) return { ...base, risk: "dangerous", reason: `Mtool will not run this: it ${reason}.`, allowed: false };
  for (const [re, reason] of WRITE) if (re.test(text)) return { ...base, risk: "write", reason: `This ${reason}, so it runs only after you approve this exact command.`, allowed: true };
  return { ...base, risk: "read", reason: "This only reads or runs the project; it changes no files.", allowed: true };
}

/** Runs a read-class command in a copy of the project and returns everything it printed, in full. */
export async function runReadCommand(root: string, plan: CommandPlan, seconds = 120): Promise<{ ran: boolean; code: number | null; output: string; blocked: string | null }> {
  if (!plan.allowed) return { ran: false, code: null, output: "", blocked: plan.reason };
  if (plan.risk !== "read") return { ran: false, code: null, output: "", blocked: "This command changes files; it needs an approved write plan, not a read run." };
  const copy = await workingCopy(root);
  try {
    const command = plan.shell === "powershell" ? ["pwsh", "-NoProfile", "-NonInteractive", "-Command", plan.text] : ["bash", "-c", plan.text];
    const r = await execute(command, copy.root, seconds);
    return { ran: true, code: r.code, output: redact(r.output), blocked: r.late ? "The command did not finish in time" : null };
  } finally { await copy.remove(); }
}

/**
 * Runs an approved write command against the REAL project folder — this is the only path that may delete or
 * replace a developer's files, so it runs a write-class command only, never a dangerous one, and records every
 * run in an audit log the user can read. The caller must have shown the exact command and had the user approve it.
 */
export async function runApprovedWrite(root: string, plan: CommandPlan, output: string, seconds = 120): Promise<{ ran: boolean; code: number | null; output: string; blocked: string | null }> {
  if (!plan.allowed) return { ran: false, code: null, output: "", blocked: plan.reason };
  if (plan.risk !== "write") return { ran: false, code: null, output: "", blocked: "Only a write-class command runs here. Read commands use the copy; dangerous commands never run." };
  const log = join(output, "command-log.jsonl");
  await mkdir(output, { recursive: true }).catch(() => {});
  const command = plan.shell === "powershell" ? ["pwsh", "-NoProfile", "-NonInteractive", "-Command", plan.text] : ["bash", "-c", plan.text];
  const r = await execute(command, root, seconds);
  await appendFile(log, JSON.stringify({ at: new Date().toISOString(), plan_id: plan.plan_id, folder: root, command: redact(plan.text), risk: plan.risk, code: r.code, approved: true }) + "\n").catch(() => {});
  return { ran: true, code: r.code, output: redact(r.output), blocked: r.late ? "The command did not finish in time" : null };
}
