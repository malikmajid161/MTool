// The connected folders screen, used like a person would, with the real server and a real browser.
// Needs a built interface (cd ui && npm run build). Run: node --test tests/connected-folders.browser.ts
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openBrowser } from "../src/capture.ts";
import { startServer } from "../src/server.ts";

const shots = process.env.MTOOL_SHOTS;

test("connect two folders, copy many files into one, open the new finding", { timeout: 300_000 }, async () => {
  const base = await mkdtemp(join(tmpdir(), "mtool-cf-")), out = await mkdtemp(join(tmpdir(), "mtool-cfo-"));
  for (const n of ["shop", "blog"]) { await mkdir(join(base, n, "src"), { recursive: true }); await writeFile(join(base, n, "package.json"), `{"name":"${n}","version":"1.0.0","type":"module"}`); await writeFile(join(base, n, "src/a.js"), "export const a = 1;\n"); }
  const options = { output: out, memory: join(out, "m.json"), notify: async () => ({ shown: true, message: "" }) };
  let server = await startServer(0, options); const browser = await openBrowser(), page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors: string[] = [], shot = async (name: string) => { if (shots) { await mkdir(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }); } };
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const card = (n: string) => page.getByRole("article", { name: n, exact: true });
  const idle = (n: string) => card(n).getByText("Watching for changes").waitFor({ timeout: 90_000 });
  try {
    await page.goto(`${server.url}/?projects`);
    for (const n of ["shop", "blog"]) { await page.getByLabel("Folder, GitHub link or website").fill(join(base, n)); await page.getByRole("button", { name: "Check folder", exact: true }).click(); await card(n).waitFor(); }
    await idle("shop"); await idle("blog");
    await writeFile(join(base, "blog/src/a.js"), "export const a = 22;\n");
    await card("blog").getByText("1 small change since this check").waitFor({ timeout: 20_000 });
    for (let i = 0; i < 12; i++) await writeFile(join(base, "shop/src", `n${i}.js`), `export const v = ${i};\n`);
    await writeFile(join(base, "shop/src/db.js"), "export const q = (n) => `SELECT * FROM users WHERE name = '${n}'`;\n");
    await card("shop").getByText(/13 files added/).waitFor({ timeout: 90_000 }); await idle("shop");

    const check = card("shop").locator(".connected-check", { hasText: "Database schema and queries" });
    await check.locator("summary").first().click();
    await check.getByText("Files in this check (15)").click();
    await check.getByText("src/n3.js", { exact: true }).waitFor();
    await check.getByText("Files in this check (15)").click();
    // A website goes into the same box and gets the same card.
    const site = createServer((_q, r) => { r.writeHead(_q.url === "/" ? 200 : 404, { "Content-Type": "text/html" }).end('<!doctype html><html lang="en"><head><title>Tea shop</title><meta name="viewport" content="width=device-width"></head><body><header><img class="logo" alt="Tea" src="/gone.png" width="90" height="30"></header><main><h1>Tea</h1></main></body></html>'); });
    await new Promise<void>((r) => site.listen(0, "127.0.0.1", r)); const address = `127.0.0.1:${(site.address() as AddressInfo).port}`;
    await page.getByLabel("Folder, GitHub link or website").fill(address); await page.getByLabel(/have permission to test it/).check(); await page.getByRole("button", { name: "Check website" }).click();
    await card(address).getByRole("list", { name: "Steps, newest first" }).waitFor(); await shot("live-website");
    await card(address).getByText("Pages opened").waitFor({ timeout: 60_000 });
    const looks = card(address).locator(".connected-check", { hasText: "Logo, icons and titles" }); await looks.locator("summary").first().click();
    await looks.getByText("The logo does not load").waitFor(); await looks.getByText("Suggested change").first().waitFor(); site.close(); site.closeAllConnections();
    await page.mouse.move(0, 0); await page.waitForTimeout(500); await shot("light-1280");
    await page.emulateMedia({ colorScheme: "dark" }); await shot("dark-1280"); await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 360, height: 800 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing is cut off at 360 px");
    await shot("light-360"); await page.setViewportSize({ width: 1280, height: 900 });

    await check.getByRole("button", { name: "A value is written into the text of a query" }).click();
    await page.waitForFunction(() => location.hash.startsWith("#finding-") && !!document.getElementById(location.hash.slice(1)));
    await page.goBack(); await card("blog").waitFor(); // one step back, not two
    await card("blog").getByRole("button", { name: "Disconnect" }).click(); await card("blog").waitFor({ state: "detached" });
    assert.deepEqual(errors, []);

    // Close Mtool and start it again: the folder is still there with its result, and nothing is checked again.
    await page.goto("about:blank"); await server.close(); server = await startServer(0, options);
    await page.goto(`${server.url}/?projects`); await idle("shop");
    await card("shop").getByText(/13 files added/).waitFor(); await card("shop").getByText("Database schema and queries").waitFor();
    assert.equal(await card("blog").count(), 0, "a disconnected folder stays away");
    await page.getByLabel("Desktop notifications").uncheck(); await page.getByText("Notifications are off.").waitFor(); await shot("after-restart");
  } catch (e) { await shot("failure"); throw e; }
  finally { await browser.close(); await server.close(); for (const f of [base, out]) await rm(f, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 }); }
});
