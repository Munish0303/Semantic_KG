import "server-only";
import shapes from "./generated/shapes.json";
import rules from "../ontology/rules.json";
import { chat, parseJson } from "./groq";
import { read, type Row } from "./neo4j";
import { getOntology, ontologyContext } from "./ontology";

export interface Shape {
  target: string;
  path: string;
  inverse: boolean;
  severity: string;
  message: string;
  minCount?: number;
  maxCount?: number;
  minLength?: number;
  minInclusive?: number;
  pattern?: string;
  class?: string;
  datatype?: string;
  in?: (string | number)[];
}
export const SHAPES = shapes as Shape[];
export const RULES = rules as { id: string; title: string; severity: string; why: string; cypher: string }[];

export async function listViolations() {
  // owner = roles responsible for the node itself, else for the nearest equipment that contains it
  return read(`MATCH (v:Violation)-[:FOCUS_NODE]->(n)
    OPTIONAL MATCH p = (owner)-[:CONTAINS*0..]->(n) WHERE (:Role)-[:RESPONSIBLE_FOR]->(owner)
    WITH v, n, owner ORDER BY length(p)
    WITH v, n, collect(owner)[0] AS nearest
    OPTIONAL MATCH (role:Role)-[:RESPONSIBLE_FOR]->(nearest)
    WITH v, n, collect(DISTINCT role.name) AS owners
    RETURN v.id AS id, v.source AS source, v.shape AS shape, v.constraint AS constraint, v.severity AS severity,
           v.nodeType AS nodeType, v.path AS path, v.offendingValue AS offendingValue, v.message AS message,
           coalesce(n.id, n.serial) AS focusId, coalesce(n.name, n.description, '') AS focusName, owners
    ORDER BY CASE v.severity WHEN 'Violation' THEN 0 WHEN 'Warning' THEN 1 ELSE 2 END, v.id`);
}

export async function rerunRules() {
  const out = [];
  for (const r of RULES) {
    const t0 = Date.now();
    const rows = await read(r.cypher);
    out.push({ id: r.id, title: r.title, severity: r.severity, why: r.why, cypher: r.cypher, ms: Date.now() - t0, findings: rows });
  }
  return out;
}

export async function explainViolation(id: string) {
  const [v] = await read(
    `MATCH (v:Violation {id: $id})-[:FOCUS_NODE]->(n)
     OPTIONAL MATCH (n)-[r]-(m) WHERE NOT m:Resource AND NOT m:Violation
     WITH v, n, collect(DISTINCT type(r) + ' ' + CASE WHEN startNode(r) = n THEN '->' ELSE '<-' END + ' ' +
          [l IN labels(m) WHERE l <> 'Equipment'][0] + ':' + coalesce(m.id, m.serial, m.name, '?'))[0..25] AS neighbours
     OPTIONAL MATCH (role:Role)-[:RESPONSIBLE_FOR]->(owner) WHERE owner = n OR (owner)-[:CONTAINS*]->(n)
     RETURN properties(v) AS violation, labels(n) AS labels, properties(n) AS node, neighbours,
            collect(DISTINCT role.name) AS owners`,
    { id },
  );
  if (!v) throw new Error(`Violation ${id} not found`);
  const onto = await getOntology();
  const labels = (v.labels as string[]).filter((l) => l !== "Equipment");
  const cls = onto.classes.filter((c) => c.neo4jLabel && labels.includes(c.neo4jLabel));
  const node = { ...(v.node as Row) };
  delete node.uri;
  const prompt = `A data-quality check on an ISA-88 plant knowledge graph found this issue.

Finding: ${JSON.stringify(v.violation)}
Focus node (${labels.join(", ")}): ${JSON.stringify(node)}
Its neighbours: ${(v.neighbours as string[]).join("; ")}
Ontology definition of the class: ${cls.map((c) => `${c.neo4jLabel}: ${c.definition}`).join(" | ")}
Responsible roles (from RESPONSIBLE_FOR): ${(v.owners as string[]).join(", ") || "none recorded"}

Explain it for a plant/maintenance engineer. Answer as JSON:
{"explanation": "what is wrong and why it matters (2-3 sentences)",
 "likelyCause": "most plausible cause in one sentence",
 "fix": "concrete steps to fix it in the source system (CMMS, engineering master list, ...), 1-3 short bullet-like sentences",
 "cypher": "a Cypher statement that WOULD fix the graph once the missing facts are known, using $placeholders for unknown values (it will NOT be executed)",
 "owner": "which role should do it"}`;
  const res = await chat({ messages: [{ role: "user", content: prompt }], json: true, maxTokens: 900 });
  return { ...(parseJson<Row>(res.message.content) ?? {}), model: res.model };
}

