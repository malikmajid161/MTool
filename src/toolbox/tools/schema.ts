import { readFile } from "node:fs/promises";
import type { ErrorObject } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { insideProject } from "../files.ts";
import { problem, ToolError, type Outcome } from "../types.ts";

const FIX: Record<string, (e: ErrorObject) => string> = {
  required: (e) => `Add the field "${e.params.missingProperty}" to the answer, or remove it from "required".`,
  type: (e) => `Return a value of the type ${e.params.type}, or correct the type in the schema.`,
  additionalProperties: (e) => `Remove the field "${e.params.additionalProperty}", or add it to the schema.`,
  enum: (e) => `Return one of: ${(e.params.allowedValues as unknown[]).join(", ")}.`,
};

/** Text of a JSON Schema, or the path of a schema file in the project. */
export async function readSchemaInput(project: string, text: string): Promise<object> {
  const own = text.trim().startsWith("{") ? text : await readFile(await insideProject(project, text.trim(), "Schema"), "utf8");
  try { return JSON.parse(own) as object; } catch { throw new ToolError("The schema is not valid JSON"); }
}

/** What each field of an answer has to be, checked with Ajv. */
export function checkSchema(schema: object, data: unknown, what = "The answer"): Pick<Outcome, "problems"> & { ok: boolean } {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  (addFormats as unknown as (a: Ajv2020) => void)(ajv);
  const { $schema: _, ...rest } = schema as { $schema?: string };
  let validate;
  try { validate = ajv.compile(rest); } catch (e) { throw new ToolError(`The schema cannot be used: ${(e as Error).message}`); }
  const ok = validate(data) as boolean;
  const at = (e: ErrorObject) => e.instancePath.slice(1).replaceAll("/", ".") || "the top level";
  return { ok, problems: (validate.errors ?? []).map((e) => problem({ title: `${what}: ${at(e)} ${e.message}`, why: "Code that reads this answer expects the agreed form and can fail.", fix: FIX[e.keyword]?.(e) ?? "Correct the value, or the schema if the agreement changed.", evidence: [`${e.schemaPath} at ${at(e)}: ${JSON.stringify(e.instancePath.split("/").slice(1).reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], data))?.slice(0, 200) ?? "missing"}`] })) };
}
