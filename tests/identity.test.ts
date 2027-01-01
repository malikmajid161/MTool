import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { missingPictures } from "../src/health/assets.ts";
import { database, delivery, documents, reliability, structure } from "../src/health/signals.ts";
import { readSource } from "../src/health/source.ts";
import { newSiteCheck, runSiteCheck } from "../src/site/check.ts";
import { pictureKind } from "../src/site/identity.ts";
import { parseSiteRequest } from "../src/site/request.ts";

const PNG = (w: number, h: number) => { const b = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"); void w; void h; return b; };
const SVG = (w: number, h: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}"/></svg>`;

async function check(head: string, header: string, files: Record<string, [string, string | Buffer]> = {}) {
  const server = http.createServer((req, res) => {
    const f = files[req.url!];
    if (f) return res.writeHead(200, { "Content-Type": f[0] }).end(f[1]);
    res.writeHead(req.url === "/" ? 200 : 404, { "Content-Type": "text/html" }).end(req.url === "/" ? `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta name="description" content="x">${head}</head><body><header>${header}</header><main><h1>Shop</h1></main></body></html>` : "no");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const out = await mkdtemp(join(tmpdir(), "mtool-id-")), request = parseSiteRequest({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, allowed: true, max_pages: 1, flows: [] });
  try { const c = await runSiteCheck(newSiteCheck(request), request, out); assert.equal(c.status, "finished", c.error ?? ""); return { titles: c.findings.filter((f) => f.category === "content").map((f) => f.title), limits: c.limits, all: c }; }
  finally { server.closeAllConnections(); server.close(); await rm(out, { recursive: true, force: true }); }
}

test("a healthy logo and icon raise nothing", async () => {
  const r = await check('<title>Tea shop</title><link rel="icon" href="/i.svg">', '<a href="/"><img class="logo" alt="Tea shop" src="/logo.svg" width="120" height="40"></a>', { "/i.svg": ["image/svg+xml", SVG(32, 32)], "/logo.svg": ["image/svg+xml", SVG(120, 40)] });
  assert.deepEqual(r.titles, []);
  assert.ok(!r.limits.some((l) => /logo/i.test(l)));
});

test("a stretched logo, an icon that is really a page, and a starter title are found", async () => {
  const r = await check('<title>Vite + React</title><link rel="icon" href="/favicon.png">', '<img class="site-logo" alt="Tea shop" src="/logo.svg" style="width:300px;height:40px;object-fit:fill">', { "/favicon.png": ["text/html", "<html>app</html>"], "/logo.svg": ["image/svg+xml", SVG(120, 40)] });
  assert.ok(r.titles.includes("The logo is stretched"), r.titles.join());
  assert.ok(r.titles.includes("The browser tab icon does not load"));
  assert.ok(r.titles.some((t) => /starter title: Vite \+ React/.test(t)));
});

test("a broken logo and a missing icon are found; an unknown logo is said to be unchecked", async () => {
  const broken = await check("<title>Tea</title>", '<img id="logo" alt="Tea" src="/gone.png" width="100" height="30">');
  assert.ok(broken.titles.includes("The logo does not load"), broken.titles.join()); assert.ok(broken.titles.includes("The site has no browser tab icon"));
  const none = await check("<title>Tea</title>", "<p>Tea</p>", { "/favicon.ico": ["image/png", PNG(1, 1)] });
  assert.deepEqual(none.titles, []); assert.ok(none.limits.some((l) => /No logo was recognised/.test(l)));
});

test("a small logo that is enlarged is found", async () => {
  const r = await check("<title>Tea</title>", '<img class="logo" alt="Tea" src="/logo.png" width="60" height="60">', { "/logo.png": ["image/png", PNG(1, 1)], "/favicon.ico": ["image/png", PNG(1, 1)] });
  assert.deepEqual(r.titles, ["The logo is smaller than the space it fills"]);
  assert.equal(pictureKind(Buffer.from("<!doctype html><html><svg></svg></html>")), null);
});

test("pictures that code and README name are looked up in the project", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-pic-"));
  try {
    await mkdir(join(root, "public")); await mkdir(join(root, "src"));
    await writeFile(join(root, "public/Logo.svg"), "<svg/>"); await writeFile(join(root, "public/ok.png"), "x");
    await writeFile(join(root, "README.md"), '<img src="docs/banner.png">\n<img src="https://x.test/a.png">\n');
    await writeFile(join(root, "src/App.tsx"), 'export const A = ({ u }) => <><img src="/logo.svg" /><img src="/ok.png?v=2" /><img src={u} /><img src="/icons/brand.svg" /></>;\n');
    const found = await missingPictures(root, await readSource(root));
    assert.deepEqual(found.map((f) => f.title).sort(), ["A logo or icon is missing: /icons/brand.svg", "A picture is missing: docs/banner.png", "A picture is written with different capital letters: /logo.svg"]);
    assert.equal(found.find((f) => /brand/.test(f.title))!.place!.file, "src/App.tsx");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("wrong alarms seen in real public projects stay away", async () => {
  const { security } = await import("../src/health/tools.ts");
  const f = (file: string, text: string) => ({ file, text, lines: text.split("\n") });
  const files = [f("a.php", `$q = "UPDATE users SET password = '$pass_new' WHERE id = 1";\n$token = "userid:2";`)];
  assert.deepEqual((await (async () => { const { mkdtemp, rm } = await import("node:fs/promises"); const { tmpdir } = await import("node:os"); const { join } = await import("node:path"); const r = await mkdtemp(join(tmpdir(), "mtool-sec-")); try { return await security(r, files); } finally { await rm(r, { recursive: true, force: true }); } })()).problems.filter((p) => /secret/i.test(p.title)), [], "a PHP variable is not a secret (DVWA)");
  assert.deepEqual(reliability([f("A.cs", "try { x(); } catch (TaskCanceledException)\n{\n}")]).problems, [], "a cancelled task is expected (eShop)");
  assert.equal(structure([f("static/jquery.js", "/*!\n * jQuery JavaScript Library v3.2.1\n */\n" + "x\n".repeat(9000))]).result.status, "not_checked", "a library is not the project's code (dvpwa)");
  assert.equal(reliability([f("a.rs", "fn main() {}")]).result.status, "not_checked", "no rule reads Rust errors, so no clean result (hexyl)");
  assert.equal(database([f("a.rs", 'let x = "insert"; let y = "select a file";')]).result.status, "not_checked");
  assert.equal(database([f("a.ts", "const s = `import { x } from ${file} where a = ${b}`;")]).result.status, "not_checked", "an import is not a query (vite)");
  assert.equal(structure([f("src/main/java/org/samples/shop/Owner.java", "class Owner {}")]).result.status, "good", "a Java package named samples is program code (petclinic)");
  const root = await mkdtemp(join(tmpdir(), "mtool-names-"));
  try {
    for (const n of ["README.md", "LICENSE-MIT", "History.md"]) await writeFile(join(root, n), "x");
    await writeFile(join(root, "layout.html"), '<img src="../static/images/logo.svg" th:src="@{/images/logo.svg}">');
    assert.deepEqual([...(await documents(root, [])).problems, ...(await delivery(root, [], [f("a.py", "x = 1")])).problems, ...(await delivery(root, [], [])).problems].map((p) => p.title), ["No tests run when code is pushed"]);
    assert.deepEqual(await missingPictures(root, await readSource(root)), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("other languages: real mistakes are found, and code that was not read is never called clean", () => {
  const f = (file: string, text: string) => ({ file, text, lines: text.split("\n") });
  const sql = (file: string, text: string) => database([f(file, text)]).problems.length;
  assert.equal(sql("a.go", 'q := fmt.Sprintf("SELECT * FROM users WHERE name = \'%s\'", name)'), 1);
  assert.equal(sql("a.go", 'db.Query("SELECT * FROM users WHERE name = ?", name)'), 0);
  assert.equal(sql("a.go", 'q := fmt.Sprintf("SELECT * FROM %s WHERE id = ?", table)'), 0);
  assert.equal(sql("a.php", '$q = "SELECT * FROM users WHERE id = \'$id\'";'), 1);
  assert.equal(sql("a.php", '$q = $db->prepare("SELECT * FROM users WHERE id = :id");'), 0);
  assert.equal(sql("A.java", 'st.executeQuery("SELECT * FROM users WHERE id = " + id);'), 1);
  assert.equal(sql("A.cs", 'var q = $"SELECT * FROM Users WHERE Id = {id}";'), 1);
  const caught = (file: string, text: string) => reliability([f(file, text)]).problems.length;
  assert.equal(caught("A.java", "try { x(); } catch (IOException e) { }"), 1);
  assert.equal(caught("A.java", "try { x(); } catch (IOException ignored) { }"), 0);
  assert.equal(caught("a.py", "try:\n    x()\nexcept Exception:\n    pass\n"), 1);
  assert.equal(caught("a.py", "try:\n    x()\nexcept ImportError:\n    pass\n"), 0);
  for (const report of [structure, reliability]) assert.equal(report([f("data.json", "{}")]).result.status, "not_checked");
});

test("documents anywhere, skills and unfinished merges are read", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-pages-"));
  try {
    await mkdir(join(root, "skills/a/references"), { recursive: true }); await mkdir(join(root, "tests/fixtures"), { recursive: true });
    await writeFile(join(root, "LICENSE"), "MIT"); await writeFile(join(root, "README.md"), "# A\n[ok](skills/a/SKILL.md) [mail](mailto:a@b.c) [bad percent](100%.md)\n```\n[example](nowhere.md)\n```\n`[code](gone.md)`\n");
    await writeFile(join(root, "100%.md"), "x"); await writeFile(join(root, "tests/fixtures/broken.md"), "[x](gone.md)");
    await writeFile(join(root, "skills/a/SKILL.md"), "---\nname: a\n---\n[real](references/one.md) [site](/config/server) [short](references/one) [web](/references/one.html)\n[gone](references/two.md)\n"); await writeFile(join(root, "skills/a/references/one.md"), "x");
    assert.deepEqual((await documents(root, [])).problems.map((p) => [p.severity, p.title, p.place?.line]), [
      ["problem", "skills/a/SKILL.md has no description", 1],
      ["warning", "skills/a/SKILL.md links to a missing file: references/two.md", 5],
    ]);
    const merge = structure([{ file: "a.css", text: "", lines: ["a{}", "<<<<<<< HEAD", "b{}", "=======", "c{}", ">>>>>>> other"] }]);
    assert.deepEqual(merge.problems.map((p) => [p.title, p.place?.line]), [["a.css contains an unfinished merge", 2]]);
  } finally { await rm(root, { recursive: true, force: true }); }
});
