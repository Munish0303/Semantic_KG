/**
 * Preset graph pictures for "See it in the graph" on the dictionary page. The API route runs only these queries
 * (by id), so no Cypher from the browser ever reaches the database. Each query can be pasted into Neo4j Browser
 * as is: a `virtual` column just shows up there as a list of maps.
 */
export interface GraphViewDef {
  id: string;
  tab: string;
  title: string;
  notice: string[];
  cypher: string;
}

export const GRAPH_VIEWS: GraphViewDef[] = [
  {
    id: "entry",
    tab: "1 · A dictionary entry",
    title: "What “Unit” means, and the Units in the plant",
    notice: [
      "Green = dictionary nodes that n10s imported from plant.ttl. The class Unit carries the German name “Teilanlage”, the synonyms and the id rule as properties (click it).",
      "rdfs:subClassOf became a real subClassOf relationship: Unit → Equipment → …",
      "Blue = plant data. There is no stored edge between a data :Unit and the class Unit. The dashed line is how the app joins them: the node's label equals the class's neo4jLabel.",
    ],
    cypher: `MATCH p = (c:Class {name: 'Unit'})-[:subClassOf*]->(:Class)
WITH c, collect(p) AS tree
MATCH (u:Unit)
WITH c, tree, collect(u) AS units
RETURN tree, units,
       [u IN units | {from: u, to: c, type: 'label = neo4jLabel'}] AS virtual`,
  },
  {
    id: "codes",
    tab: "2 · Codes",
    title: "What failure codes mean (SKOS)",
    notice: [
      "Yellow = SKOS concepts, each linked to its code list (orange) by inScheme. Click NFF: “No fault found” / “Kein Fehler gefunden”, synonyms “false alarm”, “ohne Befund”.",
      "A work order only stores the text failureCode: 'NFF'. The dashed lines are value matches made by the app, not stored edges.",
      "This is how the AI turns “inspections that found nothing” into failureCode = 'NFF'.",
    ],
    cypher: `MATCH (s:ConceptScheme {name: 'FailureCode'})<-[r:inScheme]-(c:Concept)
OPTIONAL MATCH (w:WorkOrder {failureCode: c.notation})
RETURN s, r, c, w,
       CASE WHEN w IS NULL THEN [] ELSE [{from: w, to: c, type: 'failureCode = notation'}] END AS virtual`,
  },
  {
    id: "link",
    tab: "3 · A link type",
    title: "What the CONTAINS relationship means",
    notice: [
      "Purple = an ObjectProperty node: the dictionary entry for the relationship type CONTAINS. Click it: German “enthält”, how to read it, and impactDirection (which way a change spreads).",
      "Its domain and range edges point to the class Equipment: CONTAINS goes from equipment to equipment.",
      "Blue = real CONTAINS edges in the data (Reactor R-101 and its equipment modules). They carry no meaning themselves; the meaning lives in the purple node, matched by type name = neo4jType.",
    ],
    cypher: `MATCH (o:ObjectProperty {neo4jType: 'CONTAINS'})-[r:domain|range]->(e:Class)
OPTIONAL MATCH p = (:Unit {id: 'R101'})-[:CONTAINS]->(:EquipmentModule)
RETURN o, r, e, collect(p) AS sample`,
  },
  {
    id: "capabilities",
    tab: "4 · Capabilities",
    title: "Who can do what: the one place data and dictionary are wired together",
    notice: [
      "Here the build added real edges: (:EquipmentModule)-[:PROVIDES]->(:Capability). Capabilities are dictionary classes, so they sit in the subClassOf tree.",
      "“Who can mix?” = follow PROVIDES, then subClassOf* up to MixingCapability. M-201's high-shear mixer counts (HighShearMixing → Agitation → Mixing).",
      "“Who can homogenise?” stops at HighShearMixing, so R-101's plain agitator does not qualify. No machine has the word “mixing” on it: the answer comes from the tree.",
    ],
    cypher: `MATCH p = (:EquipmentModule)-[:PROVIDES]->(:Capability)
          -[:subClassOf*0..]->(:Capability {name: 'ProcessCapability'})
RETURN p`,
  },
  {
    id: "requires",
    tab: "5 · Derived edges",
    title: "REQUIRES edges, derived from a code list",
    notice: [
      "The data only had a type code on each phase, e.g. Phase.type = 'AGITATE' (dashed: matched to its PhaseType concept by value).",
      "The concept says what that type needs, e.g. AGITATE requiresCapability → Agitation. From that, the build created the solid REQUIRES edge from each phase to the capability.",
      "So the dictionary did not just describe the data: it produced new edges the Capabilities page uses.",
    ],
    cypher: `MATCH (ph:Phase)-[r:REQUIRES]->(cap:Capability)
MATCH (pt:Concept {notation: ph.type})-[i:inScheme]->(s:ConceptScheme {name: 'PhaseType'})
OPTIONAL MATCH (pt)-[rc:requiresCapability]->(cap)
RETURN ph, r, cap, pt, i, s, rc, [{from: ph, to: pt, type: 'type = notation'}] AS virtual`,
  },
  {
    id: "violations",
    tab: "6 · Validation results",
    title: "SHACL findings, written back as nodes",
    notice: [
      "Red = :Violation nodes. n10s.validation.shacl.validate() checked the data against shapes.ttl at build time, and each finding was stored with a FOCUS_NODE edge to the record it is about.",
      "Click a red node for the rule, severity and message. The Data quality and Change impact pages read these nodes.",
    ],
    cypher: `MATCH (v:Violation)-[f:FOCUS_NODE]->(n)
RETURN v, f, n LIMIT 20`,
  },
];
