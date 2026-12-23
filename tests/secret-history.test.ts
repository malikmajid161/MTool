import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { scanHistory } from "../src/agent/secret-history.ts";

test("finds a secret that was committed then removed, and never prints the value", async () => {
  const d = await mkdtemp(join(tmpdir(), "mtool-sec-"));
  const git = (...a: string[]) => spawnSync("git", ["-C", d, ...a], { encoding: "utf8" });
  const commit = (m: string) => git("-c", "user.email=a@b", "-c", "user.name=Dev", "commit", "-qm", m);
  git("init", "-q");
  await writeFile(join(d, "readme.md"), "start\n"); git("add", "-A"); commit("init");
  const AWS = "AKIA" + "1234567890ABCDEF"; // a fake AWS key id shape
  await writeFile(join(d, "config.py"), `AWS_KEY = "${AWS}"\n`); git("add", "-A"); commit("add config");
  await writeFile(join(d, "config.py"), "AWS_KEY = os.environ['AWS_KEY']\n"); git("add", "-A"); commit("remove secret");
  const { secrets, note } = scanHistory(d);
  assert.ok(secrets.length >= 1, `found a secret: ${note}`);
  const aws = secrets.find((s) => /AWS access key/.test(s.kind));
  assert.ok(aws, `AWS key id detected: ${secrets.map((s) => s.kind).join(",")}`);
  assert.equal(aws!.file, "config.py");
  assert.match(aws!.commit, /^[0-9a-f]{7,12}$/);
  // the real value must never appear anywhere in the output
  assert.ok(!JSON.stringify(secrets).includes(AWS), "the secret value is masked, never returned");
  assert.match(aws!.masked, /AKI… \(\d+ chars\)/);
  await rm(d, { recursive: true, force: true });
});

test("ignores obvious placeholders and non-repos", async () => {
  const d = await mkdtemp(join(tmpdir(), "mtool-sec2-"));
  assert.deepEqual(scanHistory(d).secrets, [], "non-repo yields nothing");
  const git = (...a: string[]) => spawnSync("git", ["-C", d, ...a], { encoding: "utf8" });
  git("init", "-q");
  await writeFile(join(d, ".env.example"), 'API_KEY="your-api-key-here"\nPASSWORD="changeme"\n'); git("add", "-A"); git("-c", "user.email=a@b", "-c", "user.name=Dev", "commit", "-qm", "example env");
  assert.deepEqual(scanHistory(d).secrets, [], "placeholders are not reported as secrets");
  await rm(d, { recursive: true, force: true });
});
