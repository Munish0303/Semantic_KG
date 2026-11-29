import "server-only";
import { chat, parseJson, type ChatMsg } from "./groq";
import { checkReadOnly, cleanCypher, read, UnsafeQuery, type Row } from "./neo4j";
import { getOntology, ontologyContext, schemaText, type Focus, type Ontology } from "./ontology";

export type Mode = "ontology" | "schema";

const RULES = `Rules for the query:
- Neo4j 5, Cypher only. Strictly read-only: never CREATE, MERGE, SET, DELETE, REMOVE, DROP, LOAD CSV, FOREACH or CALL.
- Copy relationship directions exactly from the listed patterns. Use only listed labels, relationship types and properties.
- The database also holds ontology nodes (label Resource). Do not query them, except (:Capability) nodes as described.
- Return named columns with short snake_case aliases (scalars or lists), never whole nodes, relationships or paths.
  Round floats to 1-2 decimals. Add LIMIT 200 unless the query aggregates to a small result.
- Use ids exactly as stored, e.g. 'R101', 'TT101', 'B-0412', 'MR-CB', 'SN-TT-48211'.
- All times are Neo4j DateTime (UTC). Durations: duration.inSeconds(a, b).seconds.
- If the question cannot be answered from the graph (e.g. second-by-second sensor values, which live in a
  time-series database), return an empty cypher string and say why.
Answer as JSON: {"cypher": "...", "explanation": "one or two plain-English sentences for a plant engineer"}`;

// Same few-shot examples in both modes, so the benchmark isolates the effect of the ontology layer.
const EXAMPLES = `Example question: Which batches did transmitter SN-TT-48211 measure while it was installed?
Example Cypher:
MATCH (d:PhysicalDevice {serial: 'SN-TT-48211'})-[i:INSTALLED_AT]->(cm:ControlModule)-[:HAS_TAG]->(t:Tag)<-[m:MEASURED]-(pr:PhaseRun)<-[:HAS_PHASE_RUN]-(b:Batch)
WHERE pr.start >= i.from AND (i.to IS NULL OR pr.start < i.to)
RETURN DISTINCT b.id AS batch, b.status AS status ORDER BY batch

Example question: How many hours was each unit busy with batches?
Example Cypher:
MATCH (b:Batch)-[:HAS_PHASE_RUN]->(pr:PhaseRun)-[:EXECUTED_ON]->(:EquipmentModule)<-[:CONTAINS]-(u:Unit)
WITH u, b, min(pr.start) AS s, max(pr.end) AS e
RETURN u.id AS unit, count(b) AS batches, round(sum(duration.inSeconds(s, e).seconds) / 3600.0, 1) AS busy_hours ORDER BY busy_hours DESC`;

/**
 * The system prompt. With a focus (the question being asked) the ontology mode sends only the dictionary entries
 * that question touches (see ontologyContext); without one it shows the full dictionary.
 */
export async function systemPrompt(mode: Mode, focus?: Focus): Promise<string> {
  // the ontology layer lists every relationship with its meaning, so the raw pattern list would be a duplicate
  const schema = await schemaText({ withRelationships: mode === "schema" });
  const parts = [
    "You translate questions from plant engineers (English or German) into ONE read-only Cypher query for a Neo4j " +
      "knowledge graph of an ISA-88 batch plant (simulated data).",
    schema,
  ];
  if (mode === "ontology") parts.push(ontologyContext(await getOntology(), focus));
  parts.push(RULES, EXAMPLES);
  return parts.join("\n\n");
}

export interface AskResult {
  mode: Mode;
  cypher: string;
  explanation: string;
  rows: Row[];
  attempts: { cypher: string; error?: string; rows?: number }[];
  model: string;
  promptChars: number;
  ms: number;
  grounding?: { term: string; concept: string }[];
}

/** Which ontology knowledge shows up in the generated query: codes, capabilities, and question words -> labels. */
export function grounding(o: Ontology, question: string, cypher: string): { term: string; concept: string }[] {
  const out: { term: string; concept: string }[] = [];
  const q = question.toLowerCase();
  const seen = new Set<string>();
  const add = (term: string, concept: string) => {
    const k = term + concept;
    if (!seen.has(k)) { seen.add(k); out.push({ term, concept }); }
  };
  for (const sc of o.schemes) {
    for (const c of sc.concepts) {
      if (c.notation && new RegExp(`['"]${c.notation}['"]`).test(cypher)) {
        const words = [c.en, c.de, ...c.synEn, ...c.synDe].filter(Boolean) as string[];
        const hit = words.find((w) => q.includes(w.toLowerCase())) ?? c.en ?? c.notation;
        add(hit, `${sc.appliesTo} = '${c.notation}'`);
      }
    }
  }
  for (const c of o.classes) {
    if (c.isCapability && new RegExp(`['"]${c.name}['"]`).test(cypher)) {
      const words = [c.en, c.de, ...c.synEn, ...c.synDe].filter(Boolean) as string[];
      add(words.find((w) => q.includes(w.toLowerCase())) ?? c.en ?? c.name, `Capability ${c.name}${cypher.includes("subClassOf") ? " (+ subclasses)" : ""}`);
    } else if (c.neo4jLabel && !c.isCapability && new RegExp(`:${c.neo4jLabel}(?![A-Za-z])`).test(cypher)) {
      const words = [c.de, ...c.synEn, ...c.synDe].filter(Boolean) as string[];
      const w = words.filter((x) => x.length > 3).find((x) => q.includes(x.toLowerCase()));
      if (w && w.toLowerCase() !== c.neo4jLabel.toLowerCase()) add(w, `:${c.neo4jLabel}`);
    }
  }
  return out.slice(0, 8);
}

