"use client";

import { useEffect, useState } from "react";
import build from "@/lib/generated/build.json";
import { api, Code, ErrorNote, Explainer, Kpi, Loading, PageHead, Section, Sev, Status, TechDetails, Term } from "@/components/ui";

interface Violation {
  id: string; source: string; shape: string; constraint: string; severity: string; nodeType: string;
  path: string | null; offendingValue: string | null; message: string; focusId: string; focusName: string; owners: string[];
}
interface RuleRun { id: string; title: string; severity: string; why: string; cypher: string; ms: number; findings: Record<string, unknown>[] }
interface Explanation { explanation?: string; likelyCause?: string; fix?: string; cypher?: string; owner?: string; model: string }
interface GateCheck { node: string; shape: string; severity: string; ok: boolean; detail: string }
interface GateResult { proposal: unknown; model: string | null; checks: GateCheck[]; passed: boolean }

const REQUESTS = [
  "Please register the new pressure transmitter PT-105 on the R-101 dosing module. Tag PT105.PV measures the dosing line pressure in bar, UNS topic givaudan/dortmund/production/pc01/r101/r101-dose/pt105/pv, float64, high alarm 6 bar, trip 8 bar. Hardware: PX-50, serial SN-PT-22990.",
  "New temperature sensor TT-106 in the R-101 heating jacket (temperature control module). Tag TT106.PV in degC, high alarm at 130 °C, trip at 140 °C. Device: TX-310, serial SN-TT-52001.",
  "Add flow meter FT-205 to M-201 dosing, unit kg/h, high limit 50. Serial 77812, model FM-80.",
];

function groupFindings(vs: Violation[]) {
  const m = new Map<string, { key: string; severity: string; source: string; shape: string; constraint: string; message: string; owners: string; items: Violation[]; count: number }>();
  for (const v of vs) {
    const key = `${v.shape}|${v.message.slice(0, 40)}`;
    if (!m.has(key)) m.set(key, { key, severity: v.severity, source: v.source, shape: v.shape, constraint: v.constraint, message: v.message, owners: "", items: [], count: 0 });
    const g = m.get(key)!;
    g.items.push(v);
    g.count++;
    g.owners = [...new Set(g.items.flatMap((x) => x.owners))].join(", ");
  }
  return [...m.values()];
}

