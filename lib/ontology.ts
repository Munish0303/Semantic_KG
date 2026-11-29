import "server-only";
import { read } from "./neo4j";

/**
 * The ontology layer as it lives IN the graph (imported by n10s from ontology/plant.ttl).
 * Everything the app knows about meaning comes from these nodes at runtime, not from hard-coded prompts:
 * edit plant.ttl, rebuild, and the LLM context, impact rules and capability rules change with it.
 */

export interface OntClass {
  name: string;
  neo4jLabel: string | null;
  en: string | null;
  de: string | null;
  synEn: string[];
  synDe: string[];
  definition: string | null;
  scopeNote: string | null;
  avoid: string[];
  parent: string | null;
  isCapability: boolean;
  impactCategory: string | null;
  impactBoundary: boolean;
  timeProperty: string | null;
  reqParam: string | null;
  limitProp: string | null;
  comparison: string | null;
  inherited: string | null;
  idProperty: string | null;
  idExample: string | null;
  idWrittenAs: string | null;
  idRule: string | null;
  instances: number;
}

export interface OntProperty {
  name: string;
  neo4jType: string;
  en: string | null;
  patterns: string[];
  reading: string | null;
  impactDirection: "forward" | "reverse" | "none";
  validFrom: string | null;
  validTo: string | null;
  domain: string | null;
  range: string | null;
}

export interface OntConcept {
  notation: string;
  en: string | null;
  de: string | null;
  synEn: string[];
  synDe: string[];
  definition: string | null;
  requires: string | null;
}

export interface OntScheme {
  name: string;
  en: string | null;
  de: string | null;
  appliesTo: string | null;
  concepts: OntConcept[];
}

export interface Ontology {
  classes: OntClass[];
  properties: OntProperty[];
  schemes: OntScheme[];
  loadedAt: number;
}

let cache: Ontology | null = null;
const TTL = 10 * 60_000;

const arr = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : v ? [String(v)] : []);

export async function getOntology(): Promise<Ontology> {
  if (cache && Date.now() - cache.loadedAt < TTL) return cache;
  const [classes, props, schemes, counts] = await Promise.all([
    read(`MATCH (c:Class) WHERE c.uri STARTS WITH 'http://example.org/plant#'
          OPTIONAL MATCH (c)-[:subClassOf]->(p:Class)
          RETURN c.name AS name, c.neo4jLabel AS neo4jLabel, c.labelEn AS en, c.labelDe AS de,
                 c.synonymsEn AS synEn, c.synonymsDe AS synDe, c.definition AS definition, c.scopeNote AS scopeNote,
                 c.avoidTerm AS avoid, p.name AS parent, c:Capability AS isCapability,
                 c.impactCategory AS impactCategory, coalesce(c.impactBoundary, false) AS impactBoundary,
                 c.timeProperty AS timeProperty, c.requirementParameter AS reqParam, c.limitProperty AS limitProp,
                 c.comparison AS comparison, c.ruleInheritedFrom AS inherited,
                 c.idProperty AS idProperty, c.idExample AS idExample, c.idWrittenAs AS idWrittenAs, c.idRule AS idRule
          ORDER BY name`),
    read(`MATCH (o:ObjectProperty) WHERE o.neo4jType IS NOT NULL
          OPTIONAL MATCH (o)-[:domain]->(d) OPTIONAL MATCH (o)-[:range]->(r)
          RETURN o.name AS name, o.neo4jType AS neo4jType, o.labelEn AS en, o.pattern AS patterns, o.reading AS reading,
                 coalesce(o.impactDirection, 'none') AS impactDirection, o.validFromProperty AS validFrom,
                 o.validToProperty AS validTo, d.name AS domain, r.name AS range
          ORDER BY neo4jType`),
    read(`MATCH (s:ConceptScheme)
          OPTIONAL MATCH (c:Concept)-[:inScheme]->(s) OPTIONAL MATCH (c)-[:requiresCapability]->(cap)
          WITH s, c, cap ORDER BY c.notation
          RETURN s.name AS name, s.labelEn AS en, s.labelDe AS de, s.appliesTo AS appliesTo,
                 collect({notation: c.notation, en: c.labelEn, de: c.labelDe, synEn: c.synonymsEn, synDe: c.synonymsDe,
                          definition: c.definition, requires: cap.name}) AS concepts
          ORDER BY name`),
    read(`MATCH (n) WHERE NOT n:Resource UNWIND labels(n) AS l RETURN l AS label, count(*) AS n
          UNION ALL MATCH (n:Capability) RETURN 'Capability' AS label, count(*) AS n`),
  ]);
  const count = new Map(counts.map((r) => [r.label as string, r.n as number]));
  cache = {
    classes: classes.map((c) => ({
      ...(c as unknown as OntClass),
      synEn: arr(c.synEn),
      synDe: arr(c.synDe),
      avoid: arr(c.avoid),
      instances: c.neo4jLabel ? (count.get(c.neo4jLabel as string) ?? 0) : 0,
    })),
    properties: props.map((p) => ({ ...(p as unknown as OntProperty), patterns: arr(p.patterns) })),
    schemes: schemes.map((s) => ({
      ...(s as unknown as OntScheme),
      concepts: (s.concepts as OntConcept[]).map((c) => ({ ...c, synEn: arr(c.synEn), synDe: arr(c.synDe) })),
    })),
    loadedAt: Date.now(),
  };
  return cache;
}

