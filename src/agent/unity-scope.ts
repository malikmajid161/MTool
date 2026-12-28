import {existsSync} from "node:fs";
import {join} from "node:path";

export function unityRoot(root: string) {
  return existsSync(join(root, "ProjectSettings", "ProjectVersion.txt")) && existsSync(join(root,"Assets"));
}
export const generatedUnity = new Set(["Library","Logs","Temp","obj","UserSettings"]);
