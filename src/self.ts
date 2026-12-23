import { existsSync } from "node:fs";
import { join } from "node:path";
import type { SiteStep } from "../contracts/site.ts";
import { HOME } from "./project.ts";
import { startServer } from "./server.ts";

/** Mtool uses its own interface like a person. Each expected text is new after the click before it. */
export const selfFlows = (url: string): { name: string; steps: SiteStep[] }[] => [
  { name: "Find a bug", steps: [
    { action: "goto", target: "/?trace" }, { action: "fill", target: "Build", value: "Bug in the saved total" }, { action: "click", target: "Run check" }, { action: "expect_text", target: "Rule broken, first seen at Database" }] },
  { name: "See that a fixed build passes", steps: [
    { action: "goto", target: "/?trace" }, { action: "fill", target: "Build", value: "Fixed build" }, { action: "click", target: "Run check" }, { action: "expect_text", target: "Every rule held" }] },
  { name: "Test a website", steps: [
    { action: "goto", target: "/?site" }, { action: "fill", target: "Website address", value: url }, { action: "click", target: "I own this site" }, { action: "click", target: "Start check" }, { action: "expect_text", target: "pages checked" }] },
];

/** Serves Mtool's own interface with an empty history. */
export function serveSelf(output: string) {
  if (!existsSync(join(HOME, "ui", "dist", "index.html"))) throw new Error('The interface is not built. Run "npm start" once first');
  return startServer(0, { output });
}
