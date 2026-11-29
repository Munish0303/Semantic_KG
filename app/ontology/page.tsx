"use client";

import { useEffect, useState } from "react";
import build from "@/lib/generated/build.json";
import { api, Cat, Code, ErrorNote, Explainer, Loading, PageHead, ResultTable, Section, Status, TechDetails, Term } from "@/components/ui";
import { GraphView, type GraphData } from "@/components/GraphView";
import { GRAPH_VIEWS } from "@/lib/graph-views";

interface OntClass {
  name: string; neo4jLabel: string | null; en: string | null; de: string | null; synEn: string[]; synDe: string[];
  definition: string | null; scopeNote: string | null; avoid: string[]; parent: string | null; isCapability: boolean;
  impactCategory: string | null; impactBoundary: boolean; timeProperty: string | null; reqParam: string | null;
  limitProp: string | null; comparison: string | null; inherited: string | null; instances: number;
  idProperty?: string | null; idExample?: string | null; idWrittenAs?: string | null; idRule?: string | null;
}
interface OntProperty { name: string; neo4jType: string; patterns: string[]; reading: string | null; impactDirection: string; domain: string | null; range: string | null }
interface OntScheme { name: string; en: string | null; de: string | null; appliesTo: string | null; concepts: { notation: string; en: string | null; de: string | null; synEn: string[]; synDe: string[]; definition: string | null; requires: string | null }[] }
interface Ontology { classes: OntClass[]; properties: OntProperty[]; schemes: OntScheme[]; contextChars: number }

/** "See it in the graph": preset queries drawn as nodes and relationships, the way Neo4j Browser shows them. */
function GraphTour() {
  const [view, setView] = useState(GRAPH_VIEWS[0].id);
  const [graphs, setGraphs] = useState<Record<string, GraphData>>({});
  const [err, setErr] = useState<Record<string, string>>({});
  const def = GRAPH_VIEWS.find((v) => v.id === view)!;

  useEffect(() => {
    if (graphs[view] || err[view]) return;
    api<GraphData>(`/api/ontology/graph?view=${view}`)
      .then((g) => setGraphs((x) => ({ ...x, [view]: g })))
      .catch((e) => setErr((x) => ({ ...x, [view]: e.message })));
  }, [view, graphs, err]);

  return (
    <>
      <Section title="See it in the graph" text={<>The dictionary is stored as ordinary nodes and relationships in the same Neo4j database as the plant data. These pictures are live query results, drawn the way Neo4j Browser draws them.</>} />
      <div className="card">
        <div className="tabs">
          {GRAPH_VIEWS.map((v) => <button key={v.id} className={view === v.id ? "on" : ""} onClick={() => setView(v.id)}>{v.tab}</button>)}
        </div>
        <h3 style={{ margin: "0 0 6px" }}>{def.title}</h3>
        <ul className="graph-notice">{def.notice.map((t, i) => <li key={i}>{t}</li>)}</ul>
        <ErrorNote error={err[view] ?? null} />
        {!graphs[view] && !err[view] && <Loading text="Running the query…" />}
        {graphs[view] && <GraphView key={view} data={graphs[view]} />}
        <details className="more" style={{ marginTop: 10 }}>
          <summary>The Cypher query (paste it into Neo4j Browser to get the same picture)</summary>
          <Code>{def.cypher}</Code>
        </details>
      </div>
    </>
  );
}

function Tree({ classes, parent, sel, onSel }: { classes: OntClass[]; parent: string; sel: string; onSel: (n: string) => void }) {
  const kids = classes.filter((c) => c.parent === parent);
  if (!kids.length) return null;
  return (
    <ul>
      {kids.map((c) => (
        <li key={c.name}>
          <button className={sel === c.name ? "on" : ""} onClick={() => onSel(c.name)}>
            {c.name}
            {c.de && <span className="muted small"> · {c.de}</span>}
            {c.instances > 0 && <span className="count">{c.instances}</span>}
          </button>
          <Tree classes={classes} parent={c.name} sel={sel} onSel={onSel} />
        </li>
      ))}
    </ul>
  );
}

