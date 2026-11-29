import "server-only";
import { chat, parseJson } from "./groq";
import { fitUnits, provisions, type Requirement } from "./capability";
import { getOntology } from "./ontology";

/**
 * Free-text recipe draft -> capability requirements (LLM maps words to ontology capability classes using
 * their English/German labels and synonyms) -> deterministic matching against the graph (no LLM).
 */
export async function draftAndMatch(text: string) {
  const [o, provs] = await Promise.all([getOntology(), provisions()]);
  const caps = o.classes.filter((c) => c.isCapability && c.name !== "ProcessCapability");
  const taxonomy = caps
    .map((c) => `- ${c.name} (kind of ${c.parent}): ${[c.en, c.de, ...c.synEn, ...c.synDe].join(", ")}. ${c.definition ?? ""}` +
      (c.reqParam ? ` Parameter: ${c.reqParam}.` : ""))
    .join("\n");
  const prompt = `Split a draft recipe into process steps and map each step to the MOST SPECIFIC matching capability
class of this ontology (use the synonyms; e.g. "homogenise" is HighShearMixing, plain "stir" is Agitation,
"blend" or "mix" without detail is MixingCapability).

Capabilities:
${taxonomy}

Parameters: temperature_c (degC), amount_kg (kg), speed_rpm (rpm). Convert units if needed (e.g. t -> kg). Omit the value if not given.
Steps without a matching capability (e.g. sampling, waiting at ambient) go in "unmapped".

Draft recipe: """${text.slice(0, 1500)}"""

Answer as JSON: {"steps": [{"step": "short text as written", "capability": "<class name>", "value": number or null, "matchedTerm": "word that matched"}], "unmapped": ["..."]}`;
  const res = await chat({ messages: [{ role: "user", content: prompt }], json: true, maxTokens: 900, temperature: 0 });
  const out = parseJson<{ steps?: { step: string; capability: string; value: number | null; matchedTerm?: string }[]; unmapped?: string[] }>(res.message.content) ?? {};
  const names = new Set(caps.map((c) => c.name));
  const steps = (out.steps ?? []).filter((s) => names.has(s.capability));
  const rejected = (out.steps ?? []).filter((s) => !names.has(s.capability)).map((s) => `${s.step} (unknown capability ${s.capability})`);
  const reqs: Requirement[] = steps.map((s, i) => {
    const c = caps.find((x) => x.name === s.capability)!;
    return { step: `S${i + 1}`, name: s.step, capability: s.capability, value: typeof s.value === "number" ? s.value : null, param: c.reqParam };
  });
  return {
    steps: steps.map((s, i) => ({ ...s, id: `S${i + 1}` })),
    unmapped: [...(out.unmapped ?? []), ...rejected],
    fits: fitUnits(o, reqs, provs),
    model: res.model,
  };
}
