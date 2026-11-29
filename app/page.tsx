import Link from "next/link";
import build from "@/lib/generated/build.json";
import bench from "@/lib/generated/benchmark.json";
import { GLOSSARY } from "@/lib/glossary";
import { Icon } from "@/components/ui";
import { GLOSS_META, GlossIcon, UC_ART } from "@/components/HomeArt";

const USE_CASES = [
  {
    href: "/ask", title: "Ask questions", cta: "Ask a question", tag: "AI + dictionary", n: "01", icon: "ask",
    q: "Can I ask the plant database a question in plain English or German?",
    you: "Pick a question like “Welche Teilanlagen gehören zu PC01?” or type your own.",
    get: "The AI's database query and the answer, shown twice: once without the dictionary and once with it. You can see the version without it fail on German words and codes.",
  },
  {
    href: "/impact", title: "Change impact", cta: "Analyse a change", tag: "graph traversal", n: "02", icon: "impact",
    q: "If I replace this sensor, what else is affected?",
    you: "Describe a change: “Replace all TX-200 transmitters”, “R-101 goes into overhaul”.",
    get: "Every recipe, document, person and past batch connected to it, as a map, a list and a written change report.",
  },
  {
    href: "/quality", title: "Data checks", cta: "See the data problems", tag: "rules + AI", n: "03", icon: "quality",
    q: "Where is our plant data wrong or incomplete?",
    you: "Look at the problems the rules found, ask the AI to explain one, or paste an engineer's request for a new sensor.",
    get: "Each problem in plain words with an owner and a suggested fix. AI-written changes are blocked until they pass the same rules.",
  },
  {
    href: "/capability", title: "Which machine?", cta: "Match recipes to machines", tag: "capability matching", n: "04", icon: "capability",
    q: "Which machine can make this product, and is there a backup?",
    you: "Read the recipe × machine table, or type a new recipe idea (“heat to 70 °C, homogenise at 350 rpm…”).",
    get: "For every machine: can it do each step? If not, which step fails and why (too hot, wrong mixer type…).",
  },
];

function HeroArt() {
  return (
    <svg viewBox="0 0 420 320" className="hero-art" role="img" aria-label="A plant graph with dictionary labels attached">
      <defs>
        <linearGradient id="hg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--c-price)" />
        </linearGradient>
      </defs>
      {/* edges */}
      <g className="ha-edges">
        <path d="M110 70 L210 150" /><path d="M210 150 L320 90" /><path d="M210 150 L190 255" />
        <path d="M320 90 L360 205" /><path d="M190 255 L360 205" /><path d="M110 70 L60 180" />
      </g>
      <g className="ha-flow">
        <path d="M110 70 L210 150" /><path d="M210 150 L320 90" /><path d="M320 90 L360 205" />
      </g>
      {/* nodes */}
      <g className="ha-node"><circle cx="110" cy="70" r="26" /><text x="110" y="74">PC01</text></g>
      <g className="ha-node main"><circle cx="210" cy="150" r="34" /><text x="210" y="154">R101</text></g>
      <g className="ha-node"><circle cx="320" cy="90" r="26" /><text x="320" y="94">TT101</text></g>
      <g className="ha-node hot"><circle cx="360" cy="205" r="24" /><text x="360" y="209">TX-200</text></g>
      <g className="ha-node"><circle cx="190" cy="255" r="24" /><text x="190" y="259">B-0412</text></g>
      <g className="ha-node"><circle cx="60" cy="180" r="22" /><text x="60" y="184">MR-CB</text></g>
      {/* dictionary tags */}
      <g className="ha-tag t1"><rect x="148" y="194" width="132" height="24" rx="12" /><text x="214" y="210">“R-101” = Teilanlage</text></g>
      <g className="ha-tag t2"><rect x="250" y="250" width="150" height="24" rx="12" /><text x="325" y="266">DRIFT = reads wrong</text></g>
      <g className="ha-tag t3"><rect x="8" y="118" width="120" height="24" rx="12" /><text x="68" y="134">Citrus Base recipe</text></g>
    </svg>
  );
}

const HOME_TERMS = ["knowledge graph", "ontology", "ISA-88", "unit", "phase", "batch", "capability", "Cypher", "SHACL", "LLM"];

