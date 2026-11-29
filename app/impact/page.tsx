"use client";

import { useEffect, useMemo, useState } from "react";
import { Markdown } from "@/components/Markdown";
import { ImpactGraph } from "@/components/ImpactGraph";
import { api, Cat, CAT_LABEL, Empty, ErrorNote, Explainer, Loading, PageHead, Status, TechDetails, Term } from "@/components/ui";

type ChangeType = "modify" | "replace" | "remove";
interface ImpactNode {
  eid: string;
  key: string;
  label: string;
  id: string;
  name: string;
  category: string;
  depth: number;
  via: { from: string; rel: string; dir: "forward" | "reverse" } | null;
  inScope?: boolean;
}
interface ImpactResult {
  target: { key: string; label: string; id: string; name: string };
  changeType: ChangeType;
  nodes: ImpactNode[];
  byCategory: Record<string, number>;
  rulesUsed: { rel: string; direction: string }[];
  window: string | null;
  truncated: boolean;
  ms: number;
}
interface Parsed { target: string; name: string; changeType: ChangeType; newValue: number | null; reasoning: string; model: string }

const PRESETS = [
  { label: "Replace TX-200 transmitters", text: "We want to replace all TX-200 temperature transmitters with the TX-210 because of the drift findings." },
  { label: "R-101 out of service", text: "Reactor R-101 will be taken out of service for a three-week overhaul." },
  { label: "Hold temp 85 → 125 °C", text: "Raise the hold temperature of Citrus Base from 85 to 125 °C to shorten the reaction." },
  { label: "New d-Limonene supplier", text: "Purchasing wants to switch the supplier of d-Limonene." },
  { label: "Drifting device SN-TT-48211", text: "Transmitter SN-TT-48211 was found with a +10 °C offset. What does that affect?" },
  { label: "Rührer M-201 tauschen (DE)", text: "Der Rührer von Mischer M-201 wird gegen einen neuen Antrieb getauscht." },
];
const CAT_GLYPH: Record<string, string> = { design: "◆", hardware: "⚙", documentation: "▤", people: "●", quality: "!", history: "↺" };
const ORDER = ["design", "hardware", "documentation", "people", "quality", "history"];
const CAT_HINT: Record<string, string> = {
  design: "recipes, steps, equipment, tags, materials to update",
  hardware: "devices and models to check",
  documentation: "documents to revise",
  people: "roles to involve or inform",
  quality: "open data problems on these items",
  history: "past batches, runs, alarms, lots to review",
};

function pathOf(nodes: Map<string, ImpactNode>, key: string): string {
  const parts: string[] = [];
  let cur = nodes.get(key);
  let g = 0;
  while (cur?.via && g++ < 14) {
    parts.unshift(`${cur.via.rel}${cur.via.dir === "forward" ? "→" : "←"}`);
    cur = nodes.get(cur.via.from);
  }
  return parts.join(" ");
}

