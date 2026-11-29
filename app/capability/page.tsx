"use client";

import { useEffect, useState } from "react";
import { api, Code, ErrorNote, Explainer, Loading, PageHead, Section, Status, TechDetails, Term } from "@/components/ui";

interface StepCheck { step: string; name: string; capability: string; value: number | null; param: string | null; ok: boolean; by: string | null; reason: string }
interface UnitFit { unit: string; checks: StepCheck[]; gaps: number }
interface MatrixRow { recipe: string; recipeName: string; up: string; upName: string; homeUnit: string; fits: UnitFit[] }
interface Provision { unit: string; em: string; capability: string; limits: Record<string, number> }
interface Matrix { rows: MatrixRow[]; units: string[]; provisions: Provision[]; cypher: { provisions: string; requirements: string } }
interface Draft { steps: { id: string; step: string; capability: string; value: number | null; matchedTerm?: string }[]; unmapped: string[]; fits: UnitFit[]; model: string }

const DRAFTS = [
  "Orange terpene emulsion: charge 600 kg, heat to 70 °C, hold for 30 min, homogenise at 350 rpm, then cool to 25 °C.",
  "Vanilla blend: dose 400 kg of components and stir gently at 100 rpm, no heating.",
  "Mint concentrate: 0,9 t einwiegen, auf 95 °C aufheizen, 60 min halten, rühren mit 140 U/min, auf 20 °C abkühlen, in Tank umpumpen.",
];

function Checks({ checks }: { checks: StepCheck[] }) {
  return (
    <div className="check-list">
      {checks.map((c) => (
        <div key={c.step} className="c">
          <span className={c.ok ? "ok-t" : "no-t"}>{c.ok ? "✓" : "✗"}</span>
          <span className="small"><span className="mono">{c.step}</span> {c.name}<br /><span className="muted">{c.capability}{c.value != null ? ` · ${c.value} ${c.param ?? ""}` : ""}</span></span>
          <span className="small">{c.reason}</span>
        </div>
      ))}
    </div>
  );
}