/** Capability ancestors (self first), from the subClassOf chain. */
export function capabilityAncestors(o: Ontology, name: string): string[] {
  const byName = new Map(o.classes.map((c) => [c.name, c]));
  const out: string[] = [];
  let cur = byName.get(name);
  while (cur && cur.isCapability) {
    out.push(cur.name);
    cur = cur.parent ? byName.get(cur.parent) : undefined;
  }
  return out;
}

const syn = (c: { synEn: string[]; synDe: string[] }) => [...c.synEn, ...c.synDe].join(", ");

/** The ontology rendered as compact LLM context (the "semantic layer" prompt section). */
export function ontologyContext(o: Ontology): string {
  const lines: string[] = [];
  lines.push("ONTOLOGY LAYER (imported with n10s from an OWL/SKOS ontology; use it to map words to the graph):");
  const named = o.classes.filter((c) => c.neo4jLabel && c.idProperty);
  if (named.length) {
    lines.push("IDENTIFIERS: people write ids differently from how they are stored. ALWAYS convert to the stored form before");
    lines.push("putting an id in the query (e.g. the question says R-101 or TT-101, the graph stores R101 and TT101).");
    lines.push("Label.key property | stored example | how people write it | conversion rule");
    for (const c of named) {
      lines.push(`- ${c.neo4jLabel}.${c.idProperty} | '${c.idExample ?? ""}' | ${c.idWrittenAs ?? ""} | ${c.idRule ?? ""}`);
    }
    lines.push("");
  }
  const windows = o.properties.filter((p) => p.validFrom || p.validTo);
  if (windows.length) {
    lines.push("VALIDITY WINDOWS are properties of the RELATIONSHIP, not of either node. Bind the relationship to a variable:");
    for (const p of windows) {
      lines.push(`- [r:${p.neo4jType}] valid from r.${p.validFrom ?? "?"} until r.${p.validTo ?? "?"} (r.${p.validTo ?? "to"} IS NULL = still valid / current)`);
    }
    lines.push("");
  }
  lines.push("Classes: Neo4j label | German ISA-88 term | synonyms | definition");
  for (const c of o.classes.filter((c) => c.neo4jLabel && !c.isCapability)) {
    const parent = c.parent && c.parent !== "PlantConcept" ? ` (kind of ${c.parent})` : "";
    let line = `- ${c.neo4jLabel}${parent} | ${c.de ?? ""} | ${syn(c)} | ${c.definition ?? ""}`;
    if (c.scopeNote) line += ` NOTE: ${c.scopeNote}`;
    if (c.avoid.length) line += ` (not: ${c.avoid.join(", ")})`;
    lines.push(line);
  }
  const abstract = o.classes.filter((c) => !c.neo4jLabel && !c.isCapability && c.name !== "PlantConcept");
  if (abstract.length) {
    lines.push("Abstract classes (no own label; query their subclasses): " +
      abstract.map((c) => `${c.name} = ${o.classes.filter((x) => x.parent === c.name).map((x) => x.neo4jLabel ?? x.name).join(" | ")}`).join("; "));
  }
  lines.push("");
  lines.push("Relationships: pattern | meaning");
  for (const p of o.properties.filter((p) => p.neo4jType !== "subClassOf")) {
    lines.push(`- ${p.patterns.join("  or  ")} | ${p.reading ?? ""}`);
  }
  lines.push("");
  lines.push("Capability taxonomy (nodes (:Capability {name}), linked by (:Capability)-[:subClassOf]->(:Capability)):");
  for (const c of o.classes.filter((c) => c.isCapability)) {
    const rule = c.reqParam ? ` [phase setpoint sp_${c.reqParam} ${c.comparison} PROVIDES.${c.limitProp}]` : "";
    lines.push(`- ${c.name}${c.parent && c.parent !== "PlantConcept" ? ` < ${c.parent}` : ""} | ${c.de ?? ""} | ${syn(c)}${rule}`);
  }
  lines.push("To find equipment that CAN do capability X (including more specific capabilities):");
  lines.push("  MATCH (em:EquipmentModule)-[p:PROVIDES]->(:Capability)-[:subClassOf*0..]->(:Capability {name: 'X'})");
  lines.push("");
  lines.push("Controlled vocabularies: property = CODE (English / German; synonyms): meaning");
  for (const s of o.schemes) {
    lines.push(`- ${s.appliesTo}:`);
    for (const c of s.concepts) {
      const req = c.requires ? ` -> requires capability ${c.requires}` : "";
      const synonyms = syn(c);
      lines.push(`    '${c.notation}' (${c.en} / ${c.de}${synonyms ? `; ${synonyms}` : ""})${c.definition ? `: ${c.definition}` : ""}${req}`);
    }
  }
  return lines.join("\n");
}

