import { unityRoot, generatedUnity } from "./unity-scope.ts";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join, relative, sep } from "node:path";
import type { ProjectPart } from "../../contracts/examination.ts";
import { fixedDatabase, posix } from "../init/detect.ts";
import { requirementsOf } from "../init/detect-python.ts";
import type { Part } from "../health/tools.ts";

const SKIP = /^(\.|node_modules$|dist|.*[-_]dist$|build$|out$|release|coverage$|venv$|env$|vendor$|target$|__pycache__$|site-packages$|mtool-|samples$|examples$|fixtures$)/;
const DEEP = 4;

export interface Service { folder: string; app: string; kind: "FastAPI" | "Flask" | "Django"; /** null: the project does not say which packages it needs. */ requirements: string | null; imports: string[]; /** Names in the code, which differ from the package names. */ modules: string[]; database: string | null; variables: string[]; fixed: string | null; tests: boolean }
export interface NodeService { folder: string; name: string; start: string[]; database: string | null }
export interface Understanding { parts: ProjectPart[]; packages: Part[]; pages: Part[]; services: Service[]; nodeServices: NodeService[]; /** Folders with plain HTML pages and no build. */ sites: { folder: string; name: string }[] }

async function text(folder: string, depth = 0): Promise<{ path: string; text: string }[]> {
  if (depth > 4) return [];
  const found = [];
  for (const d of await readdir(folder, { withFileTypes: true })) {
    if (SKIP.test(d.name)) continue;
    const path = join(folder, d.name);
    if (d.isDirectory()) found.push(...await text(path, depth + 1));
    else if (d.name.endsWith(".py") && (await stat(path)).size < 500_000) found.push({ path, text: await readFile(path, "utf8") });
  }
  return found;
}

/** Part of every Python, so nobody has to install them. */
const BUILT_IN = new Set("abc argparse array ast asyncio base64 binascii bisect builtins calendar cmath codecs collections concurrent configparser contextlib copy csv ctypes dataclasses datetime decimal difflib email enum errno functools gc getpass glob gzip hashlib heapq hmac html http imaplib importlib inspect io ipaddress itertools json locale logging math mimetypes multiprocessing numbers operator os pathlib pickle platform pprint queue random re sched secrets select shelve shlex shutil signal smtplib socket socketserver sqlite3 ssl stat statistics string struct subprocess sys tempfile textwrap threading time timeit tkinter tomllib traceback types typing unittest urllib uuid warnings wave weakref webbrowser winreg winsound xml zipfile zlib zoneinfo __future__".split(" "));
const PACKAGE: Record<string, string> = { flask_cors: "flask-cors", flask_sqlalchemy: "flask-sqlalchemy", dotenv: "python-dotenv", cv2: "opencv-python", PIL: "pillow", sklearn: "scikit-learn", yaml: "pyyaml", bs4: "beautifulsoup4", jwt: "pyjwt", MySQLdb: "mysqlclient", mysql: "mysql-connector-python", psycopg2: "psycopg2-binary", serial: "pyserial" };
const DATABASES: [RegExp, string][] = [[/^(psycopg2?|asyncpg|pg8000)$/, "PostgreSQL"], [/^(pymysql|MySQLdb|mysql|aiomysql|flask_mysqldb)$/i, "MySQL"], [/^(pymongo|motor|mongoengine)$/, "MongoDB"], [/^sqlite3$/, "SQLite"], [/^supabase$/, "Supabase"]];

