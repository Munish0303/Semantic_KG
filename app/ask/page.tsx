"use client";

import { useMemo, useState } from "react";
import questions from "@/lib/benchmark-questions.json";
import bench from "@/lib/generated/benchmark.json";
import { api, Code, Empty, ErrorNote, Explainer, Loading, PageHead, ResultTable, Section, Status, TechDetails, Term } from "@/components/ui";

type Mode = "ontology" | "schema";
interface AskResult {
  mode: Mode;
  cypher: string;
  explanation: string;
  rows: Record<string, unknown>[];
  attempts: { cypher: string; error?: string; rows?: number }[];
  model: string;
  promptChars: number;
  ms: number;
  grounding?: { term: string; concept: string }[];
}
interface BenchRun {
  model: string;
  mode: Mode;
  correct: number;
  total: number;
  results: { id: string; correct: boolean; cypher: string; rows: number; error?: string }[];
}
const BENCH = bench as { generatedAt: string | null; runs: BenchRun[] };

const GROUPS: { title: string; test: (tag: string) => boolean }[] = [
  { title: "German words & synonyms", test: (t) => /German|synonym/i.test(t) },
  { title: "Codes (what does NFF mean?)", test: (t) => /vocabulary/i.test(t) && !/German/i.test(t) },
  { title: "What can a machine do?", test: (t) => /capability/i.test(t) },
  { title: "Links across the plant", test: (t) => /relationship|genealogy|new nodes|multi-hop/i.test(t) },
  { title: "Easy ones (no dictionary needed)", test: (t) => /baseline/i.test(t) },
];

function Answer({ r }: { r: AskResult }) {
  return (
    <div className={`card stack answer-card ans-${r.mode}`}>
      <div className="card-head">
        <div>
          <h2>{r.mode === "ontology" ? "AI with the dictionary" : "AI without the dictionary"}</h2>
          <p>
            {r.mode === "ontology" ? "knows the plant's words, codes and abilities" : "only knows the database's table names"} · {(r.ms / 1000).toFixed(1)} s
            {r.attempts.length > 1 ? " · fixed its own error once" : ""}
          </p>
        </div>
        <span className={`chip ${r.rows.length ? "r-low" : "r-high"}`}>{r.rows.length ? `${r.rows.length} result${r.rows.length === 1 ? "" : "s"}` : "no results"}</span>
      </div>
      {r.explanation && <p className="small" style={{ margin: 0 }}>{r.explanation}</p>}
      {!!r.grounding?.length && (
        <div>
          <div className="muted small" style={{ marginBottom: 5 }}>Dictionary entries it used</div>
          <div className="ground">
            {r.grounding.map((g, i) => <span key={i}>“{g.term}” → <b>{g.concept}</b></span>)}
          </div>
        </div>
      )}
      {!r.cypher && <div className="notice">The AI could not write a query: it found no way to answer from what it was given.</div>}
      {r.cypher && <ResultTable rows={r.rows} max={25} />}
      {r.cypher && <details className="more"><summary>Show the database query the AI wrote (Cypher)</summary><Code>{r.cypher}</Code></details>}
      {r.attempts.length > 1 && (
        <details className="more">
          <summary>First attempt ({r.attempts[0].error ? "error" : `${r.attempts[0].rows} rows`})</summary>
          <Code label="First attempt">{r.attempts[0].cypher + (r.attempts[0].error ? `\n\n// ${r.attempts[0].error}` : "")}</Code>
        </details>
      )}
    </div>
  );
}