export default function ImpactPage() {
  const [text, setText] = useState(PRESETS[0].text);
  const [catalog, setCatalog] = useState<{ key: string; label: string; name: string }[]>([]);
  const [target, setTarget] = useState("");
  const [changeType, setChangeType] = useState<ChangeType>("replace");
  const [history, setHistory] = useState(true);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [res, setRes] = useState<ImpactResult | null>(null);
  const [report, setReport] = useState<{ report: string; model: string; extra?: string } | null>(null);
  const [tab, setTab] = useState<"graph" | "list" | "report">("graph");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api<{ items: typeof catalog }>("/api/catalog").then((d) => setCatalog(d.items)).catch((e) => setErr(e.message));
  }, []);

  const analyse = async (t: string, ct: ChangeType, newValue: number | null = null, request?: string) => {
    setBusy("Traversing the graph with the ontology's impact rules…");
    setErr(null);
    setReport(null);
    setTab("graph");
    try {
      setRes(await api<ImpactResult>("/api/impact", { body: { target: t, changeType: ct, includeHistory: history } }));
      if (t.startsWith("Phase:") && newValue != null) {
        setBusy("Checking the new setpoint against the equipment capability and writing the report…");
        setReport(await api("/api/impact/report", { body: { target: t, changeType: ct, includeHistory: history, request, newValue } }));
        setTab("report");
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const fromText = async (t = text) => {
    setBusy("Groq is linking the request to a graph node…");
    setErr(null);
    setParsed(null);
    setRes(null);
    setReport(null);
    try {
      const p = await api<Parsed>("/api/impact/parse", { body: { text: t } });
      setParsed(p);
      setTarget(p.target);
      setChangeType(p.changeType);
      await analyse(p.target, p.changeType, p.newValue, t);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(null);
    }
  };

  const makeReport = async () => {
    if (!res) return;
    setTab("report");
    if (report) return;
    setBusy("Groq is writing the impact report from the traversal result…");
    setErr(null);
    try {
      setReport(await api("/api/impact/report", {
        body: { target: res.target.key, changeType: res.changeType, includeHistory: history, request: parsed ? text : undefined, newValue: parsed?.newValue ?? null },
      }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const nodeMap = useMemo(() => new Map((res?.nodes ?? []).map((n) => [n.key, n])), [res]);
  const groups = useMemo(() => {
    const g: Record<string, ImpactNode[]> = {};
    for (const n of res?.nodes ?? []) if (!n.inScope) (g[n.category] ??= []).push(n);
    return g;
  }, [res]);
  const capOk = report?.extra ? report.extra.includes(": OK:") : null;

  return (
    <>
      <PageHead
        eyebrow="Step 2 of 4" icon="impact"
        title="What does a change affect?"
        lead={<>Describe a planned change in your own words. The app lists everything it touches: recipes, documents, people, and past batches.</>}
        right={<Status />}
      />

      <Explainer
        problem={<>Before you swap a sensor, take a reactor offline or change a supplier, you have to find every recipe, document, responsible person and past batch that depends on it. Doing that by hand takes days, and things get missed.</>}
        steps={[
          <>Click an example below, or describe a change.</>,
          <>The AI works out <i>which item</i> in the plant you mean (e.g. device model TX-200).</>,
          <>The app follows the links from that item. The <Term k="ontology" /> says which links carry the impact. No AI is involved in this step, so the result is repeatable.</>,
          <>You get a map, a to-do list by category, and an AI-written change report.</>,
        ]}
      />

      <div className="card stack hero-input">
        <div className="row" style={{ alignItems: "stretch" }}>
          <textarea className="textarea" rows={2} value={text} onChange={(e) => setText(e.target.value)} style={{ flex: 1 }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); fromText(); } }} />
          <button className="btn primary" onClick={() => fromText()} disabled={!!busy || !text.trim()} style={{ minWidth: 150 }}>
            {busy ? "Working…" : "Analyse change"}
          </button>
        </div>
        <div className="row">
          <span className="muted small">Examples:</span>
          {PRESETS.map((p) => (
            <button key={p.label} className="chip-btn" title={p.text} disabled={!!busy} onClick={() => { setText(p.text); fromText(p.text); }}>{p.label}</button>
          ))}
        </div>
        <details className="more">
          <summary>Advanced: choose the item yourself instead of letting the AI find it</summary>
          <div className="row" style={{ marginTop: 4 }}>
            <select className="select" value={target} onChange={(e) => setTarget(e.target.value)} style={{ maxWidth: 420 }}>
              <option value="">Choose a node…</option>
              {catalog.map((c) => <option key={c.key} value={c.key}>{c.key}{c.name ? `: ${c.name}` : ""}</option>)}
            </select>
            <div className="segmented">
              {(["modify", "replace", "remove"] as ChangeType[]).map((c) => (
                <button key={c} className={changeType === c ? "on" : ""} onClick={() => setChangeType(c)}>{c}</button>
              ))}
            </div>
            <label className="small row" style={{ gap: 6 }}>
              <input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} /> include past production
            </label>
            <button className="btn" disabled={!target || !!busy} onClick={() => { setParsed(null); analyse(target, changeType); }}>Analyse</button>
          </div>
        </details>
      </div>

      <ErrorNote error={err} />

      {!res && !busy && (
        <Empty
          title="Click an example above to see a result"
          text="“Replace TX-200 transmitters” is a good first one: it is the device model that drifted in the plant's story."
          steps={["Your description", "AI finds the item", "Follow the links (no AI)", "Map, list and report"]}
        />
      )}
      {busy && <Loading text={busy} />}

      {res && !busy && (
        <div className="stack">
          <div className="grid cols-3-1">
            <div className="card">
              <div className="row" style={{ gap: 8 }}>
                <span className={`chip ${res.changeType === "remove" ? "r-high" : res.changeType === "replace" ? "r-medium" : "src"}`}>{res.changeType}</span>
                <h2 style={{ margin: 0, fontSize: 18 }}><span className="mono" style={{ fontSize: 16 }}>{res.target.key}</span> {res.target.name && <span className="muted" style={{ fontWeight: 500 }}>{res.target.name}</span>}</h2>
              </div>
              {parsed && <p className="small muted" style={{ margin: "8px 0 0" }}><b>Why the AI picked this item:</b> {parsed.reasoning}</p>}
              <p className="small muted" style={{ margin: "6px 0 0" }}>
                <b style={{ color: "var(--text)" }}>{res.nodes.filter((n) => !n.inScope).length} affected items</b>
                {res.window ? ` · past production limited to when the device was installed (${res.window})` : ""}
                {res.truncated ? " · cut off at 500 items" : ""}
                {res.nodes.filter((n) => n.inScope).length > 1 ? ` · ${res.nodes.filter((n) => n.inScope).length - 1} parts inside it change too` : ""}
              </p>
              {capOk !== null && (
                <div className={`notice ${capOk ? "" : "error"}`} style={{ margin: "10px 0 0" }}><b>Can the equipment handle it?</b> {report!.extra!.replace("Capability check for the new setpoint", "new setpoint")}</div>
              )}
            </div>
            <div className="cat-tiles">
              {ORDER.map((c) => (
                <div key={c} className={`cat-tile cat-${c} ${res.byCategory[c] ? "" : "zero"}`} title={CAT_HINT[c]}>
                  <span className="cat-glyph">{CAT_GLYPH[c]}</span>
                  <b>{res.byCategory[c] ?? 0}</b>
                  <span>{CAT_LABEL[c]}</span>
                  <span style={{ fontSize: 11, color: "var(--faint)", lineHeight: 1.3 }}>{CAT_HINT[c]}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="tabs">
              <button className={tab === "graph" ? "on" : ""} onClick={() => setTab("graph")}>Map</button>
              <button className={tab === "list" ? "on" : ""} onClick={() => setTab("list")}>To-do list</button>
              <button className={tab === "report" ? "on" : ""} onClick={makeReport}>Written report (AI)</button>
            </div>

            {tab === "graph" && <ImpactGraph nodes={res.nodes} targetKey={res.target.key} />}

            {tab === "list" && ORDER.filter((c) => groups[c]?.length).map((c) => {
              const max = c === "history" ? 40 : 120;
              return (
                <div key={c} className="cat-group">
                  <h3><Cat c={c} /> {groups[c].length} <span className="muted small" style={{ fontWeight: 400 }}>{CAT_HINT[c]}</span></h3>
                  <div className="node-list">
                    {groups[c].slice(0, max).map((n) => (
                      <div key={n.eid} className="n">
                        <span><span className="mono">{n.id}</span> <span className="muted small">{n.label}{n.name && n.name !== n.id ? ` · ${n.name}` : ""}</span></span>
                        <span className="via">{pathOf(nodeMap, n.key)}</span>
                      </div>
                    ))}
                    {groups[c].length > max && <div className="muted small">… {groups[c].length - max} more</div>}
                  </div>
                </div>
              );
            })}

            {tab === "report" && (
              report ? (
                <div className="answer report">
                  <Markdown text={report.report} />
                  <div className="muted small">Written by the AI ({report.model}) using only the {res.nodes.length} items found above, so it cannot invent extra ones.</div>
                </div>
              ) : <Loading text="Writing report…" />
            )}

            <div className="cat-group"><TechDetails title={`Which link rules were used (${res.rulesUsed.length})`}>
              <p>Each rule comes from the ontology&apos;s <code>p:impactDirection</code> annotation on a relationship type.</p>
              <div className="pill-row">
                {res.rulesUsed.map((r) => <span key={r.rel} className="chip src mono">{r.rel} · {r.direction}</span>)}
              </div>
              <p className="small muted">
                forward: a change of the start node affects the end node. reverse: the other way round. Enterprise, Site and Area are impact
                boundaries. Edit <code>ontology/plant.ttl</code> and rebuild to change the behaviour.
              </p>
            </TechDetails></div>
          </div>
        </div>
      )}
    </>
  );
}
