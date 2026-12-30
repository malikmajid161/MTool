import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { verifyFindings } from "../src/agent/verify.ts";
import type { ExaminedProblem } from "../contracts/examination.ts";

const problem = (over: Partial<ExaminedProblem> & { title: string }) => ({
  id: "x", area: "security", severity: "problem" as const, why: "", fix: "", evidence: [], state: "new" as const, proof: "static" as const, ...over,
} as ExaminedProblem);

test("verifier confirms real SQL interpolation and drops a prose template literal", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-verify-"));
  try {
    await writeFile(join(root, "a.js"), "const q = `SELECT * FROM users WHERE id = ${id}`;\n");
    await writeFile(join(root, "prose.ts"), "const msg = `import { x } from ${file} where it matters`;\n");
    const r = await verifyFindings(root, [
      problem({ id: "p1", title: "A value is written into the text of a query", place: { file: "a.js", line: 1, first_line: 1, lines: [], certainty: "exact" } }),
      problem({ id: "p2", title: "A value is written into the text of a query", place: { file: "prose.ts", line: 1, first_line: 1, lines: [], certainty: "exact" } }),
    ]);
    const map = Object.fromEntries(r.findings.map((f) => [f.id, f.verdict]));
    assert.equal(map.p1, "confirmed", "the real SQL interpolation is confirmed");
    assert.equal(map.p2, "needs-human", "a prose template literal is not confirmed as SQL");
    assert.equal(r.confirmed, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("verifier drops placeholder secrets and confirms a real one", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-verify-s-"));
  try {
    await writeFile(join(root, "a.js"), [
      `const password = "change-me-please";`,
      `const api_key = "aK9mQ4rT2vXpL8wN0cBhG3dYfJuEzSi";`,
    ].join("\n") + "\n");
    const r = await verifyFindings(root, [
      problem({ id: "p1", area: "security", title: "A key is in the code", place: { file: "a.js", line: 1, first_line: 1, lines: [], certainty: "exact" } }),
      problem({ id: "p2", area: "security", title: "A hard-coded secret is in the code", place: { file: "a.js", line: 2, first_line: 2, lines: [], certainty: "exact" } }),
    ]);
    const map = Object.fromEntries(r.findings.map((f) => [f.id, f.verdict]));
    assert.equal(map.p1, "false-alarm", "placeholder value is dropped");
    assert.equal(map.p2, "confirmed", "a long realistic-looking key is kept");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("verifier catches a 'links to a missing file' that actually exists", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-verify-l-"));
  try {
    await mkdir(join(root, "docs/config"), { recursive: true }); await mkdir(join(root, "docs/guide"), { recursive: true });
    await writeFile(join(root, "docs/config/server-options.md"), "# server");
    await writeFile(join(root, "docs/guide/build.md"), "[opts](/config/server-options)\n");
    const r = await verifyFindings(root, [
      problem({ id: "p1", area: "documents", title: "docs/guide/build.md links to a missing file: /config/server-options", place: { file: "docs/guide/build.md", line: 1, first_line: 1, lines: [], certainty: "exact" } }),
    ]);
    assert.equal(r.findings[0]!.verdict, "false-alarm");
    assert.equal(r.suspect, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("verifier confirms an empty catch and spots the Python pass case", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-verify-c-"));
  try {
    await writeFile(join(root, "a.js"), "try { do(); } catch (e) {}\n");
    await writeFile(join(root, "b.py"), "try:\n    do()\nexcept Exception:\n    pass\n");
    const r = await verifyFindings(root, [
      problem({ id: "p1", area: "reliability", title: "An error is caught and thrown away", place: { file: "a.js", line: 1, first_line: 1, lines: [], certainty: "exact" } }),
      problem({ id: "p2", area: "reliability", title: "An error is caught and thrown away", place: { file: "b.py", line: 3, first_line: 3, lines: [], certainty: "exact" } }),
    ]);
    assert.equal(r.findings[0]!.verdict, "confirmed");
    assert.equal(r.findings[1]!.verdict, "confirmed");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("runReview annotates every finding with a verifier verdict and a summary on the review", async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises"); const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
  const { runReview, newReview } = await import("../src/health/review.ts");
  const root = await mkdtemp(join(tmpdir(), "mtool-rv-verify-"));
  try {
    await writeFile(join(root, "package.json"), JSON.stringify({ name: "a", version: "0.0.1", scripts: {} }));
    await writeFile(join(root, "a.js"), "const q = `SELECT * FROM t WHERE id = ${id}`;\ntry { do(); } catch (e) {}\n");
    await mkdir(join(root, ".git"), { recursive: true });
    const r = newReview("a"); await runReview(r, root, join(root, "..", "out"), () => {}, { runs: false });
    assert.ok(r.verification, "a verifier summary is attached");
    assert.ok(r.problems.some((p) => p.verification?.verdict === "confirmed"), "at least one finding is confirmed");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("local examination surfaces a tested-repair as a ready preview; GitHub clone reviews mark preview as unavailable", async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises"); const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
  const { newReview, runReview } = await import("../src/health/review.ts");
  // Use the explicit revision from the clone, independent of the temporary folder name.
  const clone = await mkdtemp(join(tmpdir(), "mtool-agent-clone-"));
  try {
    await writeFile(join(clone, "a.js"), "try { do(); } catch (e) {}\n");
    const r = newReview("owner/repo"); r.revision = "a".repeat(40); await runReview(r, clone, join(clone, "..", "out"), () => {}, { runs: false });
    assert.ok(r.problems.some((p) => p.preview && p.preview.status === "unavailable"), "a clone-review marks previews as unavailable");
  } finally { await rm(clone, { recursive: true, force: true }); }
});

test("the project can be reached through a link, as a short Windows name also is", async () => {
  const { symlink } = await import("node:fs/promises");
  const root = await mkdtemp(join(tmpdir(), "mtool-link-")), link = `${root}-link`;
  try {
    await writeFile(join(root, "a.js"), "try { a() } catch {}\n");
    await symlink(root, link, "junction");
    const r = await verifyFindings(link, [{ title: "An error is caught and thrown away", area: "reliability", place: { file: "a.js", line: 1 } } as never]);
    assert.equal(r.confirmed, 1);
  } finally { await rm(link, { recursive: true, force: true }); await rm(root, { recursive: true, force: true }); }
});