export default function QualityPage() {
  const [viol, setViol] = useState<Violation[] | null>(null);
  const [rules, setRules] = useState<RuleRun[] | null>(null);
  const [expl, setExpl] = useState<Record<string, Explanation>>({});
  const [text, setText] = useState(REQUESTS[0]);
  const [gate, setGate] = useState<GateResult | null>(null);
  const [edited, setEdited] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api<{ violations: Violation[] }>("/api/quality").then((d) => setViol(d.violations)).catch((e) => setErr(e.message));
  }, []);

  const explain = async (id: string) => {
    setBusy(id);
    setErr(null);
    try {
      const e = await api<Explanation>("/api/quality/explain", { body: { id } });
      setExpl((x) => ({ ...x, [id]: e }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const runRules = async () => {
    setBusy("rules");
    try {
      setRules((await api<{ rules: RuleRun[] }>("/api/quality?rules=1")).rules);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const runGate = async (payload: { text?: string; proposal?: unknown }) => {
    setBusy("gate");
    setErr(null);
    try {
      const g = await api<GateResult>("/api/quality/gate", { body: payload });
      setGate(g);
      setEdited(JSON.stringify(g.proposal, null, 2));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const sevCount = (s: string) => (viol ?? []).filter((v) => v.severity === s).length;

  return (
    <>
      <PageHead
        eyebrow="Step 3 of 4" icon="quality"
        title="Find wrong or missing data"
        lead={<>Rules from the dictionary check every record in the plant database. You see what is broken, who owns it, and an AI explanation of how to fix it. The same rules stop the AI from writing bad data.</>}
        right={<Status />}
      />

      <Explainer
        problem={<>A sensor without a unit, a device without a serial number, an alarm limit above the trip limit: small data errors like these make reports and AI answers wrong, and nobody notices until something goes wrong.</>}
        steps={[
          <>The dictionary contains data rules written in <Term k="SHACL" />, e.g. “every sensor tag needs a unit”.</>,
          <>Every record is checked against them. Each broken rule becomes a <b>finding</b> (section 1).</>,
          <>Click <b>Explain with AI</b> next to an item for the likely cause and a fix.</>,
          <>Section 3: paste an engineer&apos;s request. The AI drafts the change and the same rules decide whether it may go ahead.</>,
        ]}
      />
      <ErrorNote error={err} />
      <div className="grid kpis">
        <Kpi glyph="§" accent="var(--accent)" label="Data rules" value={build.shacl.constraints + build.rules.length} hint={`${build.shacl.constraints} simple + ${build.rules.length} cross-checks`} />
        <Kpi glyph="✗" accent="var(--c-bad)" label="Errors" value={sevCount("Violation")} tone={sevCount("Violation") ? "bad" : "good"} hint="must be fixed" />
        <Kpi glyph="!" accent="var(--c-solar)" label="Warnings" value={sevCount("Warning")} hint="register gaps, discontinued model" />
        <Kpi glyph="i" accent="var(--c-good)" label="Info" value={sevCount("Info")} hint="import leftovers, low priority" />
      </div>

      <Section n={1} title="Problems found in the data right now" text="Grouped by rule. Each grey chip is one affected item; click Explain with AI on any of them." />
      <div className="card stack">
        {!viol ? <Loading /> : (
          <>
            <div className="legend-line">
              <span><i className="sw" style={{ background: "var(--c-bad)" }} />Error</span>
              <span><i className="sw" style={{ background: "var(--c-solar)" }} />Warning</span>
              <span><i className="sw" style={{ background: "var(--c-good)" }} />Info</span>
            </div>
            <div className="sevbar" title="share of findings by severity">
              {(["Violation", "Warning", "Info"] as const).map((sv) => (
                <i key={sv} style={{ width: `${(100 * sevCount(sv)) / Math.max(viol.length, 1)}%`, background: sv === "Violation" ? "var(--c-bad)" : sv === "Warning" ? "var(--c-solar)" : "var(--c-good)" }} />
              ))}
            </div>
            <div>
              {groupFindings(viol).map((g) => (
                <div key={g.key} className={`finding sev-${g.severity.toLowerCase()}`}>
                  <div className="finding-head">
                    <Sev s={g.severity} />
                    <h3>{g.message}</h3>
                    <span className="muted small">{g.count} item{g.count === 1 ? "" : "s"}</span>
                    <span className="spacer" />
                    {g.owners && <span className="small muted">Owner: <b style={{ color: "var(--text)", fontWeight: 600 }}>{g.owners}</b></span>}
                  </div>
                  <div className="small muted">Rule: <span className="mono">{g.shape}</span> · {g.constraint} · checked by {g.source}</div>
                  <div className="focus-chips">
                    {g.items.map((v) => (
                      <span key={v.id} className="focus-chip" title={v.focusName}>
                        <span className="mono">{v.focusId}</span>
                        <button onClick={() => explain(v.id)} disabled={!!busy}>{busy === v.id ? "…" : expl[v.id] ? "explained ✓" : "Explain with AI"}</button>
                      </span>
                    ))}
                  </div>
                  {g.items.filter((v) => expl[v.id]).map((v) => (
                    <div key={v.id} className="explain-box answer">
                      <p><b className="mono">{v.focusId}</b>: {expl[v.id].explanation}</p>
                      <p><b>Likely cause:</b> {expl[v.id].likelyCause}</p>
                      <p><b>Fix:</b> {expl[v.id].fix} <span className="muted">(owner: {expl[v.id].owner})</span></p>
                      {expl[v.id].cypher && <details className="more"><summary>Show the suggested database fix (not run automatically)</summary><Code label="Proposed fix, NOT executed (needs the missing facts and human approval)">{expl[v.id].cypher!}</Code></details>}
                      <div className="muted small" style={{ marginTop: 4 }}>{expl[v.id].model}</div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <Section n={2} title="Cross-checks" text="Rules that compare several records, e.g. “a recipe step needs a temperature the machine can't reach” or “a discontinued device model is still installed”." />
      <div className="card stack">
        <div className="row">
          <span className="muted small">Results from the last build. Run them again against the live database:</span>
          <span className="spacer" />
          <button className="btn small" onClick={runRules} disabled={!!busy}>{busy === "rules" ? "Running…" : "Run again"}</button>
        </div>
        {(rules ?? build.rules.map((r) => ({ ...r, severity: "", why: "", cypher: "", ms: 0, findings: Array(r.findings).fill({}) }))).map((r) => (
          <div key={r.id} className="cat-group">
            <h3><span className="mono">{r.id}</span> {r.title} <span className={r.findings.length ? "fail" : "pass"}>{r.findings.length} finding{r.findings.length === 1 ? "" : "s"}</span>{r.ms ? <span className="muted small">{r.ms} ms</span> : null}</h3>
            {r.why && <p className="small muted" style={{ margin: "0 0 6px" }}>{r.why}</p>}
            {r.cypher && <details className="more"><summary>Show the query</summary><Code>{r.cypher}</Code></details>}
            {rules && r.findings.map((f, i) => <div key={i} className="small">→ {String((f as { message?: string }).message ?? "")}</div>)}
          </div>
        ))}
      </div>

      <Section n={3} title="Safety check for AI-written changes" text={<>An engineer e-mails: “please add a new sensor”. The AI drafts the database change, and the <b>same rules</b> decide if it may go ahead. The AI is not allowed to invent missing facts, so anything missing shows up as a failed check. Nothing is written to the database.</>} />
      <div className="card stack">
        <div className="hint-box"><b>Try this:</b> Example 1 gives every fact. Examples 2 and 3 leave things out (no data topic, a serial number in the wrong format). Run each one and watch which checks fail.</div>
        <textarea className="textarea" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="row">
          {REQUESTS.map((r, i) => <button key={i} className="btn small" onClick={() => { setText(r); runGate({ text: r }); }} disabled={!!busy}>Example {i + 1}</button>)}
          <span className="spacer" />
          <button className="btn primary" onClick={() => runGate({ text })} disabled={!!busy || !text.trim()}>{busy === "gate" ? "Checking…" : "Draft and check"}</button>
        </div>
        {busy === "gate" && <Loading text="Drafting the proposal and validating it…" />}
        {gate && busy !== "gate" && (
          <div className="split">
            <div className="stack">
              <div className="small muted">The AI&apos;s draft ({gate.model ?? "edited by hand"}). You can fix it by hand and check again:</div>
              <textarea className="textarea mono" rows={18} value={edited} onChange={(e) => setEdited(e.target.value)} />
              <button className="btn small" onClick={() => { try { runGate({ proposal: JSON.parse(edited) }); } catch { setErr("Proposal is not valid JSON"); } }}>Check my edited version</button>
            </div>
            <div>
              <div className={`notice ${gate.passed ? "" : "error"}`}>
                {gate.passed ? "✓ Passed: the change can go to the owner for approval." : `✗ Blocked: ${gate.checks.filter((c) => !c.ok && c.severity === "Violation").length} rule(s) broken. Send the open points back to the requester.`}
              </div>
              <div className="check-list">
                {gate.checks.map((c, i) => (
                  <div key={i} className="c">
                    <span className={c.ok ? "ok-t" : "no-t"}>{c.ok ? "✓" : c.severity === "Violation" ? "✗" : "!"}</span>
                    <span className="mono small">{c.shape}</span>
                    <span className="small">{c.detail} <span className="muted">· {c.node}</span></span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
      <TechDetails>
        <p>The shapes live in <code>ontology/shapes.ttl</code>. During the build, <code>n10s.validation.shacl.validate()</code> checks the whole graph, and every finding is written back as <code>(:Violation)-[:FOCUS_NODE]-&gt;(node)</code>, so findings can be queried and show up in change-impact results. Owners come from <code>RESPONSIBLE_FOR</code> on the node or the equipment that contains it.</p>
        <p>Cross-node checks that SHACL core cannot express are Cypher rules (<code>ontology/rules.json</code>) that use ontology knowledge such as capability parameter rules and the lifecycle vocabulary. The change gate validates the drafted nodes and relationships against the same shapes plus rules R2 and R5.</p>
      </TechDetails>
    </>
  );
}
