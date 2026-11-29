import "server-only";
import { chat, parseJson } from "./groq";
import { catalog, pathTo, type ChangeType, type ImpactResult } from "./impact";
import { getOntology } from "./ontology";

/** LLM entity linking: free-text change request -> target node + change type (validated against the graph). */
export async function parseChangeRequest(text: string) {
  const [items, onto] = await Promise.all([catalog(), getOntology()]);
  const vocab = onto.classes
    .filter((c) => c.neo4jLabel && !c.isCapability)
    .map((c) => `${c.neo4jLabel}: ${[c.en, c.de, ...c.synEn, ...c.synDe].filter(Boolean).join(", ")}`)
    .join("\n");
  const prompt = `Map an engineer's change request to ONE target node of a plant knowledge graph.

Class vocabulary (label: English, German and synonyms), from the ontology:
${vocab}

Candidate nodes (key | name):
${items.map((i) => `${i.key} | ${i.name}`).join("\n")}

Change types: "modify" (parameter/specification change), "replace" (swap hardware or a material for another), "remove" (take out of service, delete).
Rules: pick the most specific node the change is about. Replacing all devices of a model means the DeviceModel. A
setpoint change of a recipe step is the Phase (put the new number in newValue). Use a key exactly as listed.

Request: """${text.slice(0, 1200)}"""

Answer as JSON: {"target": "<key>", "changeType": "modify|replace|remove", "newValue": number or null, "reasoning": "one sentence, mention which synonym/term matched"}`;
  const res = await chat({ messages: [{ role: "user", content: prompt }], json: true, maxTokens: 500, temperature: 0 });
  const out = parseJson<{ target?: string; changeType?: ChangeType; newValue?: number | null; reasoning?: string }>(res.message.content) ?? {};
  const hit = items.find((i) => i.key === out.target) ?? items.find((i) => i.key.toLowerCase() === String(out.target).toLowerCase());
  if (!hit) throw new Error(`The model chose "${out.target}", which is not a node in the graph. Try naming the equipment id.`);
  return {
    target: hit.key, name: hit.name,
    changeType: (["modify", "replace", "remove"].includes(String(out.changeType)) ? out.changeType : "modify") as ChangeType,
    newValue: typeof out.newValue === "number" ? out.newValue : null,
    reasoning: out.reasoning ?? "", model: res.model,
  };
}

const SECTION: Record<string, string> = {
  design: "Design objects (recipes, phases, equipment, tags, materials)",
  hardware: "Hardware",
  people: "Roles to involve",
  documentation: "Documents to revise",
  history: "Production history to review",
  quality: "Open data-quality findings on affected objects",
};

/** LLM impact report, grounded ONLY in the traversal result. */
export async function impactReport(result: ImpactResult, request?: string, extra?: string) {
  const groups: Record<string, string[]> = {};
  for (const n of result.nodes) {
    if (n.inScope && n.key === result.target.key) continue;
    const line = `${n.key}${n.name ? ` (${n.name})` : ""} via ${pathTo(result, n.key).slice(-2).join(" / ") || "in scope"}`;
    (groups[n.category] ??= []).push(line);
  }
  const body = Object.entries(groups)
    .map(([cat, lines]) => `## ${SECTION[cat] ?? cat} (${lines.length})\n${lines.slice(0, cat === "history" ? 25 : 60).join("\n")}${lines.length > 60 ? "\n..." : ""}`)
    .join("\n\n");
  const prompt = `You are an engineering change coordinator in a batch plant (ISA-88). Write a concise change-impact
report for the change below. Use ONLY the objects listed (they come from an ontology-driven graph traversal); do not
invent equipment, documents or people. Mention object ids in backticks.

Change: ${result.changeType} ${result.target.key} (${result.target.name})
${request ? `Original request: "${request}"` : ""}
${result.window ? `Time window applied to history (device installation): ${result.window}` : ""}
${extra ?? ""}

Impact set:
${body}

Format (markdown, max ~300 words):
### Summary
2-3 sentences: what the change touches and the overall risk (low/medium/high, with the reason).
### Actions
numbered list: concrete steps in order (approvals by the listed roles, document revisions, recipe or
master-data updates, re-validation, which batches or lots QA should review).
### Watch out
1-3 bullets on non-obvious consequences (e.g. effects on downstream recipes via materials, discontinued
models, open data-quality findings).`;
  const res = await chat({ messages: [{ role: "user", content: prompt }], maxTokens: 1200, temperature: 0.2 });
  return { report: res.message.content ?? "", model: res.model };
}
