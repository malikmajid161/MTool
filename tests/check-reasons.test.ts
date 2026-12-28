import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lint, types } from "../src/health/tools.ts";

test("report separates missing config and binaries from a different lint script",async()=>{
 const folder=await mkdtemp(join(tmpdir(),"mtool-check-reasons-"));
 try {
  const parts=[{folder,name:"client",pkg:{scripts:{lint:"oxlint"}}}];
  assert.match((await lint(folder,parts,[])).result.message,/client.*oxlint/i);
  assert.match((await types(folder,parts,[])).result.message,/client.*missing tsconfig.json.*compiler/i);
  await writeFile(join(folder,"tsconfig.json"),"{}");
  assert.doesNotMatch((await types(folder,parts,[])).result.message,/missing tsconfig/i);
 }finally{await rm(folder,{recursive:true,force:true});}
});