// ---- id resolution driven by the ontology's naming annotations (p:idProperty / p:idRule) -------------------
const norm = (x: string) => x.toUpperCase().replace(/[^A-Z0-9]/g, "");
let keyCache: { at: number; byNorm: Map<string, { label: string; prop: string; value: string }[]> } | null = null;

async function keyIndex(o: Ontology) {
  if (keyCache && Date.now() - keyCache.at < 10 * 60_000) return keyCache.byNorm;
  const byNorm = new Map<string, { label: string; prop: string; value: string }[]>();
  for (const c of o.classes) {
    if (!c.neo4jLabel || !c.idProperty || !/^\w+$/.test(c.neo4jLabel) || !/^\w+$/.test(c.idProperty)) continue;
    const rows = await read(`MATCH (n:\`${c.neo4jLabel}\`) WHERE n.\`${c.idProperty}\` IS NOT NULL RETURN n.\`${c.idProperty}\` AS v`);
    for (const r of rows) {
      const v = String(r.v);
      const k = norm(v);
      if (!byNorm.has(k)) byNorm.set(k, []);
      byNorm.get(k)!.push({ label: c.neo4jLabel, prop: c.idProperty, value: v });
    }
  }
  keyCache = { at: Date.now(), byNorm };
  return byNorm;
}

/** Ids the question mentions, mapped to how they are stored (e.g. "R-101" -> (:Unit {id: 'R101'})). */
export async function resolveIds(o: Ontology, question: string): Promise<{ term: string; label: string; prop: string; value: string }[]> {
  const idx = await keyIndex(o);
  const out: { term: string; label: string; prop: string; value: string }[] = [];
  const seen = new Set<string>();
  // tokens such as R-101, TT 101, TX200, SN-TT-48211, MR-CB, B-0412, WO-76120, TT101.PV
  const re = /\b[A-Za-z]{1,5}(?:-[A-Za-z]{1,5})*[- ]?\d[\w.-]*|\b[A-Z]{2,4}-[A-Z]{2,}\b/g;
  for (const m of question.matchAll(re)) {
    const term = m[0].replace(/[.,;:?!]+$/, "");
    for (const hit of idx.get(norm(term)) ?? []) {
      const k = hit.label + hit.value;
      if (!seen.has(k)) { seen.add(k); out.push({ term, ...hit }); }
    }
  }
  return out;
}

/** NL -> Cypher -> rows, with one repair attempt on error or empty result. */
export async function ask(question: string, mode: Mode, model?: string): Promise<AskResult> {
  const t0 = Date.now();
  let user = question;
  let ids: Awaited<ReturnType<typeof resolveIds>> = [];
  if (mode === "ontology") {
    ids = await resolveIds(await getOntology(), question).catch(() => []);
    if (ids.length) {
      user += "\n\n(Ids in this question, resolved with the ontology's naming rules. Use these stored values: " +
        ids.map((i) => `"${i.term}" = (:${i.label} {${i.prop}: '${i.value}'})`).join("; ") + ")";
    }
  }
  const system = await systemPrompt(mode, { question, labels: ids.map((i) => i.label) });
  const messages: ChatMsg[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
  const attempts: AskResult["attempts"] = [];
  let usedModel = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await chat({ messages, json: true, model, maxTokens: 1400, temperature: 0 });
    usedModel = res.model;
    const out = parseJson<{ cypher?: string; explanation?: string }>(res.message.content) ?? {};
    const cypher = cleanCypher(out.cypher ?? "");
    const explanation = out.explanation ?? "";
    if (!cypher) {
      attempts.push({ cypher: "", error: "no query" });
      return { mode, cypher: "", explanation, rows: [], attempts, model: usedModel, promptChars: system.length, ms: Date.now() - t0 };
    }
    let feedback: string;
    try {
      checkReadOnly(cypher);
      const rows = (await read(cypher, {}, 15_000)).slice(0, 200);
      attempts.push({ cypher, rows: rows.length });
      if (rows.length || attempt === 1) {
        // Only the ontology mode saw the dictionary; in schema mode a match would be coincidence, not grounding.
        const g = mode !== "ontology" ? [] : [
          ...ids.filter((i) => i.term !== i.value).map((i) => ({ term: i.term, concept: `${i.label}.${i.prop} = '${i.value}'` })),
          ...grounding(await getOntology(), question, cypher),
        ].slice(0, 8);
        return { mode, cypher, explanation, rows, attempts, model: usedModel, promptChars: system.length, ms: Date.now() - t0, grounding: g };
      }
      feedback = "That query ran but returned no rows. Check every relationship type and direction, every label, " +
        "property name and value against the schema" + (mode === "ontology" ? " and the ontology (codes, synonyms, capability names)" : "") +
        ", then return a corrected query as JSON. If it is already correct, return it unchanged.";
    } catch (e) {
      if (e instanceof UnsafeQuery) throw e;
      const msg = (e as Error).message ?? String(e);
      if (!(e as { code?: string }).code?.startsWith("Neo.ClientError")) throw e;
      attempts.push({ cypher, error: msg.slice(0, 300) });
      if (attempt === 1) {
        return { mode, cypher, explanation: `Neo4j rejected the query: ${msg.slice(0, 200)}`, rows: [], attempts, model: usedModel, promptChars: system.length, ms: Date.now() - t0 };
      }
      feedback = `Neo4j rejected that query:\n${msg.slice(0, 500)}\nReturn a corrected query as JSON.`;
    }
    messages.push({ role: "assistant", content: res.message.content ?? "" }, { role: "user", content: feedback });
  }
  throw new Error("unreachable");
}
