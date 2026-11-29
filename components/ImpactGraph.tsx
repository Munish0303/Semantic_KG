"use client";

import { useMemo, useState } from "react";

export interface GNode {
  key: string;
  label: string;
  id: string;
  name: string;
  category: string;
  depth: number;
  via: { from: string; rel: string; dir: string } | null;
  inScope?: boolean;
}

const COLOR: Record<string, string> = {
  design: "var(--accent)",
  hardware: "var(--c-temp)",
  people: "var(--c-price)",
  documentation: "var(--c-solar)",
  quality: "var(--c-bad)",
  history: "var(--c-band)",
};
const LABEL: Record<string, string> = {
  design: "Design (recipes, equipment)",
  hardware: "Hardware",
  people: "People",
  documentation: "Documents",
  quality: "Data problems",
  history: "Past production",
};
const CAT_ORDER = ["design", "hardware", "documentation", "people", "quality", "history"];
const COL_W = 168;
const ROW_H = 26;
const PAD_T = 30;

/**
 * Layered impact graph: one column per traversal hop, nodes coloured by impact category.
 * History records are folded into one summary node per label and hop so the picture stays readable.
 */
export function ImpactGraph({ nodes, targetKey }: { nodes: GNode[]; targetKey: string }) {
  const [hover, setHover] = useState<string | null>(null);

  const layout = useMemo(() => {
    // fold history
    const shown: (GNode & { count?: number })[] = [];
    const folded = new Map<string, GNode & { count: number; members: string[] }>();
    const alias = new Map<string, string>();
    for (const n of nodes) {
      if (n.category === "history" && !n.inScope) {
        const k = `hist:${n.label}:${n.depth}`;
        if (!folded.has(k)) folded.set(k, { ...n, key: k, id: n.label, name: "", count: 0, members: [] });
        const f = folded.get(k)!;
        f.count++;
        f.members.push(n.id);
        alias.set(n.key, k);
      } else shown.push(n);
    }
    // a folded node's "via" = via of its first member, mapped through aliases
    for (const f of folded.values()) shown.push(f);
    const resolve = (k: string) => alias.get(k) ?? k;

    const cols = new Map<number, (GNode & { count?: number })[]>();
    for (const n of shown) {
      const d = n.inScope ? 0 : n.depth;
      if (!cols.has(d)) cols.set(d, []);
      cols.get(d)!.push(n);
    }
    const pos = new Map<string, { x: number; y: number }>();
    let maxRows = 0;
    const depths = [...cols.keys()].sort((a, b) => a - b);
    depths.forEach((d, ci) => {
      const col = cols.get(d)!.sort(
        (a, b) => (a.key === targetKey ? -1 : b.key === targetKey ? 1 : 0) ||
          CAT_ORDER.indexOf(a.category) - CAT_ORDER.indexOf(b.category) || a.label.localeCompare(b.label) || a.id.localeCompare(b.id),
      );
      maxRows = Math.max(maxRows, col.length);
      col.forEach((n, ri) => pos.set(n.key, { x: 12 + ci * COL_W, y: PAD_T + ri * ROW_H }));
    });
    const edges: { a: string; b: string; rel: string }[] = [];
    const seen = new Set<string>();
    for (const n of nodes) {
      if (!n.via) continue;
      const a = resolve(n.via.from);
      const b = resolve(n.key);
      const k = `${a}>${b}`;
      if (a === b || seen.has(k) || !pos.has(a) || !pos.has(b)) continue;
      seen.add(k);
      edges.push({ a, b, rel: n.via.rel });
    }
    return { shown, pos, edges, width: 12 + depths.length * COL_W, height: PAD_T + maxRows * ROW_H + 10, depths };
  }, [nodes, targetKey]);

  const hot = useMemo(() => {
    if (!hover) return null;
    const s = new Set([hover]);
    // walk back to the target
    const parent = new Map(layout.edges.map((e) => [e.b, e.a]));
    let cur = hover;
    let g = 0;
    while (parent.has(cur) && g++ < 20) {
      cur = parent.get(cur)!;
      s.add(cur);
    }
    return s;
  }, [hover, layout]);

  const nodeW = COL_W - 26;
  return (
    <div className="igraph">
      <div className="hint-box" style={{ marginBottom: 10 }}>
        <b>How to read this:</b> the changed item is on the far left. Each column to the right is one more link away from it.
        Colour shows the kind of thing. <b>Hover over any box</b> to highlight the chain that connects it to the change.
      </div>
      <svg width={layout.width} height={layout.height} role="img" aria-label="Impact graph">
        {layout.depths.map((d, i) => (
          <text key={d} x={12 + i * COL_W} y={16} className="igraph-col">{d === 0 ? "what changes" : d === 1 ? "1 link away" : `${d} links away`}</text>
        ))}
        {layout.edges.map((e) => {
          const a = layout.pos.get(e.a)!;
          const b = layout.pos.get(e.b)!;
          const on = hot?.has(e.a) && hot?.has(e.b);
          const x1 = a.x + nodeW;
          const y1 = a.y + 9;
          const x2 = b.x;
          const y2 = b.y + 9;
          const mx = (x1 + x2) / 2;
          return (
            <path key={`${e.a}>${e.b}`} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}
              className={`igraph-edge ${on ? "on" : hot ? "dim" : ""}`}>
              <title>{e.rel}</title>
            </path>
          );
        })}
        {layout.shown.map((n) => {
          const p = layout.pos.get(n.key)!;
          const isT = n.key === targetKey;
          const count = (n as { count?: number }).count;
          const text = count ? `${count} × ${n.label}` : n.id;
          return (
            <g key={n.key} transform={`translate(${p.x},${p.y})`} className={`igraph-node ${hot && !hot.has(n.key) ? "dim" : ""}`}
              onMouseEnter={() => setHover(n.key)} onMouseLeave={() => setHover(null)}>
              <rect width={nodeW} height={19} rx={6} fill={isT ? COLOR[n.category] : "var(--surface)"} stroke={COLOR[n.category] ?? "var(--border)"}
                strokeWidth={isT ? 0 : 1.3} strokeDasharray={count ? "3 2" : undefined} />
              <circle cx={9} cy={9.5} r={3.2} fill={isT ? "var(--accent-text)" : COLOR[n.category]} />
              <text x={17} y={13.5} className={`igraph-text ${isT ? "t" : ""}`}>{text.length > 19 ? text.slice(0, 18) + "…" : text}</text>
              <title>{`${n.label}: ${n.id}${n.name && n.name !== n.id ? ` (${n.name})` : ""}${n.via ? `\nvia ${n.via.rel} (${n.via.dir})` : ""}${count ? `\n${(n as unknown as { members: string[] }).members.slice(0, 12).join(", ")}${count > 12 ? " …" : ""}` : ""}`}</title>
            </g>
          );
        })}
      </svg>
      <div className="legend">
        {CAT_ORDER.map((c) => <span key={c}><i style={{ background: COLOR[c] }} />{LABEL[c]}</span>)}
        <span className="muted">Dashed box = several past records grouped together.</span>
      </div>
    </div>
  );
}