export default function AskPage() {
  const [q, setQ] = useState(questions[0].question);
  const [active, setActive] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode | "both">("both");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<AskResult[]>([]);
  const [prompt, setPrompt] = useState<{ mode: Mode; text: string } | null>(null);

  const best = useMemo(() => {
    const m = BENCH.runs[0]?.model;
    return { o: BENCH.runs.find((r) => r.model === m && r.mode === "ontology"), s: BENCH.runs.find((r) => r.model === m && r.mode === "schema") };
  }, []);

  const run = async (question = q, id: string | null = null) => {
    setActive(id);
    setBusy(true);
    setErr(null);
    setRes([]);
    try {
      const modes: Mode[] = mode === "both" ? ["schema", "ontology"] : [mode];
      const out: AskResult[] = [];
      for (const m of modes) {
        out.push(await api<AskResult>("/api/ask", { body: { question, mode: m } }));
        setRes([...out]);
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const showPrompt = async (m: Mode) => {
    try {
      setPrompt({ mode: m, text: (await api<{ prompt: string }>(`/api/ask?mode=${m}`)).prompt });
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const benchOf = (id: string, m: Mode) => (m === "ontology" ? best.o : best.s)?.results.find((x) => x.id === id)?.correct;
  const models = [...new Set(BENCH.runs.map((r) => r.model))];

  return (
    <>
      <PageHead
        eyebrow="Step 1 of 4" icon="ask"
        title="Ask the plant database a question"
        lead={<>Type a question in English or German. The AI turns it into a database query and runs it. Compare the AI <b>with</b> and <b>without</b> the plant dictionary.</>}
        right={<Status />}
      />

      <Explainer
        problem={<>Engineers want answers from the plant's data without learning a database language. An AI can write the query, but it does not know the plant's words, so it guesses.</>}
        steps={[
          <>Pick a question on the left, or type your own.</>,
          <>The AI (an <Term k="LLM" />) writes a query in <Term k="Cypher" />.</>,
          <>The query runs read-only against the <Term k="knowledge graph" />, and you see the results.</>,
          <>Left: AI without the dictionary. Right: AI with it. Compare the two.</>,
        ]}
        outcome={<>Good questions to try first are the German ones and the code ones: “Welche Teilanlagen gehören zu PC01?” or “Which inspections found nothing?” (the answer is code <span className="mono">NFF</span>, which only the dictionary explains).</>}
      />

      <div className="card stack hero-input">
        <div className="row" style={{ alignItems: "stretch" }}>
          <textarea className="textarea" rows={2} value={q} onChange={(e) => { setQ(e.target.value); setActive(null); }} style={{ flex: 1 }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); run(); } }} />
          <button className="btn primary" onClick={() => run()} disabled={busy || !q.trim()} style={{ minWidth: 110 }}>{busy ? "Running…" : "Ask"}</button>
        </div>
        <div className="modes">
          {([
            ["both", "Compare both", "without and with the dictionary, side by side"],
            ["ontology", "With dictionary only", best.o ? `${best.o.correct} of ${best.o.total} test questions right` : "plant words, codes, abilities"],
            ["schema", "Without dictionary only", best.s ? `${best.s.correct} of ${best.s.total} test questions right` : "table names only"],
          ] as const).map(([m, t, d]) => (
            <button key={m} className={`mode-card mode-${m} ${mode === m ? "on" : ""}`} onClick={() => setMode(m)}>
              <span className="mode-glyph">{m === "both" ? "⇄" : m === "ontology" ? "✓" : "–"}</span>
              <b>{t}</b><span>{d}</span>
            </button>
          ))}
        </div>
        <div className="row small muted">
          <span>Safe: the AI can only read. Queries that try to change data are rejected.</span>
          <span className="spacer" />
          <span>See exactly what the AI is told:</span>
          <button className="link-btn" onClick={() => showPrompt("ontology")}>with dictionary</button>
          <button className="link-btn" onClick={() => showPrompt("schema")}>without</button>
        </div>
      </div>

      <div className="side">
        <div className="card qpicker">
          <div className="card-head"><div><h2>Example questions</h2><p>Click one to run it. The two dots show last test result: <b>without</b> · <b>with</b> dictionary (<span className="pass">●</span> right, <span className="fail">●</span> wrong).</p></div></div>
          {GROUPS.map((g) => {
            const qs = questions.filter((x) => g.test(x.tag));
            if (!qs.length) return null;
            return (
              <div key={g.title} className="qgroup">
                <h4>{g.title}</h4>
                <div className="stack" style={{ display: "grid", gap: 5 }}>
                  {qs.map((x) => {
                    const s = benchOf(x.id, "schema");
                    const o = benchOf(x.id, "ontology");
                    return (
                      <button key={x.id} className={`qbtn ${active === x.id ? "on" : ""}`} disabled={busy} onClick={() => { setQ(x.question); run(x.question, x.id); }}>
                        {x.question}
                        {s !== undefined && <span className="res" title={`without dictionary: ${s ? "right" : "wrong"} · with: ${o ? "right" : "wrong"}`}><span className={s ? "pass" : "fail"}>●</span><span className={o ? "pass" : "fail"}>●</span></span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="stack">
          <ErrorNote error={err} />
          {!res.length && !busy && (
            <Empty title="Pick a question on the left, or type your own above" text="The answers appear here: the AI without the dictionary on the left, with it on the right."
              steps={["Your question", "AI writes a query", "Safety check", "Results"]} />
          )}
          {busy && !res.length && <Loading text="The AI is writing a query (without the dictionary)…" />}
          <div className={res.length > 1 || (mode === "both" && busy) ? "split" : ""}>
            {res.map((r) => <Answer key={r.mode} r={r} />)}
            {busy && res.length === 1 && mode === "both" && <Loading text="Now the AI with the dictionary…" />}
          </div>
          {prompt && (
            <div className="card stack">
              <div className="card-head">
                <h2>What the AI is told {prompt.mode === "ontology" ? "(with dictionary)" : "(without dictionary)"}</h2>
                <button className="btn small" onClick={() => setPrompt(null)}>Close</button>
              </div>
              <Code label={`${prompt.text.length.toLocaleString()} characters`}>{prompt.text}</Code>
            </div>
          )}
        </div>
      </div>

      <Section title="Test score: does the dictionary help?" text={<>All {questions.length} example questions were asked to both versions of the AI, and each answer was compared with a hand-checked correct answer. Longer bar = more questions answered correctly.</>} />
      <div className="card stack">
        {!BENCH.runs.length ? (
          <div className="notice">No benchmark results yet. Run <code>npm run benchmark</code>.</div>
        ) : (
          <>
            <div className="grid cols-2">
              {models.map((m) => (
                <div key={m}>
                  <div className="small mono muted" style={{ marginBottom: 4 }}>{m}</div>
                  {(["schema", "ontology"] as Mode[]).map((md) => {
                    const r = BENCH.runs.find((x) => x.model === m && x.mode === md);
                    if (!r) return null;
                    return (
                      <div key={md} className="bench-bar">
                        <span className="small">{md === "ontology" ? "With dictionary" : "Without dictionary"}</span>
                        <div className="track"><i style={{ width: `${(100 * r.correct) / r.total}%`, background: md === "ontology" ? "var(--accent)" : "var(--c-band)" }} /></div>
                        <b>{r.correct}/{r.total}</b>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            <details className="more">
              <summary>Result for every question</summary>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>#</th><th>Question</th><th>Type</th>
                      {models.flatMap((m) => [<th key={m + "s"}>Without<br /><span className="mono">{m.split("/").pop()}</span></th>, <th key={m + "o"}>With<br /><span className="mono">{m.split("/").pop()}</span></th>])}
                    </tr>
                  </thead>
                  <tbody>
                    {questions.map((x) => (
                      <tr key={x.id}>
                        <td className="mono">{x.id}</td>
                        <td>{x.question}</td>
                        <td><span className="chip src">{x.tag}</span></td>
                        {models.flatMap((m) =>
                          (["schema", "ontology"] as Mode[]).map((md) => {
                            const r = BENCH.runs.find((y) => y.model === m && y.mode === md)?.results.find((y) => y.id === x.id);
                            return <td key={m + md} title={r?.cypher || r?.error || ""}>{r ? <span className={r.correct ? "pass" : "fail"}>{r.correct ? "✓" : "✗"}</span> : "–"}</td>;
                          }),
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="small muted">Generated {BENCH.generatedAt?.slice(0, 16).replace("T", " ")} UTC. Hover a cell to see the generated query.</div>
            </details>
            <TechDetails title="How the test is scored">
              <p>Each question has a hand-written gold Cypher query. Both modes run at temperature 0 with the same few-shot examples. An answer counts as correct when its rows and the gold rows contain each other&apos;s values (column names may differ). Caveat: the schema-only prompt has no sample values.</p>
              <p>The &quot;with dictionary&quot; prompt adds the ontology that n10s imported into Neo4j: ISA-88 German terms, synonyms, relationship meanings, SKOS code vocabularies and the capability taxonomy. Queries run in a READ transaction with a 15 s timeout; the model gets one repair attempt on error.</p>
            </TechDetails>
          </>
        )}
      </div>
    </>
  );
}
