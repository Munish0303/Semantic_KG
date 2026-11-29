"use client";

import { useEffect, useState, type ReactNode } from "react";
import { GLOSSARY } from "@/lib/glossary";
import { UC_ART } from "@/components/HomeArt";

/** A word with a dotted underline that shows a plain-language definition on hover / focus. */
export function Term({ k, children }: { k: string; children?: ReactNode }) {
  const def = GLOSSARY[k] ?? GLOSSARY[k.toLowerCase()];
  if (!def) return <>{children ?? k}</>;
  return (
    <span className="term" tabIndex={0} data-tip={def}>
      {children ?? k}
    </span>
  );
}

/** "How this page works": the problem in one sentence plus numbered plain-language steps. */
export function Explainer({ problem, steps, outcome }: { problem: ReactNode; steps: ReactNode[]; outcome?: ReactNode }) {
  return (
    <div className="explainer">
      <div className="explainer-problem">
        <span className="explainer-tag">The problem</span>
        <p>{problem}</p>
      </div>
      <ol className="explainer-steps">
        {steps.map((s, i) => (
          <li key={i}>
            <span className="explainer-n">{i + 1}</span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
      {outcome && <p className="explainer-outcome">{outcome}</p>}
    </div>
  );
}

/** Collapsible block for implementation details, closed by default. */
export function TechDetails({ title = "Technical details", children }: { title?: string; children: ReactNode }) {
  return (
    <details className="tech">
      <summary>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />
        </svg>
        {title}
      </summary>
      <div className="tech-body">{children}</div>
    </details>
  );
}

/** Numbered section heading used to break a page into readable chunks. */
export function Section({ n, title, text }: { n?: number | string; title: string; text?: ReactNode }) {
  return (
    <div className="section-head">
      {n !== undefined && <span className="section-n">{n}</span>}
      <div>
        <h2>{title}</h2>
        {text && <p>{text}</p>}
      </div>
    </div>
  );
}

const ICONS: Record<string, ReactNode> = {
  ask: <path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.5L3 21l2-5.3A8.5 8.5 0 1 1 21 11.5ZM9.5 9.2a2.6 2.6 0 0 1 5 .8c0 1.7-2.5 2.2-2.5 3.6M12 16.4h.01" />,
  impact: <><circle cx="5" cy="12" r="2.4" /><circle cx="19" cy="5" r="2.4" /><circle cx="19" cy="12" r="2.4" /><circle cx="19" cy="19" r="2.4" /><path d="M7.3 11.2 16.7 5.8M7.4 12h9.2M7.3 12.8l9.4 5.4" /></>,
  quality: <path d="M12 3 19.5 6v6c0 4.6-3.1 8-7.5 9-4.4-1-7.5-4.4-7.5-9V6L12 3ZM8.7 12.2l2.3 2.3 4.4-4.6" />,
  capability: <path d="M3 21V10.5l5 3v-3l5 3v-3l5 3V4h3v17H3ZM7 17h2M12 17h2M17 17h1" />,
  dictionary: <path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5v-15ZM5 19.5A1.5 1.5 0 0 0 6.5 21H19M9 7.5h6M9 11h4" />,
};

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

export function PageHead({ eyebrow, title, lead, right, icon }: { eyebrow: string; title: string; lead?: ReactNode; right?: ReactNode; icon?: string }) {
  const Art = icon ? UC_ART[icon] : undefined;
  return (
    <div className={`page-head ${icon ? `page-hero uc-${icon}` : ""}`}>
      <div className="page-head-main">
        {icon && <span className="page-icon"><Icon name={icon} size={26} /></span>}
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          {lead && <p className="lead">{lead}</p>}
          {right && <div className="page-status">{right}</div>}
        </div>
      </div>
      {Art && <div className="page-art" aria-hidden><Art /></div>}
    </div>
  );
}

export function Kpi({ label, value, hint, tone, glyph, accent }: { label: string; value: ReactNode; hint?: string; tone?: "good" | "bad"; glyph?: string; accent?: string }) {
  return (
    <div className="card kpi kpi-x" style={accent ? ({ "--k": accent } as React.CSSProperties) : undefined}>
      {glyph && <span className="kpi-glyph">{glyph}</span>}
      <div className="label">{label}</div>
      <div className={`value ${tone ? `tone-${tone}` : ""}`}>{value}</div>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export async function api<T>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(url, {
    method: init?.method ?? (init?.body ? "POST" : "GET"),
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export interface Health {
  llm: boolean;
  model: string;
  db: { ok: boolean; nodes?: number; ontologyClasses?: number; violations?: number; error?: string };
}

let healthPromise: Promise<Health> | null = null;
export function useHealth(): Health | null {
  const [h, setH] = useState<Health | null>(null);
  useEffect(() => {
    healthPromise ??= api<Health>("/api/health").catch(() => ({ llm: false, model: "", db: { ok: false, error: "unreachable" } }));
    healthPromise.then(setH);
  }, []);
  return h;
}

export function Status() {
  const h = useHealth();
  if (!h) return <span className="badge">Checking…</span>;
  return (
    <div className="row">
      <span className={`badge ${h.db.ok ? "" : "warn"}`} title={h.db.ok ? `Neo4j · ${h.db.nodes} nodes` : h.db.error}>
        <span className="dot" /> {h.db.ok ? "Database online" : "Database offline"}
      </span>
      <span className={`badge ${h.llm ? "" : "warn"}`} title={h.llm ? `Groq · ${h.model}` : "No Groq API key set (GROQ_API_KEY)"}>
        <span className="dot" /> {h.llm ? "AI online" : "AI offline"}
      </span>
    </div>
  );
}

export function Loading({ text = "Loading…" }: { text?: string }) {
  return (
    <div className="loading small">
      <div className="spinner" />
      {text}
    </div>
  );
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="notice error">{error}</div>;
}

export function Code({ children, label }: { children: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code">
      <div className="code-head">
        <span>{label ?? "Cypher"}</span>
        <button
          className="link-btn"
          onClick={() => {
            navigator.clipboard?.writeText(children);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
        >
          {copied ? "copied" : "copy"}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  );
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return "–";
  if (Array.isArray(v)) return v.map(cell).join(", ");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export function ResultTable({ rows, max = 50 }: { rows: Record<string, unknown>[]; max?: number }) {
  if (!rows.length) return <div className="muted small">No rows.</div>;
  const cols = Object.keys(rows[0]);
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.slice(0, max).map((r, i) => (
            <tr key={i}>{cols.map((c) => <td key={c} className={typeof r[c] === "number" ? "num" : ""}>{cell(r[c])}</td>)}</tr>
          ))}
        </tbody>
      </table>
      {rows.length > max && <div className="muted small" style={{ marginTop: 6 }}>{rows.length - max} more rows not shown.</div>}
    </div>
  );
}

export const SEV_CLASS: Record<string, string> = { Violation: "r-high", Warning: "r-medium", Info: "r-low" };
export const Sev = ({ s }: { s: string }) => <span className={`chip ${SEV_CLASS[s] ?? "src"}`}>{s}</span>;

export const CAT_LABEL: Record<string, string> = {
  design: "Design",
  hardware: "Hardware",
  people: "People",
  documentation: "Documents",
  history: "History",
  quality: "Data quality",
};
export const Cat = ({ c }: { c: string }) => <span className={`chip cat-${c}`}>{CAT_LABEL[c] ?? c}</span>;

export function Empty({ title, text, steps }: { title: string; text: string; steps?: string[] }) {
  return (
    <div className="empty">
      <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="12" cy="5" r="2.4" /><circle cx="5" cy="18" r="2.4" /><circle cx="19" cy="18" r="2.4" />
        <path d="M10.8 7.1 6.2 15.9M13.2 7.1l4.6 8.8M7.4 18h9.2" />
      </svg>
      <h3>{title}</h3>
      <p>{text}</p>
      {steps && (
        <ol className="flow">
          {steps.map((s, i) => <li key={i}><span>{i + 1}</span>{s}</li>)}
        </ol>
      )}
    </div>
  );
}