// ---- change gate: validate an LLM-drafted proposal against the same SHACL shapes, before anything is written ----
export interface ProposalNode {
  ref: string;
  labels: string[];
  props: Record<string, unknown>;
}
export interface ProposalRel {
  type: string;
  from: string; // proposal ref or existing key "Label:id"
  to: string;
}
export interface Proposal {
  nodes: ProposalNode[];
  rels: ProposalRel[];
  summary?: string;
  assumptions?: string[];
}
export interface GateCheck {
  node: string;
  shape: string;
  severity: string;
  ok: boolean;
  detail: string;
}

const isKey = (s: string) => s.includes(":");

export async function draftProposal(text: string): Promise<{ proposal: Proposal; model: string }> {
  const onto = await getOntology();
  const prompt = `You turn an engineer's change request into a structured proposal for an ISA-88 plant knowledge graph.

${ontologyContext(onto)}

Existing nodes are referenced by key "Label:id", e.g. "EquipmentModule:R101-DOSE", "DeviceModel:PX-50", "Unit:R101".
New nodes get a short ref like "n1". A new control module has labels ["Equipment","ControlModule"] and props
{id, name, level:"ControlModule"}; it is linked by {"type":"CONTAINS","from":"EquipmentModule:<id>","to":"n1"}.
A new tag (props id, topic, engUnit, datatype, description, limitLo/limitHi/limitHiHi, timeSeriesStore) is linked by
HAS_TAG from its control module. A new physical device (props serial, model, manufacturer) links OF_MODEL to an
existing DeviceModel and INSTALLED_AT to its control module.

IMPORTANT: use ONLY facts stated in the request. Do not invent values; leave a property out if it is not given,
and list what you assumed in "assumptions". Convert ids to the graph's style (e.g. "PT-105" -> "PT105", tag "PT105.PV").

Request:
"""${text.slice(0, 2000)}"""

Answer as JSON: {"summary": "...", "nodes": [{"ref","labels","props"}], "rels": [{"type","from","to"}], "assumptions": ["..."]}`;
  const res = await chat({ messages: [{ role: "user", content: prompt }], json: true, maxTokens: 1500, temperature: 0 });
  const p = parseJson<Proposal>(res.message.content);
  if (!p || !Array.isArray(p.nodes)) throw new Error("The model did not return a proposal");
  p.rels = Array.isArray(p.rels) ? p.rels : [];
  return { proposal: p, model: res.model };
}

