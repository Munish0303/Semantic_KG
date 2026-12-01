# Plant Semantic Layer: an ontology layer for AI on an ISA-88 knowledge graph

**Neo4j + n10s (neosemantics) + OWL / SKOS / SHACL + Groq, deployable on Vercel.**

A knowledge graph stores a batch plant: equipment, recipes, batches, devices and maintenance. The **ontology layer** on top
says what the data *means*: the words engineers use (English and German ISA-88 terms), how relationships read, what codes
stand for, which equipment can do what, how a change spreads, and what valid data looks like. n10s imports this layer into
the **same** Neo4j database, where it grounds the LLM, drives the analyses and guards the data.

> All plant data is **simulated**. The base graph is the unchanged ISA-88 graph of the earlier prototype
> (`D:\2nd-int`, 30 batches B-0391..B-0420, 267 nodes, 880 relationships, the TT-101 drift story). The live OPC UA / MQTT
> path is out of scope here.

## The four use cases

| Page | What it shows | Ontology features used |
|---|---|---|
| **Ask the graph** | English or German question → read-only Cypher → table, with a **benchmark** of schema-only prompts vs ontology prompts (25 questions, gold queries) | class definitions, DE/EN labels + synonyms, relationship readings, SKOS code meanings, capability taxonomy |
| **Data quality** | n10s SHACL validation results stored as `(:Violation)-[:FOCUS_NODE]->(node)`, Cypher rules for cross-node checks, Groq explanations, and a **change gate**: Groq drafts master-data changes from an e-mail, then the same shapes validate them before anything is written | SHACL shapes, lifecycle vocabulary, capability parameter rules |
| **Change impact** | Free-text change request → Groq links it to a node → **deterministic traversal** collects affected design objects, hardware, documents, roles, open findings and production history → Groq writes the report | `p:impactDirection` per relationship type, `p:impactBoundary`, `p:impactCategory`, time windows from `p:validFromProperty` / `p:timeProperty` |
| **Capabilities** | Which unit can run each unit procedure? Can a new product idea (free text) run anywhere? | `rdfs:subClassOf` subsumption (HighShearMixing ⊑ Agitation ⊑ Mixing), parameter rules annotated on capability classes, PhaseType → capability mapping |

The **Ontology** page shows the class tree, relationships, vocabularies, the n10s inference results and downloads
(`plant.ttl`, `shapes.ttl`, RDF export).

## Architecture

```
data/graph.json  (base ISA-88 graph)  ┐
data/extensions.json (roles, docs,    ├─► pipeline/build.py ──► Neo4j 5 + n10s (Docker, build time)
 device models, capabilities, BOM)    │     n10s.rdf.import (ontology → nodes)
ontology/plant.ttl  (OWL + SKOS)      │     n10s.inference.nodesInCategory / nodesLabelled
ontology/shapes.ttl (SHACL)           │     n10s.validation.shacl.validate → (:Violation) nodes
ontology/rules.json (Cypher rules)    ┘     n10s.rdf.export → export/plant-graph.ttl
                                                     │  --push
                                                     ▼
                                           Neo4j Aura (data + ontology + findings)
                                                     │  read-only Cypher
                                                     ▼
                                Next.js on Vercel ── Groq (gpt-oss-120b)    
```

n10s is **not available on Neo4j Aura**. All semantic processing therefore runs at build time on a local Neo4j with n10s.
The result is a plain property graph in which the ontology is ordinary nodes (`:Class`, `:ObjectProperty`, `:Concept`,
`:Capability`, linked by `subClassOf`, `domain`, `range`, `inScheme`). The app reads them with plain Cypher at runtime.

### Graph model

Unchanged from the base graph: 19 labels (Enterprise … ControlModule, Tag, MasterRecipe … Phase, Batch, PhaseRun,
Material, MaterialLot, Alarm, PhysicalDevice, WorkOrder) and 23 relationship types.

Added:

| Label | Purpose |
|---|---|
| `Role` | organisational role responsible for objects (`RESPONSIBLE_FOR`) |
| `Document` | P&ID, SOP, calibration procedure, alarm response, HAZOP (`DESCRIBES`) |
| `DeviceModel` | product type with measuring range, calibration interval, lifecycle (`(:PhysicalDevice)-[:OF_MODEL]->`) |
| `Capability` | the capability classes of the ontology; `(:EquipmentModule)-[:PROVIDES {limits}]->`, `(:Phase)-[:REQUIRES]->` |
| `Violation` | SHACL / rule findings (`FOCUS_NODE`) |
| *(ontology)* `Resource`, `Class`, `ObjectProperty`, `Concept`, `ConceptScheme` | imported by n10s |

Relationship `(:Phase)-[:USES_MATERIAL {qtyKg}]->(:Material)` adds a bill of materials, derived from the batch history.
Every data node has a `uri`, which n10s needs for validation results and RDF export.

### Benchmark result (25 questions, temperature 0, same few-shot examples, run 2026-12-01)

| Model (Groq) | Schema only | + Ontology layer |
|---|---|---|
| openai/gpt-oss-120b | 7 / 25 | **23 / 25** |

Schema-only fails on ids (`'TT-101'` vs `TT101`), codes (`NFF`, `HIHI`), German ISA-88 terms and capability subsumption.
The 2 ontology-mode misses: one scoping bug (`WITH` drops a bound node) and one answer given as names instead of ids. Caveat: the baseline schema has no sample values; a baseline
with sample values would close part of the id gap. Results are not tuned after the fact.

### Findings in the simulated data

SHACL (n10s) reports 9 findings: 6 control modules without a registered serial-numbered device (valves and motors: asset
register gap), and 3 work orders where `alarmRef` holds an empty string instead of being absent (CSV import artefact).
Rule R1 finds the discontinued TX-200 model (the one that drifted at TT-101) still installed at TT-301.

## Run locally

Requirements: Docker, Python 3.11+ (`pip install neo4j rdflib`), Node 20+.

```bash
docker compose up -d                 # Neo4j 5.26 + n10s + APOC, browser http://localhost:7476 (neo4j / semantic-layer)
python pipeline/build.py             # builds and validates the graph (~15 s), writes lib/generated/*.json
cp .env.example .env.local           # add GROQ_API_KEY (free: https://console.groq.com/keys)
npm install
npm run dev                          # http://localhost:3000
npm run benchmark                    # optional: schema vs ontology benchmark → lib/generated/benchmark.json
```

## Deploy (Vercel + Neo4j Aura Free)

1. Create a free instance at <https://console.neo4j.io> and note the URI and password.
2. Put `AURA_URI`, `AURA_USERNAME`, `AURA_PASSWORD` into `.env.local` and run `python pipeline/build.py --push`.
   This copies all nodes and relationships (data, ontology, findings) to Aura and checks the counts.
3. On Vercel, import the repository (framework Next.js) and set the environment variables
   `GROQ_API_KEY`, `NEO4J_URI` (= the Aura URI), `NEO4J_USERNAME`, `NEO4J_PASSWORD`.

The generated files in `lib/generated/` and `public/ontology/` are committed, so Vercel only runs `next build`.

## Safety

- Model-written Cypher: a keyword check rejects write clauses and `CALL`, the query runs in a Neo4j **READ** transaction with a 15 s timeout, and the query is always shown.
- The app never writes to the graph. Fix suggestions and change proposals are shown as Cypher text for a human to approve.
- Impact reports are generated from a traversal the server re-runs itself, and the prompt allows only the listed objects.

## Project layout

```
ontology/plant.ttl        OWL classes, object properties, SKOS vocabularies, capability taxonomy, impact annotations
ontology/shapes.ttl       SHACL shapes (n10s, IGNORE mode: neo4j://graph.schema# namespace)
ontology/rules.json       Cypher rules for cross-node checks (SHACL core can't compare across nodes)
pipeline/build.py         build + validate + export + push
lib/ontology.ts           reads the ontology from the graph; builds the LLM context
lib/nl2cypher.ts          text-to-Cypher with guard and repair loop
lib/impact.ts             ontology-driven impact traversal
lib/capability.ts         subsumption + parameter-rule matching
lib/quality.ts            findings, rules, explanations, SHACL change gate
scripts/benchmark.mjs     schema-only vs ontology benchmark
```