function Architecture() {
  return (
    <svg viewBox="0 0 980 250" role="img" aria-label="Architecture">
      <defs>
        <marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--faint)" />
        </marker>
      </defs>
      <rect className="box" x="10" y="20" width="200" height="92" rx="10" />
      <text x="24" y="44" fontWeight="650" fontSize="14">Plant data (simulated)</text>
      <text x="24" y="64" className="muted-t" fontSize="12">ISA-88 graph: 267 nodes, 880 rels</text>
      <text x="24" y="82" className="muted-t" fontSize="12">+ roles, documents, device models,</text>
      <text x="24" y="98" className="muted-t" fontSize="12">capabilities, bill of materials</text>

      <rect className="box" x="10" y="140" width="200" height="92" rx="10" />
      <text x="24" y="164" fontWeight="650" fontSize="14">Ontology (Turtle)</text>
      <text x="24" y="184" className="muted-t" fontSize="12">OWL classes + properties</text>
      <text x="24" y="202" className="muted-t" fontSize="12">SKOS vocabularies (EN/DE)</text>
      <text x="24" y="220" className="muted-t" fontSize="12">SHACL shapes + Cypher rules</text>

      <rect className="box acc" x="270" y="60" width="230" height="132" rx="10" />
      <text x="286" y="86" fontWeight="650" fontSize="14">Build: Neo4j 5 + n10s</text>
      <text x="286" y="108" className="muted-t" fontSize="12">rdf.import → ontology as nodes</text>
      <text x="286" y="126" className="muted-t" fontSize="12">inference.nodesInCategory</text>
      <text x="286" y="144" className="muted-t" fontSize="12">validation.shacl.validate</text>
      <text x="286" y="162" className="muted-t" fontSize="12">→ (:Violation) nodes, RDF export</text>
      <text x="286" y="180" className="muted-t" fontSize="12">pipeline/build.py (Docker)</text>

      <rect className="box" x="560" y="80" width="160" height="92" rx="10" />
      <text x="576" y="106" fontWeight="650" fontSize="14">Neo4j Aura</text>
      <text x="576" y="126" className="muted-t" fontSize="12">data + ontology</text>
      <text x="576" y="144" className="muted-t" fontSize="12">+ findings, one graph</text>
      <text x="576" y="162" className="muted-t" fontSize="12">(read-only for the app)</text>

      <rect className="box acc" x="780" y="20" width="190" height="212" rx="10" />
      <text x="796" y="44" fontWeight="650" fontSize="14">Next.js on Vercel</text>
      <text x="796" y="66" className="muted-t" fontSize="12">Groq (gpt-oss):</text>
      <text x="808" y="84" className="muted-t" fontSize="12">· NL → Cypher</text>
      <text x="808" y="102" className="muted-t" fontSize="12">· entity linking</text>
      <text x="808" y="120" className="muted-t" fontSize="12">· reports, explanations</text>
      <text x="808" y="138" className="muted-t" fontSize="12">· recipe → capabilities</text>
      <text x="796" y="162" className="muted-t" fontSize="12">Deterministic:</text>
      <text x="808" y="180" className="muted-t" fontSize="12">· impact traversal</text>
      <text x="808" y="198" className="muted-t" fontSize="12">· capability matching</text>
      <text x="808" y="216" className="muted-t" fontSize="12">· SHACL change gate</text>

      <path className="line" d="M210 66 C240 66 240 110 268 110" markerEnd="url(#ah)" />
      <path className="line" d="M210 186 C240 186 240 150 268 150" markerEnd="url(#ah)" />
      <path className="line" d="M500 126 L558 126" markerEnd="url(#ah)" />
      <text x="508" y="118" className="muted-t" fontSize="11">--push</text>
      <path className="line" d="M720 126 L778 126" markerEnd="url(#ah)" />
      <text x="728" y="118" className="muted-t" fontSize="11">Cypher</text>
    </svg>
  );
}