async function serviceAt(folder: string, requirements: string | null): Promise<Service | null> {
  const code = await text(folder), at = (p: string) => posix(relative(folder, p));
  const apps = code.filter((c) => !/(^|\/)tests?\//.test(at(c.path))).flatMap((c) => [...c.text.matchAll(/^(\w+)\s*(?::\s*\w+\s*)?=\s*(FastAPI|Flask)\(/gm)].map((m) => ({ file: at(c.path), name: m[1]!, kind: m[2] as Service["kind"] })));
  // Some projects build the app in a function.
  const factories = code.filter((c) => !/(^|\/)tests?\//.test(at(c.path))).flatMap((c) => [...c.text.matchAll(/^def\s+(create_app|make_app|build_app|get_app)\(\s*\)/gm)].map((m) => ({ file: at(c.path), name: `${m[1]}()`, kind: (/FastAPI\(/.test(c.text) ? "FastAPI" : "Flask") as Service["kind"] })));
  const django = existsSync(join(folder, "manage.py")) && code.some((c) => /django/.test(c.text)) ? [{ file: "manage.py", name: "", kind: "Django" as const }] : [];
  const app = [...apps.sort((a, b) => a.file.split("/").length - b.file.split("/").length), ...factories, ...django][0];
  if (!app) return null;
  const own = new Set(code.flatMap((c) => at(c.path).split("/").map((x) => x.replace(/\.py$/, ""))));
  const used = [...new Set(code.flatMap((c) => [...c.text.matchAll(/^\s*(?:from\s+([A-Za-z_]\w*)[\w.]*\s+import|import\s+([A-Za-z_][\w., ]*))/gm)].flatMap((m) => (m[1] ?? m[2]!).split(",").map((x) => x.trim().split(/[. ]/)[0]!))))].filter(Boolean);
  const modules = used.filter((x) => !BUILT_IN.has(x) && !own.has(x)), imports = modules.map((x) => PACKAGE[x] ?? x.toLowerCase()).sort(), store = DATABASES.find(([r]) => used.some((x) => r.test(x)))?.[1] ?? null;
  const fixed = code.map((c) => ({ file: at(c.path), line: fixedDatabase(c.text) })).find((c) => c.line);
  return { folder, kind: app.kind, requirements, imports, modules, database: store, app: `${app.file.replace(/\.py$/, "").replace(/\/__init__$/, "").replaceAll("/", ".")}:${app.name}`, variables: [...new Set(code.flatMap((c) => [...c.text.matchAll(/(?:environ(?:\.get)?|getenv)\s*[[(]\s*["'](\w+)["']/g)].map((m) => m[1]!)))], fixed: fixed ? `${fixed.file}:${fixed.line}` : null, tests: code.some((c) => /(^|\/)test_[^/]*\.py$|_test\.py$/.test(at(c.path))) };
}

/** Finds every page, service and package of a project, whatever its layout. It only reads. */
export async function understand(root: string): Promise<Understanding> {
  const unity = unityRoot(root);
  const packages: Part[] = [], services: Service[] = [], sites: Understanding["sites"] = [], parts: ProjectPart[] = [];
  const walk = async (folder: string, depth: number): Promise<void> => {
    const own = await readFile(join(folder, "package.json"), "utf8").catch(() => null);
    if (own) try { packages.push({ folder, name: posix(relative(root, folder)), pkg: JSON.parse(own) }); } catch { /* npm reports it */ }
    const requirements = await requirementsOf(folder);
    const names = await readdir(folder), scripts = names.filter((n) => n.endsWith(".py")), inside = services.some((s) => folder.startsWith(s.folder + sep));
    // Without a list of packages, the imports still show what this is.
    const marked = !inside && (/^\s*(fastapi|flask|django)\b/im.test(requirements ?? "") || names.includes("manage.py") || (await Promise.all(scripts.map((n) => readFile(join(folder, n), "utf8").catch(() => "")))).some((t) => /^\s*(from|import)\s+(flask|fastapi)\b/m.test(t)));
    if (marked) { const s = await serviceAt(folder, requirements); if (s) services.push(s); }
    if (!own && names.includes("index.html") && !packages.some((p) => p.folder !== root && folder.startsWith(p.folder + sep)) && !names.includes("vite.config.ts")) sites.push({ folder, name: posix(relative(root, folder)) || "." });
    if (depth < DEEP) for (const d of await readdir(folder, { withFileTypes: true })) if (d.isDirectory() && !(unity && depth === 0 && generatedUnity.has(d.name)) && !SKIP.test(d.name)) await walk(join(folder, d.name), depth + 1);
  };
  await walk(root, 0);
  const deps = (p: Part) => ({ ...p.pkg.dependencies, ...p.pkg.devDependencies });
  const pages = packages.filter((p) => "vite" in deps(p) && existsSync(join(p.folder, "index.html")));
  for (const p of packages) {
    const page = pages.includes(p), d = deps(p);
    parts.push({ folder: p.name || ".", kind: page ? "page" : "package", name: p.name ? basename(p.folder) : basename(root), what: [page ? "page with Vite" : "", "react" in d ? "React" : "vue" in d ? "Vue" : "svelte" in d ? "Svelte" : "", "electron" in d ? "Electron" : "", ["express", "fastify", "koa", "hono"].find((x) => x in d) ?? ""].filter(Boolean).join(", ") || "package", missing: Object.keys(d).length && !existsSync(join(p.folder, "node_modules")) && !existsSync(join(root, "node_modules")) ? ["node_modules (run npm install)"] : [] });
  }
  const NODE_DB: [string, string][] = [["pg", "PostgreSQL"], ["postgres", "PostgreSQL"], ["mysql2", "MySQL"], ["mysql", "MySQL"], ["better-sqlite3", "SQLite"], ["sqlite3", "SQLite"], ["mongodb", "MongoDB"], ["mongoose", "MongoDB"], ["@prisma/client", "a database"]];
  const nodeServices: NodeService[] = [];
  for (const p of packages) {
    const d = { ...p.pkg.dependencies, ...p.pkg.devDependencies };
    const framework = ["express", "fastify", "koa", "hono", "@hapi/hapi"].find((f) => f in d);
    if (!framework || pages.includes(p) || "vite" in d) continue;
    const scriptStart = p.pkg.scripts?.start && !/\b(vite|react-scripts|next)\b/.test(p.pkg.scripts.start) ? ["npm", "start"] : null;
    const entry = ["server.js", "server.mjs", "app.js", "index.js", "src/server.js", "src/index.js", "src/app.js", "main.js"].find((f) => existsSync(join(p.folder, f)));
    const start = scriptStart ?? (entry ? ["node", entry] : null);
    if (!start) continue;
    nodeServices.push({ folder: p.folder, name: posix(relative(root, p.folder)) || ".", start, database: NODE_DB.find(([x]) => x in d)?.[1] ?? null });
  }
  for (const s of services) parts.push({ folder: posix(relative(root, s.folder)) || ".", kind: "service", name: basename(s.folder), what: [`${s.kind} service`, s.database ?? ""].filter(Boolean).join(", "), missing: s.requirements ? [] : ["requirements.txt"] });
  for (const n of nodeServices) if (!parts.some((x) => x.folder === n.name && x.kind === "service")) parts.push({ folder: n.name, kind: "service", name: basename(n.folder), what: ["Node service", n.database ?? ""].filter(Boolean).join(", "), missing: existsSync(join(n.folder, "node_modules")) || existsSync(join(root, "node_modules")) ? [] : ["node_modules (run npm install)"] });
  for (const s of sites) parts.push({ folder: s.name, kind: "page", name: basename(s.folder), what: "plain HTML pages", missing: [] });
  return { parts, packages, pages, services, nodeServices, sites };
}
