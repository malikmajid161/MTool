import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RequestError } from "../errors.ts";
import { execute } from "./tools.ts";

export interface Repository { owner: string; name: string; branch: string | null; url: string }

/** Accepts the address from the browser, also with a branch. Only github.com, only https. */
export function parseRepository(text: string): Repository {
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:\/tree\/([A-Za-z0-9][A-Za-z0-9._\/-]{0,200}))?\/?$/.exec(text.trim());
  if (!m || /^\.+$/.test(m[2]!) || m[3]?.includes("..")) throw new RequestError(400, "invalid_repository", "Give the address of a GitHub repository, such as https://github.com/owner/name");
  return { owner: m[1]!, name: m[2]!, branch: m[3] ?? null, url: `https://github.com/${m[1]}/${m[2]}.git` };
}

/** Copies the newest state into a temporary folder. Nothing of the repository runs. A private one works when Git on this computer has access. */
export async function cloneRepository(repo: Repository): Promise<{ root: string; revision: string; remove: () => Promise<void> }> {
  const folder = await mkdtemp(join(tmpdir(), "mtool-repo-")), root = join(folder, repo.name);
  const remove = () => rm(folder, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  const { code, output, late } = await execute(["git", "-c", "core.symlinks=false", "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "clone", "--depth", "1", "--no-recurse-submodules", ...(repo.branch ? ["--branch", repo.branch] : []), "--", repo.url, root], folder, 180, { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" });
  if (code === 0) {
    try {
      const head = await execute(["git", "rev-parse", "--verify", "HEAD"], root, 10);
      const revision = head.output.trim();
      if (head.code !== 0 || !/^[a-f0-9]{40}$/.test(revision)) throw new RequestError(400, "repository_unavailable", "Could not identify the checked-out commit.");
      return { root, revision, remove };
    } catch (error) { await remove(); throw error; }
  }
  await remove();
  const why = late ? "It took longer than 3 minutes" : code === null ? "Git is not installed" : /not found|could not read Username|Authentication failed|terminal prompts disabled/i.test(output) ? "It does not exist, or it is private and Git on this computer has no access" : /Remote branch .* not found/i.test(output) ? `It has no branch "${repo.branch}"` : output.trim().split("\n").at(-1) || "Git gave no reason";
  throw new RequestError(400, "repository_unavailable", `${repo.owner}/${repo.name} could not be copied. ${why}`);
}