export default function CapabilityPage() {
  const [m, setM] = useState<Matrix | null>(null);
  const [sel, setSel] = useState<{ up: string; unit: string } | null>(null);
  const [text, setText] = useState(DRAFTS[0]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api<Matrix>("/api/capability").then(setM).catch((e) => setErr(e.message));
  }, []);

  const run = async (t = text) => {
    setBusy(true);
    setErr(null);
    setDraft(null);
    try {
      setDraft(await api<Draft>("/api/capability/draft", { body: { text: t } }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const selRow = m?.rows.find((r) => r.up === sel?.up);
  const selFit = selRow?.fits.find((f) => f.unit === sel?.unit);
  const single = m ? m.rows.filter((r) => r.fits.filter((f) => f.gaps === 0).length === 1) : [];

  return (
    <>
      <PageHead
        eyebrow="Step 4 of 4" icon="capability"
        title="Which machine can make this product?"
        lead={<>For every recipe and every machine, the app checks whether the machine can do each step: hot enough, the right kind of mixer, big enough.</>}
        right={<Status />}
      />

      <Explainer
        problem={<>When a reactor breaks down, or a new product is planned, someone has to work out which other machine could make it. That knowledge usually sits in experienced engineers&apos; heads.</>}
        steps={[
          <>Each recipe step needs an ability (a <Term k="capability" />), e.g. <i>Heating to 85 °C</i> or <i>Homogenising</i>.</>,
          <>Each machine has abilities with limits, e.g. reactor R101: heating up to 150 °C.</>,
          <>The dictionary knows which abilities include others. A high-shear mixer can also stir, but a plain stirrer can&apos;t homogenise.</>,
          <>Result: ✓ if a machine can do every step, otherwise the steps it fails and why.</>,
        ]}
      />
      <ErrorNote error={err} />

      <Section n={1} title="Existing recipes × machines" text={<>Each row is one part of a recipe (a <Term k="unit procedure" />). Each column is a machine (a <Term k="unit" />). <span className="pass">✓</span> means the machine can do every step. <b>Blue outline</b> marks the machine the recipe was designed for. <b>Click any cell</b> to see why.</>} />
      <div className="card stack">
        {!m ? <Loading /> : (
          <>
            <div className="table-wrap">
              <table className="table matrix">
                <thead><tr><th>Recipe</th><th>Recipe part</th>{m.units.map((u) => <th key={u} className="num" style={{ textAlign: "center" }}>{u}</th>)}</tr></thead>
                <tbody>
                  {m.rows.map((r) => (
                    <tr key={r.up}>
                      <td><span className="mono">{r.recipe}</span> <span className="muted small">{r.recipeName}</span></td>
                      <td><span className="mono small">{r.up}</span> <span className="muted small">{r.upName}</span></td>
                      {r.fits.map((f) => (
                        <td key={f.unit} className="cellfit">
                          <button className={`fit ${f.gaps ? "no" : "ok"} ${f.unit === r.homeUnit ? "home" : ""}`} style={{ border: 0, cursor: "pointer" }}
                            onClick={() => setSel({ up: r.up, unit: f.unit })}>
                            {f.gaps ? `✗ ${f.gaps} step${f.gaps > 1 ? "s" : ""} fail` : "✓ can run"}
                          </button>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {single.length > 0 && (
              <div className="notice">
                <b>What this shows:</b> {single.length} of {m.rows.length} recipe parts can run on only one machine, so there is no backup.
                If R101 is down, Citrus Base can&apos;t be made anywhere else, and Lemon Compound needs Citrus Base as an ingredient.
                Try “R-101 out of service” on the Change impact page to see the full effect.
              </div>
            )}
            {selRow && selFit && (
              <div className="cat-group">
                <h3><span className="mono">{selRow.up}</span> on <span className="mono">{selFit.unit}</span> {selFit.gaps ? <span className="fail">{selFit.gaps} step(s) fail</span> : <span className="pass">can run every step</span>}</h3>
                <Checks checks={selFit.checks} />
              </div>
            )}
            <details className="more">
              <summary>What each machine can do, with its limits</summary>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Machine</th><th>Part</th><th>Ability</th><th>Limits</th></tr></thead>
                  <tbody>{m.provisions.map((p) => <tr key={p.em + p.capability}><td className="mono">{p.unit}</td><td className="mono">{p.em}</td><td>{p.capability}</td><td className="mono small">{Object.entries(p.limits).map(([k, v]) => `${k} ${v}`).join(", ")}</td></tr>)}</tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </div>

      <Section n={2} title="New product idea: which machine could make it?" text="Describe the recipe steps in plain English or German. The AI only turns each step into an ability. The machine check after that uses fixed rules, not AI." />
      <div className="card stack">
        <textarea className="textarea" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="row">
          {DRAFTS.map((d, i) => <button key={i} className="btn small" onClick={() => { setText(d); run(d); }} disabled={busy}>Example {i + 1}</button>)}
          <span className="spacer" />
          <button className="btn primary" onClick={() => run()} disabled={busy || !text.trim()}>{busy ? "Checking…" : "Check machines"}</button>
        </div>
        {busy && <Loading text="Reading the recipe steps…" />}
        {draft && (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>#</th><th>Step (as you wrote it)</th><th>Dictionary word matched</th><th>Ability needed</th><th className="num">Value</th></tr></thead>
                <tbody>{draft.steps.map((s) => <tr key={s.id}><td className="mono">{s.id}</td><td>{s.step}</td><td className="muted">{s.matchedTerm ?? ""}</td><td>{s.capability}</td><td className="num">{s.value ?? "–"}</td></tr>)}</tbody>
              </table>
            </div>
            {draft.unmapped.length > 0 && <div className="small muted">Steps the dictionary has no ability for: {draft.unmapped.join("; ")}</div>}
            <div className="grid cols-2">
              {draft.fits.map((f) => (
                <div key={f.unit} className="card">
                  <div className="card-head"><h2 className="mono">{f.unit}</h2>{f.gaps ? <span className="fail">{f.gaps} step(s) fail</span> : <span className="pass">✓ can make it</span>}</div>
                  <Checks checks={f.checks} />
                </div>
              ))}
            </div>
            <div className="small muted">{draft.model}</div>
          </>
        )}
      </div>
      <TechDetails>
        <p>Equipment modules <code>PROVIDE</code> capabilities with limits on the relationship; recipe phases <code>REQUIRE</code> them. The REQUIRES edges are derived from the ontology&apos;s PhaseType vocabulary.</p>
        <p><b>Subsumption</b> (<code>rdfs:subClassOf</code>): a module with HighShearMixing satisfies a requirement for Agitation or Mixing, but plain Agitation does not satisfy HighShearMixing. <b>Parameter rules</b> are annotated on the capability class and inherited by subclasses, e.g. Heating means <code>sp_temperature_c ≤ maxTemperatureC</code>.</p>
        {m && <div className="split" style={{ marginTop: 10 }}>
          <Code label="Requirements">{m.cypher.requirements}</Code>
          <Code label="Provisions">{m.cypher.provisions}</Code>
        </div>}
      </TechDetails>
    </>
  );
}
