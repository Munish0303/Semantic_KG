import type { ReactNode } from "react";

/** Small illustrated banners for the four use-case cards on the home page. Theme-aware via CSS variables. */

function Frame({ children, label }: { children: ReactNode; label: string }) {
  return (
    <svg viewBox="0 0 300 130" className="uc-art-svg" role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
      {children}
    </svg>
  );
}

export function AskArt() {
  return (
    <Frame label="A question in German and the AI's answer">
      <g className="ua-bubble q">
        <rect x="18" y="16" width="176" height="34" rx="12" />
        <text x="32" y="38">Welche Teilanlagen hat PC01?</text>
      </g>
      <g className="ua-bubble a">
        <rect x="96" y="62" width="186" height="54" rx="12" />
        <text x="110" y="80" className="ua-small">3 results · with dictionary</text>
        <rect x="110" y="88" width="44" height="18" rx="5" className="ua-pill" /><text x="132" y="101" className="ua-mono" textAnchor="middle">R101</text>
        <rect x="160" y="88" width="44" height="18" rx="5" className="ua-pill" /><text x="182" y="101" className="ua-mono" textAnchor="middle">M201</text>
        <rect x="210" y="88" width="44" height="18" rx="5" className="ua-pill" /><text x="232" y="101" className="ua-mono" textAnchor="middle">T301</text>
      </g>
      <circle cx="268" cy="30" r="12" className="ua-ok" /><path d="m262 30 4 4 8-8" className="ua-tick" />
    </Frame>
  );
}

export function ImpactArt() {
  const ring = [
    [222, 30, "var(--accent)"], [250, 72, "var(--c-temp)"], [222, 108, "var(--c-solar)"],
    [78, 30, "var(--c-price)"], [50, 72, "var(--c-band)"], [78, 108, "var(--c-bad)"],
  ] as const;
  return (
    <Frame label="A change spreading through connected items">
      <circle cx="150" cy="70" r="44" className="ua-ripple r2" />
      <circle cx="150" cy="70" r="30" className="ua-ripple r1" />
      {ring.map(([x, y], i) => <path key={i} d={`M150 70 L${x} ${y}`} className="ua-edge" />)}
      {ring.map(([x, y, c], i) => <circle key={i} cx={x} cy={y} r="9" fill="var(--surface)" stroke={c} strokeWidth="3" />)}
      <circle cx="150" cy="70" r="18" className="ua-core" />
      <text x="150" y="74" textAnchor="middle" className="ua-core-t">TX-200</text>
    </Frame>
  );
}

export function QualityArt() {
  const rows = [
    ["Tag has no unit", "ua-bad", "✗"],
    ["Serial number missing", "ua-warn", "!"],
    ["Alarm limits in order", "ua-good", "✓"],
  ] as const;
  return (
    <Frame label="A list of data checks with pass and fail marks">
      {rows.map(([t, cls, m], i) => (
        <g key={i} transform={`translate(18 ${14 + i * 36})`}>
          <rect width="200" height="28" rx="8" className="ua-row" />
          <circle cx="16" cy="14" r="8" className={cls} />
          <text x="16" y="18" textAnchor="middle" className="ua-mark">{m}</text>
          <text x="32" y="18" className="ua-rowt">{t}</text>
        </g>
      ))}
      <path d="M258 20 286 32v22c0 17-12 29-28 33-16-4-28-16-28-33V32l28-12Z" className="ua-shield" />
      <path d="m246 54 8 8 16-16" className="ua-shield-tick" />
    </Frame>
  );
}