export default function Home() {
  const runs = (bench as { runs: { model: string; mode: string; correct: number; total: number }[] }).runs;
  const best = (mode: string) => runs.filter((r) => r.mode === mode).sort((a, b) => b.correct - a.correct)[0];
  const o = best("ontology");
  const s = best("schema");
  return (
    <>
      <section className="hero-wrap">
      <div className="hero">
        <p className="eyebrow">A demo with a simulated fragrance plant</p>
        <h1>Teaching an AI what plant data means</h1>
        <p>
          A plant's data (reactors, sensors, recipes, batches, maintenance) sits in a database. An AI can query it, but it doesn't know
          that <b>“Teilanlage”</b> means a <b>unit</b>, that failure code <b>NFF</b> means <b>“no fault found”</b>, or that a high-shear mixer can also
          just stir. So it gives wrong answers.
        </p>
        <p>
          This app adds a <b>dictionary of the plant</b> (an <i>ontology</i>) to the same database and shows four practical things the AI can
          do with it that it couldn't do before.
        </p>
        <div className="hero-cta">
          <Link href="/ask" className="btn primary">Start with step 1: ask a question →</Link>
          <a href="#how" className="btn">How it works</a>
        </div>
      </div>
      <HeroArt />
      </section>

      <div className="two-up" id="how">
        <div className="card">
          <span className="eyebrow">The database = the facts</span>
          <h3>Knowledge graph</h3>
          <p>Things are stored as boxes, and the links between them as arrows. For example:</p>
          <div className="chain">
            <span className="node">Process cell<small>PC01</small></span><span className="arr">→</span>
            <span className="node">Reactor<small>R-101</small></span><span className="arr">→</span>
            <span className="node">Temp. sensor<small>TT-101</small></span><span className="arr">→</span>
            <span className="node hot">Device<small>TX-200, drifted</small></span>
          </div>
          <ul className="ex-list icons">
            <li>30 batches of 2 recipes (Citrus Base, Lemon Compound) on 3 machines</li>
            <li>Sensors, devices, alarms, maintenance work orders, material lots</li>
            <li>Built-in story: the TX-200 transmitter at TT-101 drifted, so some batches were controlled on a wrong temperature reading</li>
          </ul>
        </div>
        <div className="plus" aria-hidden>+</div>
        <div className="card">
          <span className="eyebrow">The dictionary = the meaning</span>
          <h3>Ontology</h3>
          <p>A file that says what the data <i>means</i>. It is loaded into the same database, and the AI and the rules read it from there.</p>
          <ul className="ex-list icons">
            <li><b>Words:</b> Unit = <span className="mono">Teilanlage</span>, Agitate = <span className="mono">Rühren</span>, plus synonyms</li>
            <li><b>Codes:</b> <span className="mono">NFF</span> = no fault found, <span className="mono">DRIFT</span> = reads systematically wrong</li>
            <li><b>Abilities:</b> HighShearMixing is a kind of Mixing; Heating needs setpoint ≤ max temp</li>
            <li><b>Rules:</b> every sensor tag needs a unit; every device needs a serial number</li>
            <li><b>Impact:</b> if a device changes, its recipes and documents are affected</li>
          </ul>
        </div>
      </div>

      <div className="section-head" style={{ marginTop: 34 }}>
        <div>
          <h2>Four things you can try</h2>
          <p>Each page starts with a short “how this works” strip. Words with a dotted underline show a definition when you hover over them.</p>
        </div>
      </div>
      <div className="uc2-grid">
        {USE_CASES.map((u) => (
          <Link key={u.href} href={u.href} className={`card uc2 uc-${u.icon}`}>
            <div className="uc-hero">
              <span className="uc-step">STEP {u.n}</span>
              {UC_ART[u.icon]()}
            </div>
            <div className="uc-body">
              <div className="uc2-top">
                <span className="uc2-icon"><Icon name={u.icon} size={20} /></span>
                <div>
                  <h3 className="uc-title">{u.title}</h3>
                  <span className="uc-tag">{u.tag}</span>
                </div>
              </div>
              <p className="q">{u.q}</p>
              <div className="uc-rows">
                <div className="uc-row"><span className="uc-ico do">→</span><div><b>You do</b><p>{u.you}</p></div></div>
                <div className="uc-row"><span className="uc-ico get">✓</span><div><b>You get</b><p>{u.get}</p></div></div>
              </div>
              <span className="go">{u.cta} <span aria-hidden>→</span></span>
            </div>
          </Link>
        ))}
      </div>

      <div className="section-head" style={{ marginTop: 34 }}>
        <div><h2>Does the dictionary actually help?</h2></div>
      </div>
      <div className="grid kpis">
        <div className="card kpi bench-kpi">
          <div className="label">Test questions answered correctly{o ? ` (${o.model.split("/").pop()})` : ""}</div>
          {o && s ? (
            <div className="duel">
              <div><span>With dictionary</span><div className="duel-track"><i className="on" style={{ width: `${(100 * o.correct) / o.total}%` }} /></div><b>{o.correct}/{o.total}</b></div>
              <div><span>Without</span><div className="duel-track"><i style={{ width: `${(100 * s.correct) / s.total}%` }} /></div><b>{s.correct}/{s.total}</b></div>
            </div>
          ) : <div className="value">–</div>}
        </div>
        <div className="card kpi">
          <div className="label">Data problems found</div>
          <div className="value">{build.findings.length}</div>
          <div className="hint">by {build.shacl.constraints} automatic data rules</div>
        </div>
        <div className="card kpi">
          <div className="label">Terms in the dictionary</div>
          <div className="value">{build.labels.Class + build.labels.Concept}</div>
          <div className="hint">{build.labels.Class} kinds of thing + {build.labels.Concept} codes, in English & German</div>
        </div>
        <div className="card kpi">
          <div className="label">Plant records</div>
          <div className="value">{build.base.nodes + (build.labels.Role ?? 0) + (build.labels.Document ?? 0) + (build.labels.DeviceModel ?? 0)}</div>
          <div className="hint">all simulated</div>
        </div>
      </div>

      <div className="section-head" style={{ marginTop: 34 }}>
        <div><h2>Glossary</h2><p>The terms you&apos;ll see in the app, in plain words.</p></div>
      </div>
      <div className="gloss-grid">
        {HOME_TERMS.map((t) => {
          const m = GLOSS_META[t];
          return (
            <div key={t} className={`card gloss-card g-${m?.group.toLowerCase() ?? "data"}`}>
              <div className="gloss-head">
                <span className="gloss-icon">{m && <GlossIcon name={m.icon} />}</span>
                <div>
                  <h3>{t[0].toUpperCase() + t.slice(1)}</h3>
                  <span className="gloss-group">{m?.group}</span>
                </div>
              </div>
              <p>{GLOSSARY[t]}</p>
            </div>
          );
        })}
      </div>

      <details className="tech" style={{ marginTop: 16 }}>
        <summary>For engineers: architecture, standards, what's new</summary>
        <div className="tech-body">
          <div className="arch" style={{ margin: "6px 0 14px" }}>
            <p>n10s does the semantic work at build time. The app only reads the graph. The LLM translates and writes; graph traversals and rules make the decisions.</p>
            <Architecture />
          </div>
          <p><b>One source of meaning.</b> The same <code>plant.ttl</code> feeds the LLM context, the impact rules, the capability rules and the validation. Change a definition and every feature follows.</p>
          <p><b>Machine-checkable.</b> SHACL turns &quot;what valid data looks like&quot; into constraints that n10s runs. AI output goes through the same gate as human input.</p>
          <p><b>Standards.</b> OWL, SKOS and SHACL are W3C standards. The graph exports as RDF (<code>n10s.rdf.export</code>) and can be aligned with ISA-95, VDI 3682 or capability/skill models.</p>
          <p><b>Unchanged base:</b> all 19 labels and 23 relationship types of the ISA-88 graph (30 batches, the TT-101 drift story). <b>Added:</b> <code>Role</code>, <code>Document</code>, <code>DeviceModel</code>, <code>Capability</code>, <code>Violation</code>, and <code>RESPONSIBLE_FOR</code>, <code>DESCRIBES</code>, <code>OF_MODEL</code>, <code>USES_MATERIAL</code>, <code>PROVIDES</code>, <code>REQUIRES</code>, <code>FOCUS_NODE</code>. Every data node got a <code>uri</code>.</p>
          <p><b>Not in scope:</b> live OPC UA / MQTT data. Raw process values stay in the time-series store.</p>
        </div>
      </details>
    </>
  );
}