export async function gate(p: Proposal): Promise<{ checks: GateCheck[]; passed: boolean; existing: Record<string, string[] | null> }> {
  const onto = await getOntology();
  const relTypes = new Set(onto.properties.map((x) => x.neo4jType));
  const refs = new Map(p.nodes.map((n) => [n.ref, n]));
  // resolve existing keys (labels) in one query
  const keys = [...new Set(p.rels.flatMap((r) => [r.from, r.to]).filter(isKey))];
  const found = keys.length
    ? await read(`UNWIND $keys AS k WITH k, split(k, ':')[0] AS label, substring(k, size(split(k, ':')[0]) + 1) AS id
                  OPTIONAL MATCH (n) WHERE label IN labels(n) AND (n.id = id OR n.serial = id OR n.name = id)
                  RETURN k, labels(n) AS labels`, { keys })
    : [];
  const existing: Record<string, string[] | null> = {};
  for (const f of found) existing[f.k as string] = (f.labels as string[] | null) ?? null;
  const labelsOf = (ref: string) => (refs.get(ref)?.labels ?? existing[ref] ?? null);

  const checks: GateCheck[] = [];
  for (const r of p.rels) {
    for (const end of [r.from, r.to]) {
      if (!refs.has(end) && !existing[end]) {
        checks.push({ node: end, shape: `${r.type} endpoint`, severity: "Violation", ok: false, detail: `${end} does not exist in the graph` });
      }
    }
    if (!relTypes.has(r.type)) {
      checks.push({ node: r.from, shape: r.type, severity: "Violation", ok: false, detail: `Relationship type ${r.type} is not defined in the ontology` });
    }
  }
  // unknown labels / duplicate ids
  const known = new Set(onto.classes.map((c) => c.neo4jLabel).filter(Boolean) as string[]);
  for (const n of p.nodes) {
    for (const l of n.labels) {
      if (!known.has(l)) checks.push({ node: n.ref, shape: "label", severity: "Violation", ok: false, detail: `Label ${l} is not a class in the ontology` });
    }
    const idv = (n.props.id ?? n.props.serial) as string | undefined;
    if (idv) {
      const dup = await read(`MATCH (x) WHERE (x.id = $v OR x.serial = $v) AND NOT x:Resource RETURN labels(x) AS l LIMIT 1`, { v: idv });
      checks.push({ node: n.ref, shape: "unique id", severity: "Violation", ok: !dup.length, detail: dup.length ? `${idv} already exists (${(dup[0].l as string[]).join(":")})` : `${idv} is new` });
    }
  }
  for (const n of p.nodes) {
    const name = `${n.ref} (${n.labels.filter((l) => l !== "Equipment").join(",")} ${String(n.props.id ?? n.props.serial ?? "")})`;
    for (const s of SHAPES.filter((s) => n.labels.includes(s.target))) {
      const add = (ok: boolean, detail: string) => checks.push({ node: name, shape: `${s.target}.${s.path}`, severity: s.severity, ok, detail: ok ? detail : `${detail}. ${s.message}` });
      if (relTypes.has(s.path)) {
        const rels = p.rels.filter((r) => r.type === s.path && (s.inverse ? r.to === n.ref : r.from === n.ref));
        const cnt = rels.length;
        if (s.minCount != null && cnt < s.minCount) { add(false, `${s.inverse ? "incoming" : "outgoing"} ${s.path}: ${cnt} < ${s.minCount}`); continue; }
        if (s.maxCount != null && cnt > s.maxCount) { add(false, `${s.path}: ${cnt} > ${s.maxCount}`); continue; }
        if (s.class) {
          const bad = rels.filter((r) => !(labelsOf(s.inverse ? r.from : r.to) ?? []).includes(s.class!));
          if (bad.length) { add(false, `${s.path} must point to a ${s.class}`); continue; }
        }
        add(true, `${s.inverse ? "incoming" : "outgoing"} ${s.path}: ${cnt}`);
      } else {
        const v = n.props[s.path];
        const present = v !== undefined && v !== null;
        if (s.minCount != null && !present) { add(false, `missing ${s.path}`); continue; }
        if (!present) continue;
        if (s.minLength != null && String(v).length < s.minLength) { add(false, `${s.path} is shorter than ${s.minLength}`); continue; }
        if (s.pattern && !new RegExp(s.pattern).test(String(v))) { add(false, `${s.path} '${v}' does not match ${s.pattern}`); continue; }
        if (s.in && !s.in.includes(v as string)) { add(false, `${s.path} '${v}' not in [${s.in.join(", ")}]`); continue; }
        if (s.minInclusive != null && !(Number(v) >= s.minInclusive)) { add(false, `${s.path} ${v} < ${s.minInclusive}`); continue; }
        if (s.datatype === "string" && typeof v !== "string") { add(false, `${s.path} must be a string`); continue; }
        add(true, `${s.path} = ${JSON.stringify(v)}`);
      }
    }
    // Rule R5 (limit order) on tags
    if (n.labels.includes("Tag")) {
      const { limitLo: lo, limitHi: hi, limitHiHi: hh } = n.props as Record<string, number | undefined>;
      const bad = (hi != null && hh != null && hi >= hh) || (lo != null && hi != null && lo >= hi);
      checks.push({ node: name, shape: "Rule R5 limit order", severity: "Violation", ok: !bad, detail: bad ? `limits not ordered (lo=${lo}, hi=${hi}, hihi=${hh})` : "limits ordered" });
    }
  }
  // Rule R2: device range must cover the tag limits (device -INSTALLED_AT-> cm -HAS_TAG-> tag, device -OF_MODEL-> model)
  for (const inst of p.rels.filter((r) => r.type === "INSTALLED_AT")) {
    const model = p.rels.find((r) => r.type === "OF_MODEL" && r.from === inst.from)?.to;
    const tagRef = p.rels.find((r) => r.type === "HAS_TAG" && r.from === inst.to)?.to;
    const tag = tagRef ? refs.get(tagRef) : undefined;
    if (!model || !tag || !isKey(model)) continue;
    const [m] = await read(`MATCH (m:DeviceModel {id: $id}) RETURN m.measuringRangeMin AS lo, m.measuringRangeMax AS hi, m.engUnit AS unit`, { id: model.split(":")[1] });
    if (!m) continue;
    const lim = tag.props as Record<string, number | undefined>;
    const over = [lim.limitHi, lim.limitHiHi].filter((x) => x != null && x > (m.hi as number));
    const under = lim.limitLo != null && lim.limitLo < (m.lo as number);
    const bad = over.length > 0 || under;
    checks.push({
      node: String(tag.props.id ?? tagRef), shape: "Rule R2 range covers limits", severity: "Violation", ok: !bad,
      detail: bad ? `alarm limit ${over.join(", ")} outside ${model.split(":")[1]} range ${m.lo}..${m.hi} ${m.unit}` : `limits inside ${m.lo}..${m.hi} ${m.unit}`,
    });
  }
  const passed = !checks.some((c) => !c.ok && c.severity === "Violation");
  return { checks, passed, existing };
}
