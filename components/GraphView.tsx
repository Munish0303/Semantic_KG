"use client";

import { useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";

export interface GNode { id: string; labels: string[]; props: Record<string, unknown> }
export interface GRel { id: string; type: string; start: string; end: string; props: Record<string, unknown>; virtual?: boolean }
export interface GraphData { nodes: GNode[]; rels: GRel[] }

type Kind = "data" | "class" | "property" | "concept" | "scheme" | "violation";
const KIND: Record<Kind, { color: string; legend: string }> = {
  data: { color: "#57a7e2", legend: "Plant data" },
  class: { color: "#a5d84f", legend: "Dictionary: class / capability" },
  property: { color: "#c990c0", legend: "Dictionary: link type (ObjectProperty)" },
  concept: { color: "#f5c45a", legend: "Dictionary: code (SKOS Concept)" },
  scheme: { color: "#f79767", legend: "Dictionary: code list (ConceptScheme)" },
  violation: { color: "#f16667", legend: "Validation finding" },
};
const R = 30;
const HIDDEN_LABELS = new Set(["Resource", "_Data"]);

function kindOf(n: GNode): Kind {
  const l = n.labels;
  if (l.includes("Violation")) return "violation";
  if (l.includes("ObjectProperty")) return "property";
  if (l.includes("ConceptScheme")) return "scheme";
  if (l.includes("Concept")) return "concept";
  if (l.includes("Class")) return "class";
  return "data";
}

function caption(n: GNode): string {
  const p = n.props;
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  switch (kindOf(n)) {
    case "violation": return s(p.id);
    case "concept": return s(p.notation ?? p.name);
    case "data": return s(p.name).length && s(p.name).length <= 24 ? s(p.name) : s(p.id ?? p.name);
    default: return s(p.name ?? p.id);
  }
}

/** Up to 3 short lines: breaks at spaces and camelCase, hyphenates long words (like Neo4j Browser). */
function wrap(text: string, max = 10): string[] {
  // camelCase parts of one word join without a space; separate words join with one
  const tokens: { t: string; sep: string }[] = [];
  text.split(/\s+/).filter(Boolean).forEach((word, wi) =>
    word.split(/(?<=[a-z])(?=[A-Z])/).forEach((t, pi) => tokens.push({ t, sep: pi ? "" : wi ? " " : "" })));
  const lines: string[] = [];
  let cur = "";
  for (const tok of tokens) {
    let w = tok.t;
    if (cur && (cur + tok.sep + w).length <= max) { cur += tok.sep + w; continue; }
    if (cur) { lines.push(cur); cur = ""; }
    while (w.length > max) {
      lines.push(w.slice(0, max - 1) + "-");
      w = w.slice(max - 1);
    }
    cur = w;
  }
  if (cur) lines.push(cur);
  if (lines.length > 3) return [...lines.slice(0, 2), lines[2].slice(0, max - 1) + "…"];
  return lines;
}

type P = { x: number; y: number };

/** Deterministic force layout (Fruchterman-Reingold + gravity), so the same data always gives the same picture. */
function layout(nodes: GNode[], rels: GRel[]): P[] {
  const n = nodes.length;
  if (!n) return [];
  const idx = new Map(nodes.map((x, i) => [x.id, i]));
  // each edge needs room for both circles plus its label (≈6.4 px per character at 9.5 px monospace)
  const edges = rels.map((r) => [idx.get(r.start)!, idx.get(r.end)!, 2 * R + 30 + r.type.length * 6.4] as const).filter(([a, b]) => a !== b);
  const k = 92;
  const pos: P[] = nodes.map((_, i) => {
    const a = (2 * Math.PI * i) / n;
    const r = 60 + 14 * Math.sqrt(n) * (1 + (i % 3) * 0.15);
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  });
  let t = 80;
  for (let it = 0; it < 600; it++) {
    const d: P[] = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = pos[i].x - pos[j].x, dy = pos[i].y - pos[j].y;
        let dist = Math.hypot(dx, dy);
        if (dist < 0.01) { dx = 0.1 * (i - j); dy = 0.1; dist = Math.hypot(dx, dy); }
        const f = (k * k) / dist + (dist < 2.6 * R ? 4 * (2.6 * R - dist) : 0);
        d[i].x += (dx / dist) * f; d[i].y += (dy / dist) * f;
        d[j].x -= (dx / dist) * f; d[j].y -= (dy / dist) * f;
      }
    }
    for (const [a, b, need] of edges) {
      const dx = pos[a].x - pos[b].x, dy = pos[a].y - pos[b].y;
      const dist = Math.max(Math.hypot(dx, dy), 0.01);
      const f = (dist * dist) / k - (dist < need ? 6 * (need - dist) : 0);
      d[a].x -= (dx / dist) * f; d[a].y -= (dy / dist) * f;
      d[b].x += (dx / dist) * f; d[b].y += (dy / dist) * f;
    }
    for (let i = 0; i < n; i++) {
      // gravity keeps unlinked nodes close; stronger vertically so the picture fits a wide canvas
      d[i].x -= pos[i].x * 0.45; d[i].y -= pos[i].y * 1.3;
      const len = Math.max(Math.hypot(d[i].x, d[i].y), 0.01);
      const step = Math.min(len, t);
      pos[i].x += (d[i].x / len) * step; pos[i].y += (d[i].y / len) * step;
    }
    t = Math.max(1.5, t * 0.992);
  }
  return pos;
}