export function CapabilityArt() {
  const cols = ["R101", "M201", "T301"];
  const grid = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  return (
    <Frame label="A recipe by machine table of ticks and crosses">
      {cols.map((c, i) => <text key={c} x={128 + i * 54} y="20" textAnchor="middle" className="ua-mono">{c}</text>)}
      {["Reaction", "Blending", "Storage"].map((r, j) => (
        <g key={r}>
          <text x="20" y={50 + j * 32} className="ua-rowt">{r}</text>
          {grid[j].map((v, i) => (
            <g key={i}>
              <rect x={106 + i * 54} y={34 + j * 32} width="44" height="24" rx="7" className={v ? "ua-cell-ok" : "ua-cell-no"} />
              <text x={128 + i * 54} y={50 + j * 32} textAnchor="middle" className={v ? "ua-cell-okt" : "ua-cell-not"}>{v ? "✓" : "✗"}</text>
            </g>
          ))}
        </g>
      ))}
    </Frame>
  );
}

export function DictionaryArt() {
  const rows = [
    ["Unit", "Teilanlage", "word"],
    ["NFF", "no fault found", "code"],
    ["HighShearMixing", "⊂ Mixing", "ability"],
  ] as const;
  return (
    <Frame label="Dictionary entries: words, codes and abilities">
      <path d="M150 18v96" className="ua-spine" />
      <rect x="20" y="14" width="260" height="104" rx="12" className="ua-book" />
      {rows.map(([k, v, t], i) => (
        <g key={k} transform={`translate(34 ${26 + i * 30})`}>
          <rect width="232" height="24" rx="7" className="ua-row" />
          <text x="10" y="16" className="ua-mono">{k}</text>
          <text x="124" y="16" className="ua-rowt">{v}</text>
          <rect x="190" y="5" width="36" height="14" rx="7" className="ua-chip" />
          <text x="208" y="15" textAnchor="middle" className="ua-chipt">{t}</text>
        </g>
      ))}
    </Frame>
  );
}

export const UC_ART: Record<string, () => ReactNode> = { ask: AskArt, impact: ImpactArt, quality: QualityArt, capability: CapabilityArt, dictionary: DictionaryArt };

/** Glossary icons + groups. */
const P: Record<string, ReactNode> = {
  graph: <><circle cx="12" cy="5" r="2.4" /><circle cx="5" cy="18" r="2.4" /><circle cx="19" cy="18" r="2.4" /><path d="M10.8 7.1 6.2 15.9M13.2 7.1l4.6 8.8M7.4 18h9.2" /></>,
  book: <path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5v-15ZM5 19.5A1.5 1.5 0 0 0 6.5 21H19M9 7.5h6M9 11h4" />,
  layers: <path d="M12 3 3 8l9 5 9-5-9-5ZM3 12.5l9 5 9-5M3 17l9 5 9-5" />,
  flask: <path d="M9 3h6M10 3v6L4.5 18.2A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.8L14 9V3M7 15h10" />,
  steps: <path d="M4 6h16M4 12h11M4 18h6" />,
  box: <path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9ZM3 7.5l9 4.5 9-4.5M12 12v9" />,
  bolt: <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />,
  code: <path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />,
  shield: <path d="M12 3 19.5 6v6c0 4.6-3.1 8-7.5 9-4.4-1-7.5-4.4-7.5-9V6L12 3ZM8.7 12.2l2.3 2.3 4.4-4.6" />,
  spark: <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" />,
};

export const GLOSS_META: Record<string, { icon: keyof typeof P; group: "Data" | "Plant" | "Tech" }> = {
  "knowledge graph": { icon: "graph", group: "Data" },
  ontology: { icon: "book", group: "Data" },
  "ISA-88": { icon: "layers", group: "Plant" },
  unit: { icon: "flask", group: "Plant" },
  phase: { icon: "steps", group: "Plant" },
  batch: { icon: "box", group: "Plant" },
  capability: { icon: "bolt", group: "Plant" },
  Cypher: { icon: "code", group: "Tech" },
  SHACL: { icon: "shield", group: "Tech" },
  LLM: { icon: "spark", group: "Tech" },
};

export function GlossIcon({ name }: { name: keyof typeof P }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {P[name]}
    </svg>
  );
}
