import { readFile, writeFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { execute } from "../../health/tools.ts";
import { insideProject } from "../files.ts";
import { address, field, objects, plural, problem, table, ToolError, type Tool } from "../types.ts";
import { service } from "./http.ts";

interface PromptfooResult { results: { results: { success: boolean; score: number; latencyMs?: number; vars: Record<string, unknown>; response?: { output?: unknown }; error?: string | null; gradingResult?: { reason?: string } | null; provider?: { id?: string }; prompt?: { raw?: string } }[] } }
const promptfoo: Tool = {
  id: "promptfoo", number: 26, name: "Test the answers of an AI (Promptfoo)", group: "ai", kind: "inside", docs: "https://www.promptfoo.dev/docs/intro/", what: "Asks a model your questions and checks that each answer contains what it must",
  needs: { type: "npm", packages: { promptfoo: "0.128.0" } },
  fields: [
    field("config", "Existing file", { help: "Such as promptfooconfig.yaml. The fields below are ignored then" }),
    field("prompt", "Instruction", { type: "textarea", default: "Answer in one sentence: {{question}}" }),
    field("tests", "Questions and expected words", { type: "textarea", default: "What is the capital of Pakistan? => Islamabad", help: "One per line: question => text that the answer must contain" }),
    field("provider", "Model", { default: "ollama:chat:llama3.2", help: "Such as groq:openai/gpt-oss-120b, openai:gpt-5-mini or ollama:chat:llama3.2" }), field("key", "Key of the model", { type: "secret", help: "Not needed for Ollama. Leave empty to use Mtool's own key with groq" }),
  ],
  async run(c) {
    const out = join(c.folder, "promptfoo.json"), provider = c.inputs.provider || "ollama:chat:llama3.2";
    let config: string;
    if (c.inputs.config?.trim()) config = await insideProject(c.project, c.inputs.config, "File");
    else {
      const tests = (c.inputs.tests ?? "").split(/\r?\n/).filter((l) => l.trim()).map((l) => { const [question, expected] = l.split("=>").map((x) => x.trim()); if (!question || !expected) throw new ToolError(`Write "question => expected text" instead of "${l}"`); return { vars: { question }, assert: [{ type: "icontains", value: expected }] }; });
      if (!tests.length) throw new ToolError("Write at least one question");
      if (/^(exec|file|python|golang|ruby):|\.(js|py|ts|sh)$/i.test(provider)) throw new ToolError("Choose a model. A program can only be used through an own file");
      config = join(c.folder, "promptfooconfig.json");
      await writeFile(config, JSON.stringify({ description: "Mtool", prompts: [c.inputs.prompt], providers: [provider], tests }, null, 2));
    }
    const name = /^groq/.test(provider) ? "GROQ_API_KEY" : /^anthropic/.test(provider) ? "ANTHROPIC_API_KEY" : /^google/.test(provider) ? "GOOGLE_API_KEY" : /^mistral/.test(provider) ? "MISTRAL_API_KEY" : "OPENAI_API_KEY", key = c.inputs.key || (name === "GROQ_API_KEY" ? process.env.GROQ_API_KEY : "");
    c.say("Asking the model");
    const { output } = await execute(["node", c.npm("promptfoo", "dist/src/entrypoint.js"), "eval", "-c", config, "-o", out, "--no-cache", "--no-table", "--no-progress-bar", "--no-write"], c.inputs.config?.trim() ? join(config, "..") : c.folder, 600, { PROMPTFOO_DISABLE_TELEMETRY: "1", PROMPTFOO_DISABLE_UPDATE: "1", PROMPTFOO_CONFIG_DIR: join(c.folder, "state"), ...(key && { [name]: key }) });
    const hidden = (t: string) => (key ? t.replaceAll(key, "[hidden]") : t);
    const { results: { results } } = JSON.parse(hidden(await readFile(out, "utf8").catch(() => { throw new ToolError(`Promptfoo gave no result. ${hidden(output).trim().slice(-500)}`); }))) as PromptfooResult;
    const failed = results.filter((r) => !r.success), said = (r: (typeof results)[number]) => (typeof r.response?.output === "string" ? r.response.output : JSON.stringify(r.response?.output) ?? ""), errors = results.filter((r) => r.error && !r.response?.output);
    if (errors.length === results.length && results.length) throw new ToolError(`The model did not answer: ${errors[0]!.error!.slice(0, 300)}`);
    return { outcome: failed.length ? "failed" : "passed", summary: `${results.length - failed.length} of ${plural(results.length, "answer")} are as expected`, tables: [table("Answers", ["Question", "Answer", "Result", "Time (ms)"], results.map((r) => [Object.values(r.vars).join(", "), said(r), r.success ? "as expected" : "not as expected", r.latencyMs]))],
      problems: failed.map((r) => problem({ area: "opinion", title: `Unexpected answer to: ${Object.values(r.vars).join(", ").slice(0, 120)}`, why: "Visitors can get this answer.", fix: "Make the instruction clearer, give the missing facts, or use a stronger model. Then run this again.", evidence: [r.gradingResult?.reason ?? r.error ?? "", said(r).slice(0, 400)].filter(Boolean) })) };
  },
};

interface Observation { id: string; traceId: string; parentObservationId?: string | null; type?: string; name?: string | null; traceName?: string | null; startTime: string; level?: string; statusMessage?: string | null; model?: string | null; latency?: number | null; totalCost?: number | null; calculatedTotalCost?: number | null; userId?: string | null }
const langfuse: Tool = {
  id: "langfuse", number: 27, name: "What the AI of your app did (Langfuse)", group: "ai", kind: "service", docs: "https://langfuse.com/docs/api-and-data-platform/features/observations-api", what: "Shows calls, cost, waiting time and errors of the AI in your app",
  fields: [field("server", "Langfuse address", { required: true, default: "https://cloud.langfuse.com" }), field("public_key", "Public key", { required: true }), field("secret_key", "Secret key", { type: "secret", required: true }), field("hours", "Last hours", { type: "number", default: "24" }), field("slow", "Slow from (seconds)", { type: "number", default: "10" })],
  async run(c) {
    const base = address(c.inputs.server, "Langfuse address"), auth = { Authorization: `Basic ${Buffer.from(`${c.inputs.public_key}:${c.inputs.secret_key}`).toString("base64")}` }, slow = Number(c.inputs.slow) || 10, now = Date.now();
    const url = new URL("/api/public/v2/observations", base);
    for (const [k, v] of Object.entries({ fromStartTime: new Date(now - (Number(c.inputs.hours) || 24) * 3_600_000).toISOString(), toStartTime: new Date(now).toISOString(), fields: "core,basic,model,usage,metrics,trace_context", limit: "1000" })) url.searchParams.set(k, v);
    let all: Observation[];
    try { all = ((await service("Langfuse", url, auth)) as { data: Observation[] }).data; } catch (e) {
      if (!/does not know/.test((e as Error).message)) throw e;
      // An own server of version 3 has only the older address.
      const old = new URL("/api/public/observations", base); old.searchParams.set("fromStartTime", url.searchParams.get("fromStartTime")!); old.searchParams.set("limit", "100");
      all = ((await service("Langfuse", old, auth)) as { data: Observation[] }).data;
    }
    const cost = (o: Observation) => Number(o.totalCost ?? o.calculatedTotalCost ?? 0), calls = all.filter((o) => o.model || o.type === "GENERATION"), errors = all.filter((o) => o.level === "ERROR"), late = calls.filter((o) => (o.latency ?? 0) >= slow), sum = calls.reduce((n, o) => n + cost(o), 0);
    return { outcome: errors.length ? "failed" : calls.length ? "passed" : "info", summary: `${plural(calls.length, "call")}, ${plural(errors.length, "error")}, ${sum.toFixed(4)} US dollars`, metrics: [{ name: "Cost of these calls", value: Number(sum.toFixed(4)), unit: "USD", limit: null, ok: null }, { name: "Slow calls", value: late.length, unit: "", limit: null, ok: null }], tables: [table("Calls", ["Task", "Call", "Model", "Time", "Seconds", "Cost", "Visitor"], calls.map((o) => [o.traceName, o.name, o.model, o.startTime, o.latency, cost(o), o.userId]))],
      problems: [...errors.slice(0, 50).map((o) => problem({ area: "reliability", title: `${o.name ?? "An AI call"} failed`, why: "The visitor got no answer, or a wrong one.", fix: /429|rate/i.test(o.statusMessage ?? "") ? "Too many calls. Wait and try again in the code, or raise the limit." : "Read the message, and handle this case in the code.", evidence: [o.statusMessage ?? "", `Request ${o.traceId}`, o.model ?? ""].filter(Boolean) })), ...late.slice(0, 10).map((o) => problem({ area: "reliability", severity: "warning", title: `${o.name ?? "A call"} took ${o.latency} seconds`, why: "The visitor waits.", fix: "Show the answer while it is written, shorten the input, or use a faster model.", evidence: [`Request ${o.traceId}`] }))] };
  },
};

const ollama: Tool = {
  id: "ollama", number: 28, name: "AI on your own computer (Ollama)", group: "ai", kind: "program", docs: "https://github.com/ollama/ollama/blob/main/docs/api.md", what: "Shows the models on this computer and asks them. Nothing leaves the computer",
  fields: [field("server", "Ollama address", { required: true, default: "http://127.0.0.1:11434" }), field("model", "Model", { help: "Leave empty to see the installed models" }), field("question", "Question", { type: "textarea" })],
  async run(c) {
    const base = address(c.inputs.server, "Ollama address");
    const { models } = (await service("Ollama", new URL("/api/tags", base)).catch((e: Error) => { throw new ToolError(/Nothing answers/.test(e.message) ? "Ollama is not running. Install it from ollama.com and start it" : e.message); })) as { models: { name: string; size: number; details?: { parameter_size?: string; quantization_level?: string } }[] };
    const list = table("Models", ["Name", "Size (GB)", "Parameters", "Precision"], models.map((m) => [m.name, Number((m.size / 1e9).toFixed(1)), m.details?.parameter_size, m.details?.quantization_level]));
    if (!c.inputs.model) return { outcome: "info", summary: models.length ? `${plural(models.length, "model")} installed` : "Ollama runs, but has no model. Get one with: ollama pull llama3.2", tables: [list] };
    if (!models.some((m) => m.name === c.inputs.model || m.name === `${c.inputs.model}:latest`)) throw new ToolError(`The model is not installed. Get it with: ollama pull ${c.inputs.model}`);
    if (!c.inputs.question?.trim()) throw new ToolError("Write a question");
    c.say("The model is thinking");
    const r = (await service("Ollama", new URL("/api/chat", base), {}, { method: "POST", seconds: 600, body: { model: c.inputs.model, stream: false, messages: [{ role: "user", content: c.inputs.question }] } })) as { message: { content: string }; eval_count?: number; eval_duration?: number; total_duration?: number };
    const speed = r.eval_count && r.eval_duration ? r.eval_count / (r.eval_duration / 1e9) : 0;
    return { outcome: "info", summary: `Answered in ${((r.total_duration ?? 0) / 1e9).toFixed(1)} seconds`, text: r.message.content, metrics: [{ name: "Speed", value: Number(speed.toFixed(1)), unit: "words or parts per second", limit: null, ok: null }], tables: [list], values: { answer: r.message.content.slice(0, 500) } };
  },
};

const MODELS = [".onnx", ".pt", ".pth", ".h5", ".keras", ".tflite", ".pb", ".safetensors", ".mlmodel", ".gguf", ".joblib", ".pkl"];
const netron: Tool = {
  id: "netron", number: 29, name: "See the layers of a model (Netron)", group: "ai", kind: "inside", serves: true, docs: "https://github.com/lutzroeder/netron", what: "Draws the layers of an AI model file",
  needs: { type: "python", packages: { netron: "9.4.1" } },
  fields: [field("file", "Model file", { required: true, help: `Inside the project: ${MODELS.slice(0, 8).join(", ")}` })],
  async run(c) {
    const file = await insideProject(c.project, c.inputs.file, "Model file");
    if (!MODELS.includes(extname(file).toLowerCase())) throw new ToolError(`Netron reads ${MODELS.join(", ")}`);
    const url = await c.serve([c.python, "-c", "import sys, netron; netron.start(sys.argv[1], address=('127.0.0.1', int(sys.argv[2])), browse=False); netron.wait()", file, "{port}"], "http://127.0.0.1:{port}");
    return { outcome: "info", url, summary: `The model is drawn at ${url}` };
  },
};

interface MlRun { info: { run_id: string; run_name?: string; status: string; start_time: number; end_time?: number }; data: { metrics?: { key: string; value: number }[]; params?: { key: string; value: string }[] } }
const mlflow: Tool = {
  id: "mlflow", number: 30, name: "Compare trainings (MLflow)", group: "ai", kind: "service", docs: "https://mlflow.org/docs/latest/rest-api.html", what: "Compares the results and settings of your model trainings, and names the best one",
  fields: [field("server", "MLflow address", { required: true, default: "http://127.0.0.1:5000", help: "Start it with: mlflow server" }), field("experiment", "Experiment", { help: "Leave empty to see all" }), field("metric", "Compare by", { help: "Such as accuracy" }), field("better", "Better is", { type: "select", options: ["higher", "lower"], default: "higher" }), field("token", "Token", { type: "secret" })],
  async run(c) {
    const base = address(c.inputs.server, "MLflow address"), auth: Record<string, string> = c.inputs.token ? { Authorization: `Bearer ${c.inputs.token}` } : {}, post = (path: string, body: object) => service("MLflow", new URL(`/api/2.0/mlflow/${path}`, base), auth, { method: "POST", body });
    const { experiments = [] } = (await post("experiments/search", { max_results: 200 })) as { experiments?: { experiment_id: string; name: string; last_update_time?: number }[] };
    if (!c.inputs.experiment) return { outcome: "info", summary: plural(experiments.length, "experiment"), tables: [table("Experiments", ["Name", "Number"], experiments.map((e) => [e.name, e.experiment_id]))] };
    const e = experiments.find((x) => x.name === c.inputs.experiment || x.experiment_id === c.inputs.experiment);
    if (!e) throw new ToolError(`There is no experiment "${c.inputs.experiment}". There are: ${experiments.map((x) => x.name).join(", ")}`);
    const { runs = [] } = (await post("runs/search", { experiment_ids: [e.experiment_id], max_results: 200 })) as { runs?: MlRun[] };
    const metric = c.inputs.metric || runs.flatMap((r) => r.data.metrics ?? [])[0]?.key || "", value = (r: MlRun) => r.data.metrics?.find((m) => m.key === metric)?.value, sign = c.inputs.better === "lower" ? 1 : -1;
    const ranked = runs.filter((r) => value(r) !== undefined).sort((a, b) => sign * (value(a)! - value(b)!)), failed = runs.filter((r) => r.info.status === "FAILED"), best = ranked[0];
    return { outcome: failed.length ? "failed" : "info", summary: best ? `Best of ${plural(runs.length, "training")}: ${best.info.run_name ?? best.info.run_id} with ${metric} ${value(best)}` : plural(runs.length, "training"), tables: [objects("Trainings", [...ranked, ...runs.filter((r) => !ranked.includes(r))].map((r) => ({ name: r.info.run_name ?? r.info.run_id, state: r.info.status.toLowerCase(), ...Object.fromEntries((r.data.metrics ?? []).map((m) => [m.key, m.value])), ...Object.fromEntries((r.data.params ?? []).map((p) => [p.key, p.value])) })))],
      problems: failed.map((r) => problem({ area: "reliability", severity: "warning", title: `The training ${r.info.run_name ?? r.info.run_id} failed`, why: "It has no usable result.", fix: "Open it in MLflow and read the last message of the program." })) };
  },
};

export const aiTools: Tool[] = [promptfoo, langfuse, ollama, netron, mlflow];