function fmt(v: unknown): string {
  if (Array.isArray(v)) return v.map(fmt).join(", ");
  if (v && typeof v === "object") return JSON.stringify(v);
  const s = String(v);
  return s.length > 220 ? s.slice(0, 219) + "…" : s;
}

const ORDER = ["name", "id", "notation", "labelEn", "labelDe", "synonymsEn", "synonymsDe", "neo4jLabel", "neo4jType", "definition", "reading"];
function sortedProps(p: Record<string, unknown>) {
  return Object.entries(p)
    .filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && !v.length))
    .sort(([a], [b]) => {
      const ia = ORDER.indexOf(a), ib = ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    });
}

type Sel = { kind: "node" | "rel"; id: string } | null;

/** Neo4j-Browser-style picture of a query result: circles per node, labelled arrows per relationship. */
export function GraphView({ data, height = 480 }: { data: GraphData; height?: number }) {
  const init = useMemo(() => layout(data.nodes, data.rels), [data]);
  const [pos, setPos] = useState<P[]>(init);
  const [sel, setSel] = useState<Sel>(null);
  const [hover, setHover] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ i: number; moved: boolean } | null>(null);

  const idx = useMemo(() => new Map(data.nodes.map((n, i) => [n.id, i])), [data]);
  const box = useMemo(() => {
    if (!init.length) return "0 0 100 100";
    const pad = R + 40;
    const xs = init.map((p) => p.x), ys = init.map((p) => p.y);
    // never zoom in past a Neo4j-Browser-like size: small graphs stay centred at normal scale
    const minX = Math.min(...xs) - pad, maxX = Math.max(...xs) + pad, minY = Math.min(...ys) - pad, maxY = Math.max(...ys) + pad;
    const w = Math.max(maxX - minX, 820), h = Math.max(maxY - minY, (820 * height) / 900);
    return `${(minX + maxX - w) / 2} ${(minY + maxY - h) / 2} ${w} ${h}`;
  }, [init, height]);

  // parallel relationships between the same two nodes get separate curves
  const lanes = useMemo(() => {
    const groups = new Map<string, GRel[]>();
    for (const r of data.rels) {
      const key = [r.start, r.end].sort().join("|");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(r);
    }
    const out = new Map<string, number>();
    for (const g of groups.values()) g.forEach((r, i) => out.set(r.id, (i - (g.length - 1) / 2) * 34));
    return out;
  }, [data]);

  const toSvg = (e: RPointerEvent) => {
    const m = svgRef.current?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };
  const onMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toSvg(e);
    if (!p) return;
    d.moved = true;
    setPos((old) => old.map((q, i) => (i === d.i ? p : q)));
  };

  const kinds = [...new Set(data.nodes.map(kindOf))];
  const hasVirtual = data.rels.some((r) => r.virtual);
  const selNode = sel?.kind === "node" ? data.nodes.find((n) => n.id === sel.id) : null;
  const selRel = sel?.kind === "rel" ? data.rels.find((r) => r.id === sel.id) : null;
  const nodeName = (id: string) => { const n = data.nodes[idx.get(id)!]; return n ? caption(n) : "?"; };
  const linked = (r: GRel) => hover === r.start || hover === r.end || (sel?.kind === "node" && (sel.id === r.start || sel.id === r.end));

  if (!data.nodes.length) return <div className="notice">The query returned no nodes.</div>;

  return (
    <div className="ngraph">
      <div className="ngraph-canvas">
        <svg ref={svgRef} viewBox={box} style={{ height }} role="img" aria-label="Graph of nodes and relationships"
          onPointerMove={onMove} onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { drag.current = null; }}
          onClick={(e) => { if (e.target === svgRef.current) setSel(null); }}>
          <defs>
            {(["e", "v", "h"] as const).map((m) => (
              <marker key={m} id={`ng-arrow-${m}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" className={`ngraph-arrow ${m}`} />
              </marker>
            ))}
          </defs>
          {data.rels.map((r) => {
            const a = pos[idx.get(r.start)!], b = pos[idx.get(r.end)!];
            if (!a || !b || r.start === r.end) return null;
            const off = lanes.get(r.id) ?? 0;
            // normal of the canonical direction, so A->B and B->A lanes do not overlap
            const [p, q] = r.start < r.end ? [a, b] : [b, a];
            const len = Math.max(Math.hypot(q.x - p.x, q.y - p.y), 0.01);
            const nx = -(q.y - p.y) / len, ny = (q.x - p.x) / len;
            const c = { x: (a.x + b.x) / 2 + nx * off * 2, y: (a.y + b.y) / 2 + ny * off * 2 };
            const toward = (from: P, to: P, dist: number) => {
              const l = Math.max(Math.hypot(to.x - from.x, to.y - from.y), 0.01);
              return { x: from.x + ((to.x - from.x) / l) * dist, y: from.y + ((to.y - from.y) / l) * dist };
            };
            const s = toward(a, c, R + 1), e = toward(b, c, R + 2);
            const mid = { x: 0.25 * s.x + 0.5 * c.x + 0.25 * e.x, y: 0.25 * s.y + 0.5 * c.y + 0.25 * e.y };
            let ang = (Math.atan2(e.y - s.y, e.x - s.x) * 180) / Math.PI;
            if (ang > 90 || ang < -90) ang += 180;
            const on = sel?.id === r.id || linked(r);
            const cls = `ngraph-edge ${r.virtual ? "virtual" : ""} ${on ? "on" : ""}`;
            return (
              <g key={r.id} className={cls} onClick={(ev) => { ev.stopPropagation(); setSel({ kind: "rel", id: r.id }); }}>
                <path d={`M${s.x},${s.y} Q${c.x},${c.y} ${e.x},${e.y}`} className="hit" />
                <path d={`M${s.x},${s.y} Q${c.x},${c.y} ${e.x},${e.y}`} className="line" markerEnd={`url(#ng-arrow-${on ? "h" : r.virtual ? "v" : "e"})`} />
                <text x={mid.x} y={mid.y} dy={-4} transform={`rotate(${ang} ${mid.x} ${mid.y})`} className="ngraph-rel">{r.type}</text>
              </g>
            );
          })}
          {data.nodes.map((n, i) => {
            const p = pos[i];
            const k = kindOf(n);
            const lines = wrap(caption(n));
            const isSel = sel?.kind === "node" && sel.id === n.id;
            return (
              <g key={n.id} transform={`translate(${p.x},${p.y})`} className={`ngraph-node ${isSel ? "sel" : ""}`}
                onPointerDown={(e) => { e.stopPropagation(); (e.target as Element).setPointerCapture?.(e.pointerId); drag.current = { i, moved: false }; }}
                onPointerUp={(e) => { e.stopPropagation(); const d = drag.current; drag.current = null; if (!d?.moved) setSel(isSel ? null : { kind: "node", id: n.id }); }}
                onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover(null)}>
                {isSel && <circle r={R + 6} className="ring" />}
                <circle r={R} fill={KIND[k].color} />
                <text className="ngraph-cap" textAnchor="middle">
                  {lines.map((l, j) => <tspan key={j} x={0} y={(j - (lines.length - 1) / 2) * 11.5 + 3.8}>{l}</tspan>)}
                </text>
                <title>{`${n.labels.filter((l) => !HIDDEN_LABELS.has(l)).map((l) => ":" + l).join("")} ${caption(n)}`}</title>
              </g>
            );
          })}
        </svg>
        <div className="legend">
          {kinds.map((k) => <span key={k}><i style={{ background: KIND[k].color, borderRadius: "50%" }} />{KIND[k].legend}</span>)}
          {hasVirtual && <span><i className="ngraph-dash" />dashed = matched by value in the app, not stored</span>}
          <span className="muted">Drag to move · click for properties</span>
        </div>
      </div>

      <aside className="ngraph-panel">
        {!selNode && !selRel && <p className="muted small" style={{ margin: 0 }}>Click a node or a relationship to see what is stored on it, like the property panel in Neo4j Browser.</p>}
        {selNode && (
          <>
            <div className="ngraph-labels">
              {selNode.labels.filter((l) => !HIDDEN_LABELS.has(l)).map((l) => <span key={l} className="ngraph-label" style={{ background: KIND[kindOf(selNode)].color }}>{l}</span>)}
              {selNode.labels.includes("Resource") && <span className="ngraph-label ghost" title="n10s puts :Resource on everything it imported">Resource</span>}
            </div>
            <dl className="ngraph-props">
              {sortedProps(selNode.props).map(([key, v]) => <div key={key}><dt>{key}</dt><dd>{fmt(v)}</dd></div>)}
            </dl>
          </>
        )}
        {selRel && (
          <>
            <div className="ngraph-labels"><span className={`ngraph-label rel ${selRel.virtual ? "ghost" : ""}`}>{selRel.type}</span></div>
            <p className="small" style={{ margin: "0 0 8px" }}><b>{nodeName(selRel.start)}</b> → <b>{nodeName(selRel.end)}</b></p>
            {selRel.virtual
              ? <p className="small muted" style={{ margin: 0 }}>Not stored in the database. The app makes this link by matching values ({selRel.type}).</p>
              : sortedProps(selRel.props).length
                ? <dl className="ngraph-props">{sortedProps(selRel.props).map(([key, v]) => <div key={key}><dt>{key}</dt><dd>{fmt(v)}</dd></div>)}</dl>
                : <p className="small muted" style={{ margin: 0 }}>A stored relationship with no properties.</p>}
          </>
        )}
      </aside>
    </div>
  );
}