export default function OntologyPage() {
  const [o, setO] = useState<Ontology | null>(null);
  const [sel, setSel] = useState("Unit");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api<Ontology>("/api/ontology").then(setO).catch((e) => setErr(e.message));
  }, []);

  const c = o?.classes.find((x) => x.name === sel);
  const props = o?.properties.filter((p) => c?.neo4jLabel && (p.patterns.join(" ").includes(`:${c.neo4jLabel})`) || p.patterns.join(" ").includes(`:${c.neo4jLabel}|`) || p.patterns.join(" ").includes(`|${c.neo4jLabel}`))) ?? [];

  return (
    <>
      <PageHead
        eyebrow="Behind all four steps" icon="dictionary"
        title="The plant dictionary (ontology)"
        lead={<>This page shows the dictionary itself: every kind of thing in the plant, its English and German names, what the codes mean, and the rules the other pages use.</>}
        right={<Status />}
      />

      <Explainer
        problem={<>Plant data uses many words for the same thing (Unit, Teilanlage, vessel) and cryptic codes (NFF, HIHI). An <Term k="ontology" /> writes down the meaning once, in a form that both people and software can read.</>}
        steps={[
          <><b>Kinds of thing</b>: click one in the tree on the left to see its definition, synonyms and links.</>,
          <><b>Links</b>: what each type of connection means, and whether a change spreads along it.</>,
          <><b>Codes</b>: what each coded value means, in English and German.</>,
        ]}
        outcome={<>It contains {build.labels.Class} kinds of thing, {build.labels.ObjectProperty} link types and {build.labels.Concept} codes, all stored in the same database as the plant data.</>}
      />
      <ErrorNote error={err} />
      <GraphTour />
      {!o ? <Loading /> : (
        <>
          <div className="side">
            <div className="card tree">
              <div className="card-head"><div><h2>Kinds of thing</h2><p>Indented = “is a kind of” the item above. Number = records of that kind in the plant.</p></div></div>
              <ul>
                <li>
                  <button className={sel === "PlantConcept" ? "on" : ""} onClick={() => setSel("PlantConcept")}>PlantConcept</button>
                  <Tree classes={o.classes} parent="PlantConcept" sel={sel} onSel={setSel} />
                </li>
              </ul>
            </div>
            <div className="stack">
              {c && (
                <div className="card">
                  <div className="card-head">
                    <div>
                      <h2>{c.name} {c.neo4jLabel && <span className="chip src mono">:{c.neo4jLabel}</span>} {c.impactCategory && <Cat c={c.impactCategory} />}</h2>
                      <p>{c.en}{c.de ? ` · German: ${c.de}` : ""}{c.parent ? ` · a kind of ${c.parent}` : ""}</p>
                    </div>
                    {c.instances > 0 && <span className="badge">{c.instances} in the plant</span>}
                  </div>
                  <p className="small" style={{ marginTop: 0 }}>{c.definition}</p>
                  <dl className="kv">
                    {(c.synEn.length > 0 || c.synDe.length > 0) && <><dt>Synonyms</dt><dd>{[...c.synEn, ...c.synDe].join(", ")}</dd></>}
                    {c.idProperty && <><dt>How IDs look</dt><dd>stored as <span className="mono">{c.idExample}</span> in <span className="mono">{c.idProperty}</span>; people write {c.idWrittenAs}</dd></>}
                    {c.idRule && <><dt>ID rule</dt><dd>{c.idRule}</dd></>}
                    {c.scopeNote && <><dt>Note</dt><dd>{c.scopeNote}</dd></>}
                    {c.avoid.length > 0 && <><dt>Don&apos;t call it</dt><dd>{c.avoid.join(", ")}</dd></>}
                    {c.impactBoundary && <><dt>Impact</dt><dd>change impact stops here (does not spread into this kind of thing)</dd></>}
                    {c.timeProperty && <><dt>Time property</dt><dd className="mono">{c.timeProperty}</dd></>}
                    {c.reqParam && <><dt>Machine check</dt><dd className="mono">sp_{c.reqParam} {c.comparison} PROVIDES.{c.limitProp}{c.inherited ? `  (inherited from ${c.inherited})` : ""}</dd></>}
                  </dl>
                  {props.length > 0 && (
                    <div className="cat-group">
                      <h3>How it links to other things</h3>
                      <div className="node-list">
                        {props.map((p) => <div key={p.neo4jType} className="n"><span className="mono small">{p.patterns.join("  |  ")}</span><span className="via">{p.reading} · change spreads: {p.impactDirection}</span></div>)}
                      </div>
                    </div>
                  )}
                </div>
              )}
              <TechDetails title="How the dictionary gets into the database (n10s)">
              <div>
                <div className="card-head"><div><h2>How n10s is used</h2><p>Neo4j {build.neo4j} · n10s {build.n10s} · built {build.builtAt.slice(0, 16).replace("T", " ")}</p></div></div>
                <ol className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
                  <li><code>n10s.graphconfig.init</code> in IGNORE mode: RDF local names become labels, properties and relationship types.</li>
                  <li><code>n10s.rdf.import.inline(plant.ttl)</code>: OWL classes, object properties and SKOS concepts become graph nodes.</li>
                  <li>Post-processing in Cypher: <code>:Capability</code> labels, inherited parameter rules, and <code>REQUIRES</code> edges derived from the PhaseType vocabulary.</li>
                  <li><code>n10s.inference.nodesLabelled / nodesInCategory</code>: queries by ontology class (results below).</li>
                  <li><code>n10s.validation.shacl.import + validate</code>: {build.shacl.constraints} constraints, {build.shacl.findings} findings, written back as <code>:Violation</code>.</li>
                  <li><code>n10s.rdf.export.cypher</code>: the data graph exported as RDF ({build.rdfExportTriples.toLocaleString()} triples).</li>
                  <li>The finished graph is copied to Neo4j Aura, where n10s is not available. The app uses plain Cypher over the imported ontology nodes.</li>
                </ol>
                <div className="row" style={{ marginTop: 10 }}>
                  <a className="btn small" href="/ontology/plant.ttl" download>plant.ttl (ontology)</a>
                  <a className="btn small" href="/ontology/shapes.ttl" download>shapes.ttl (SHACL)</a>
                  <a className="btn small" href="/ontology/plant-graph.ttl" download>plant-graph.ttl (RDF export)</a>
                </div>
              </div>
              </TechDetails>
            </div>
          </div>

          <div style={{ marginTop: 16 }}><TechDetails title="n10s inference checks (from the build)">
          <div className="stack">
            <p>Queries by ontology class: the data has no <code>ProceduralElement</code> or <code>MixingCapability</code> label, but n10s follows <code>subClassOf</code>.</p>
            <div className="grid cols-2">
              {build.inference.map((i) => (
                <div key={i.title}>
                  <div className="small" style={{ fontWeight: 600, marginBottom: 6 }}>{i.title}</div>
                  <ResultTable rows={i.rows as Record<string, unknown>[]} />
                  <details className="more"><summary>Cypher</summary><Code>{i.cypher}</Code></details>
                </div>
              ))}
            </div>
          </div>
          </TechDetails></div>

          <Section title="Links between things" text={<>What each connection type means. <b>Change spreads</b> tells the Change impact page which way to follow it: <i>forward</i> = a change to the first item affects the second, <i>reverse</i> = the other way round.</>} />
          <div className="card stack">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Link</th><th>Between</th><th>Meaning</th><th>Change spreads</th></tr></thead>
                <tbody>{o.properties.map((p) => <tr key={p.neo4jType}><td className="mono">{p.neo4jType}</td><td className="mono small">{p.patterns.join(" | ")}</td><td className="small">{p.reading}</td><td><span className="chip src">{p.impactDirection}</span></td></tr>)}</tbody>
              </table>
            </div>
          </div>

          <Section title="What the codes mean" text={<>Coded values in the data, translated. This is how the AI knows that “inspections that found nothing” means <span className="mono">failureCode = NFF</span>. (Standard: <Term k="SKOS" />.)</>} />
          <div className="card stack">
            <div className="grid cols-2">
              {o.schemes.map((s) => (
                <div key={s.name}>
                  <div className="small" style={{ fontWeight: 600 }}>{s.en} <span className="muted">· {s.de} · <span className="mono">{s.appliesTo}</span></span></div>
                  <table className="table">
                    <tbody>{s.concepts.map((k) => <tr key={k.notation}><td className="mono">{k.notation}</td><td className="small">{k.en} / {k.de}{k.synEn.length + k.synDe.length ? <span className="muted"> · {[...k.synEn, ...k.synDe].join(", ")}</span> : null}{k.requires ? <span className="muted"> → {k.requires}</span> : null}</td></tr>)}</tbody>
                  </table>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </>
  );
}
