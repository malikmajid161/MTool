import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { ToolError } from "./types.ts";

export async function insideProject(project: string, path: string | undefined, name = "File"): Promise<string> {
  if (!path?.trim()) throw new ToolError(`${name} is missing`);
  const root = await realpath(project), wanted = resolve(root, path);
  const real = await realpath(wanted).catch(() => { throw new ToolError(`${name} "${path}" does not exist in the project`); });
  const rel = relative(root, real);
  if (rel.startsWith("..") || isAbsolute(rel)) throw new ToolError(`${name} must be inside the project folder`);
  return real;
}
export const isFile = async (path: string) => (await stat(path).catch(() => null))?.isFile() ?? false;
