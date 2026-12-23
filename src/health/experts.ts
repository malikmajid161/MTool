import type { ExpertView, HealthArea, HealthProblem } from "../../contracts/health.ts";
import type { SourceFile } from "./source.ts";

interface Role {
  role: string;
  /** Findings that belong to this role's work. */
  owns: HealthArea[];
  /** Narrows an area to the part that this role answers for. */
  only?: RegExp;
  /** What no tool can see. */
  asks: string[];
  /** The project must contain something of this kind. */
  needs?: RegExp;
}
const ALL: HealthArea[] = ["security", "tests", "interface", "types", "database", "packages", "reliability", "delivery", "structure", "documents", "lint", "opinion"];
const DATA = /\b(pandas|numpy|scikit-learn|sklearn|torch|tensorflow|airflow|dbt|spark|duckdb|xgboost)\b/i;
const MODEL = /chat\/completions|openai|anthropic|groq|langchain|transformers|torch|tensorflow|sklearn/i;

/** The 32 roles that the owner of Mtool asked for. */
export const ROLES: Record<string, Role[]> = {
  "Product and design": [
    { role: "Product Manager", owns: ["documents"], only: /README/, asks: ["Which real person has this problem, and what do they use today?", "Which one number shows that the product helps?"] },
    { role: "Product Designer", owns: ["interface"], asks: ["Can a new user name the next step on every screen within five seconds?"] },
    { role: "UX Researcher", owns: ["interface"], only: /flow|finish|accessib|visible|label/i, asks: ["How many people outside the team have used it while you only watched? What stopped them?"] },
    { role: "Technical Writer", owns: ["documents"], asks: ["Has somebody new followed the README from an empty computer to the first result?"] },
  ],
  "Building": [
    { role: "Frontend Engineer", owns: ["interface", "types", "lint"], only: /\.(tsx|jsx|css|html|vue|svelte)|page|element|screen|script/i, asks: [] },
    { role: "Backend Engineer", owns: ["reliability", "database", "types"], asks: ["What happens when the same request arrives twice?"] },
    { role: "Full-Stack Engineer", owns: ["types", "tests", "interface"], asks: [] },
    { role: "Mobile Engineer", owns: ["interface"], only: /phone|mobile|wider/i, asks: ["Was it used on a real phone with a slow connection?"] },
    { role: "Platform Engineer", owns: ["delivery", "packages"], asks: ["Can a new developer start it with one command?"] },
  ],
  "Technical leadership": [
    { role: "Tech Lead", owns: ["structure", "tests", "types"], asks: ["Which part would nobody else on the team dare to change?"] },
    { role: "Staff Engineer", owns: ["structure", "reliability"], asks: ["Which decision is most expensive to take back, and is it written down?"] },
    { role: "Principal Engineer", owns: ["structure", "database", "security"], asks: ["What breaks first at ten times the load?"] },
    { role: "Engineering Manager", owns: ["structure", "delivery"], asks: ["Who takes over when the main author is away for a month?"] },
    { role: "Technical Program Manager", owns: ["delivery", "documents"], asks: ["Which open task blocks the most others?"] },
  ],
  "Quality": [
    { role: "QA Engineer", owns: ["tests", "interface"], asks: ["Which case did a user report that no test had covered?"] },
    { role: "Test Automation Engineer (SDET)", owns: ["tests", "structure"], only: /test/i, asks: ["Does the same test run always give the same result?"] },
  ],
  "Operations and security": [
    { role: "DevOps Engineer", owns: ["delivery"], asks: ["How long does it take from a merged change to a running one?"] },
    { role: "Release Engineer", owns: ["delivery", "packages"], asks: ["Can you return to the last version within ten minutes?"] },
    { role: "Site Reliability Engineer (SRE)", owns: ["reliability"], asks: ["Who learns first that it is down: you or a user?"] },
    { role: "Application Security Engineer", owns: ["security", "packages", "database"], only: /secret|key|injection|query|weakness|Git|fixed/i, asks: ["Who may see whose data, and which test proves it?"] },
    { role: "Database Administrator (DBA)", owns: ["database"], asks: ["When was a backup last restored as a test?"] },
  ],
  "Data and science": [
    { role: "Data Engineer", owns: ["database"], needs: DATA, asks: [] },
    { role: "Data Analyst", owns: ["database"], needs: DATA, asks: [] },
    { role: "Data Scientist", owns: ["tests"], needs: DATA, asks: [] },
    { role: "Machine Learning Engineer", owns: ["reliability"], needs: MODEL, asks: ["What does the app do when the model is slow, wrong or switched off?"] },
    { role: "Applied Scientist", owns: ["tests"], only: /benchmark|evaluat/i, needs: MODEL, asks: ["On which fixed set of examples was the model measured, and against which simple method?"] },
    { role: "Research Scientist", owns: ["tests"], only: /benchmark|evaluat/i, needs: MODEL, asks: ["Which claim about the model could be proven wrong, and how?"] },
  ],
  "Customers": [
    { role: "Technical Support Engineer", owns: ["reliability", "documents"], only: /error|trace|README|command/i, asks: ["Can a user send you one file that explains a failure?"] },
    { role: "Solutions Engineer", owns: ["documents", "delivery"], asks: ["Has it worked in a project that you did not write?"] },
  ],
  "Direction": [
    { role: "Director of Engineering", owns: ALL, asks: ["Which two problems will you not solve this quarter?"] },
    { role: "VP of Engineering", owns: ALL, asks: ["Does the team spend its time on the problem that customers pay for?"] },
    { role: "Chief Technology Officer (CTO)", owns: ALL, asks: ["Why would a customer choose this over what they already have?"] },
  ],
};

const RANK = { problem: 0, warning: 1, note: 2 };

/** Every role speaks only about findings that exist. Without one it says so. */
export function expertViews(problems: HealthProblem[], files: SourceFile[], checked: Set<HealthArea>): ExpertView[] {
  const everything = files.filter((f) => !/^(samples|contracts\/examples)\//.test(f.file) && !f.file.startsWith("src/health/")).map((f) => f.text).join("\n");
  return Object.entries(ROLES).flatMap(([group, roles]) => roles.map((r): ExpertView => {
    if (r.needs && !r.needs.test(everything)) return { role: r.role, group, status: "not_applicable", verdict: "The project has no work of this kind.", problem_ids: [], questions: [] };
    const mine = problems.filter((p) => r.owns.includes(p.area) && (!r.only || r.only.test(`${p.title} ${p.place?.file ?? ""} ${p.why}`)));
    const serious = mine.filter((p) => p.severity !== "note").sort((a, b) => RANK[a.severity] - RANK[b.severity]);
    const seen = r.owns.some((a) => checked.has(a));
    const place = serious[0]?.place;
    return {
      role: r.role, group, status: serious.length ? "concerns" : seen ? "no_concern" : "not_applicable", questions: r.asks, problem_ids: mine.map((p) => p.id),
      verdict: serious.length ? `${serious[0]!.title}${place ? ` (${place.file}:${place.line})` : ""}${serious.length > 1 ? `, and ${serious.length - 1} more` : ""}.` : seen ? "The checks of this role found nothing serious. The questions remain open." : "Nothing of this role's work could be checked.",
    };
  }));
}
