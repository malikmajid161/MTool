import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyChange, copyProject, findStatement, lineDiff } from "../src/investigate/code.ts";

let root: string;
const SOURCE = `export async function save(db) {
  const x = 1;
  await db.query(
    \`INSERT INTO orders (a, b)
     VALUES ($1,   $2) RETURNING id\`,
    [1, 2],
  );
}
`;
before(async () => {
  root = await mkdtemp(join(tmpdir(), "mtool-code-"));
  await mkdir(join(root, "app", "node_modules"), { recursive: true });
  await writeFile(join(root, "app", "save.js"), SOURCE);
  await writeFile(join(root, "app", "node_modules", "copy.js"), SOURCE);
  await writeFile(join(root, "app", ".env"), "KEY=secret");
  await writeFile(join(root, "outside.js"), "secret");
  // Windows allows links only to some accounts. The other checks must run everywhere.
  await symlink(join(root, "outside.js"), join(root, "app", "link.js")).catch((e: NodeJS.ErrnoException) => { if (e.code !== "EPERM") throw e; });
});
after(() => rm(root, { recursive: true }));

test("the statement is found with its lines, whatever its spacing", async () => {
  const found = await findStatement(root, ["app"], "INSERT INTO orders (a, b) VALUES ($1, $2) RETURNING id", []);
  assert.equal(found.length, 1);
  assert.deepEqual([found[0]!.file, found[0]!.start_line, found[0]!.end_line, found[0]!.match], ["app/save.js", 4, 5, "statement"]);
});
test("without the statement, names are offered as mentions only", async () => {
  const found = await findStatement(root, ["app"], "SELECT nothing", ["orders"]);
  assert.equal(found[0]?.match, "mention");
});
test("a change must match exactly once and stay inside the source folders", async () => {
  const change = (c: object) => applyChange(root, ["app"], { file: "app/save.js", before: "const x = 1;", after: "const x = 2;", ...c });
  await assert.rejects(change({ before: "const y" }), /not found/);
  await assert.rejects(change({ before: "$" }), /more than once/);
  await assert.rejects(change({ file: "../outside.js" }), /source folders/);
  await assert.rejects(change({ file: "outside.js", before: "secret" }), /source folders/);
  await assert.rejects(change({ file: "app/link.js", before: "secret" }), /source folders|not a source/);
  await assert.rejects(change({ file: "app/.env", before: "secret" }), /not a source/);
  await assert.rejects(change({ after: "const x = 1;" }), /changes nothing/);
  assert.match(await change({}), /const x = 2;/);
  assert.equal(await readFile(join(root, "app", "save.js"), "utf8"), SOURCE, "the project file is untouched");
});
test("Windows line endings are kept", async () => {
  await writeFile(join(root, "app", "win.js"), "a\r\nb\r\nc\r\n");
  assert.equal(await applyChange(root, ["app"], { file: "app/win.js", before: "a\nb", after: "a\nx\ny" }), "a\r\nx\r\ny\r\nc\r\n");
});
test("a copy contains the source and not the secrets", async () => {
  const copy = await copyProject(root, ["app"]);
  try {
    assert.equal(await readFile(join(copy.root, "app", "save.js"), "utf8"), SOURCE);
    await assert.rejects(readFile(join(copy.root, "app", ".env")));
  } finally { await copy.remove(); }
});
test("a diff shows only the changed lines with context", () => {
  assert.equal(lineDiff("a.js", "1\n2\n3\n4\n5\n6\n7\n8\n9\n", "1\n2\n3\n4\nfive\n6\n7\n8\n9\n"), "--- a.js\n+++ a.js\n@@ -2,7 +2,7 @@\n 2\n 3\n 4\n-5\n+five\n 6\n 7\n 8\n");
});