// ---- live graph schema (what a schema-only text-to-Cypher system sees) -----------------------------
let schemaCache: { text: string; at: number } | null = null;
const HIDDEN_PROPS = new Set(["uri", "label", "altLabel", "synonymsEn", "synonymsDe", "labelDe", "definition",
  "neo4jLabel", "impactCategory", "impactBoundary", "ruleInheritedFrom", "pattern", "avoidTerm", "scopeNote"]);

export async function schemaText(): Promise<string> {
  if (schemaCache && Date.now() - schemaCache.at < TTL) return schemaCache.text;
  const [nodes, rels] = await Promise.all([
    read(`MATCH (n) WHERE NOT n:Resource OR n:Capability
          WITH n, [l IN labels(n) WHERE NOT l IN ['Resource', 'Class']] AS ls
          UNWIND ls AS label UNWIND keys(n) AS k
          WITH label, k ORDER BY k
          RETURN label, collect(DISTINCT k) AS props ORDER BY label`),
    read(`MATCH (a)-[r]->(b)
          WHERE (NOT a:Resource OR a:Capability) AND (NOT b:Resource OR b:Capability)
          WITH [l IN labels(a) WHERE NOT l IN ['Equipment', 'Resource', 'Class']][0] AS f, type(r) AS t,
               [l IN labels(b) WHERE NOT l IN ['Equipment', 'Resource', 'Class']][0] AS to, keys(r) AS ks
          UNWIND (CASE WHEN ks = [] THEN [null] ELSE ks END) AS k
          WITH f, t, to, k ORDER BY k
          RETURN f, t, to, collect(DISTINCT k) AS props ORDER BY f, t, to`),
  ]);
  const lines = ["GRAPH SCHEMA (from the live database):", "Node labels and properties:"];
  for (const n of nodes) {
    const props = (n.props as string[]).filter((p) => !HIDDEN_PROPS.has(p));
    lines.push(`- ${n.label}: ${props.join(", ")}`);
  }
  lines.push("Relationship patterns:");
  for (const r of rels) {
    const props = (r.props as string[]).length ? ` {${(r.props as string[]).join(", ")}}` : "";
    lines.push(`- (:${r.f})-[:${r.t}${props}]->(:${r.to})`);
  }
  lines.push("Equipment nodes carry the label Equipment plus their level label (Enterprise, Site, Area, ProcessCell, Unit, EquipmentModule, ControlModule).");
  schemaCache = { text: lines.join("\n"), at: Date.now() };
  return schemaCache.text;
}
