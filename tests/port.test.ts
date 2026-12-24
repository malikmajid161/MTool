import { test } from "node:test";
import assert from "node:assert/strict";
import { readPort } from "../src/project.ts";

const withPort = (v: string | undefined, fn: () => void) => {
  const had = Object.prototype.hasOwnProperty.call(process.env, "MTOOL_PORT");
  const old = process.env.MTOOL_PORT;
  if (v === undefined) delete process.env.MTOOL_PORT; else process.env.MTOOL_PORT = v;
  try { fn(); } finally { if (had) process.env.MTOOL_PORT = old; else delete process.env.MTOOL_PORT; }
};

test("readPort: valid, fallback, and clear errors — never a silent random bind", () => {
  withPort(undefined, () => assert.equal(readPort(4317), 4317, "unset -> fallback"));
  withPort("", () => assert.equal(readPort(4317), 4317, "empty -> fallback"));
  withPort("  ", () => assert.equal(readPort(4317), 4317, "whitespace -> fallback"));
  withPort("8080", () => assert.equal(readPort(4317), 8080, "valid -> parsed"));
  for (const bad of ["foo", "0", "-1", "99999", "80.5", "3000abc", "NaN"]) {
    withPort(bad, () => assert.throws(() => readPort(4317), /MTOOL_PORT must be/, `"${bad}" must throw a clear error`));
  }
});
