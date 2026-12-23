import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import type { FoundProject } from "../../contracts/setup.ts";
import { detect, posix } from "./detect.ts";
import { requirementsOf } from "./detect-python.ts";

const SKIP = /^(\.|\$|node_modules$|dist$|build$|out$|coverage$|venv$|env$|vendor$|target$|__pycache__$|site-packages$|mtool-)/;
const DEEP = 4, MOST = 12, MOST_FOLDERS = 400;
const isProject = (folder: string) => ["package.json", "requirements.txt", "pyproject.toml", "Pipfile"].some((f) => existsSync(join(folder, f)));

/** Names the reason that helps the developer, not the first technical one. */
async function reason(folder: string, problem: string): Promise<string> {
  const below = (await readdir(folder, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && !SKIP.test(d.name)).map((d) => join(folder, d.name));
  let text = "";
  for (const f of [folder, ...below]) text += `${await readFile(join(f, "package.json"), "utf8").catch(() => "")}\n${(await requirementsOf(f)) ?? ""}\n`;
  if (/not installed|fixed database|override|one command/.test(problem)) return problem;
  if (/@supabase\/|^\s*supabase\b/m.test(text)) return "It uses Supabase through its own client. That is a hosted database with real data, and Mtool cannot put a temporary one in its place";
  if (/"firebase|^\s*firebase/m.test(text)) return "It uses Firebase. Mtool can trace PostgreSQL projects only";
  if (/"(mongoose|mongodb)"|^\s*(pymongo|motor)\b/m.test(text)) return "It uses MongoDB. Mtool can trace PostgreSQL projects only";
  if (/"mysql2?"|^\s*(pymysql|mysqlclient|mysql-connector-python)\b/m.test(text)) return "It uses MySQL. Mtool can trace PostgreSQL projects only";
  if (/"(better-sqlite3|sqlite3)"/.test(text)) return "It uses SQLite. Mtool can trace PostgreSQL projects only";
  if (!/fastapi|flask|express|fastify|koa|"next"|nest/i.test(text)) return "It has no server that Mtool knows. A page or a script alone has no saved data to trace";
  return "No PostgreSQL package was found in it";
}

/** Projects below a folder that holds several of them. It only reads. */
export async function findProjects(root: string): Promise<FoundProject[]> {
  const found: FoundProject[] = [];
  let level = (await readdir(root, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && !SKIP.test(d.name)).map((d) => join(root, d.name)), seen = 0;
  for (let depth = 0; depth < DEEP && level.length && found.length < MOST; depth++) {
    const next: string[] = [];
    for (const folder of level) {
      if (++seen > MOST_FOLDERS || found.length >= MOST) break;
      const names = (await readdir(folder, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && !SKIP.test(d.name)).map((d) => join(folder, d.name));
      // A server and its page in two folders are one project.
      if (isProject(folder) || names.some(isProject)) {
        const problem = await detect(folder).then(() => null, (e: Error) => e.message);
        const own = names.filter(isProject);
        if (problem === null || isProject(folder) || own.length <= 4) { found.push({ folder, name: basename(folder), path: posix(relative(root, folder)), problem: problem === null ? null : await reason(folder, problem) }); continue; }
      }
      next.push(...names);
    }
    level = next;
  }
  return found.sort((a, b) => Number(!!a.problem) - Number(!!b.problem) || a.path.localeCompare(b.path));
}
