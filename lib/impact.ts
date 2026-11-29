import "server-only";
import { read, type Row } from "./neo4j";
import { getOntology, type Ontology } from "./ontology";

/**
 * Ontology-driven change-impact analysis.
 *
 * The traversal has NO hard-coded relationship list. For every relationship type it reads the ontology:
 *   p:impactDirection  forward  -> a change of the start node affects the end node
 *                      reverse  -> a change of the end node affects the start node
 *                      none     -> impact does not travel along it
 *   p:impactBoundary   classes the traversal never enters (Enterprise, Site, Area)
 *   p:impactCategory   report section for each reached class
 *   p:validFrom/ToProperty + p:timeProperty  time windows: after crossing INSTALLED_AT {from, to}, history
 *                      records (phase runs, alarms, batches, work orders) only count inside that window.
 */

export type ChangeType = "modify" | "replace" | "remove";

export interface ImpactNode {
  eid: string;
  key: string; // "Label:id"
  label: string;
  id: string;
  name: string;
  category: string;
  depth: number;
  via: { from: string; rel: string; dir: "forward" | "reverse" } | null;
  inScope?: boolean;
}

export interface ImpactResult {
  target: { key: string; label: string; id: string; name: string; props: Row };
  changeType: ChangeType;
  includeHistory: boolean;
  nodes: ImpactNode[];
  byCategory: Record<string, number>;
  rulesUsed: { rel: string; direction: string }[];
  window: string | null;
  truncated: boolean;
  ms: number;
}

const DISPLAY_SKIP = ["Equipment", "Resource", "Class"];
const MAX_DEPTH = 12;
const MAX_NODES = 500;

function primaryLabel(labels: string[]): string {
  return labels.find((l) => !DISPLAY_SKIP.includes(l)) ?? labels[0];
}
const ident = (p: Row) => String(p.id ?? p.serial ?? p.title ?? p.name ?? "?");
const nameOf = (p: Row) => String(p.name ?? p.title ?? p.message ?? p.model ?? "");

export function parseKey(key: string): { label: string; id: string } {
  const i = key.indexOf(":");
  return { label: key.slice(0, i), id: key.slice(i + 1) };
}

function keyMatch(label: string) {
  const prop = label === "PhysicalDevice" ? "serial" : "id";
  return `MATCH (t:\`${label.replace(/`/g, "")}\` {${prop}: $id})`;
}

export async function analyseImpact(targetKey: string, changeType: ChangeType, includeHistory: boolean): Promise<ImpactResult> {
  const t0 = Date.now();
  const onto = await getOntology();
  const { label, id } = parseKey(targetKey);
  const start = await read(`${keyMatch(label)} RETURN elementId(t) AS eid, labels(t) AS labels, properties(t) AS props`, { id });
  if (!start.length) throw new Error(`Target ${targetKey} not found in the graph`);
  const s = start[0];

  const dirOf = new Map(onto.properties.map((p) => [p.neo4jType, p]));
  const classByLabel = new Map(onto.classes.filter((c) => c.neo4jLabel).map((c) => [c.neo4jLabel!, c]));
  const boundary = new Set(onto.classes.filter((c) => c.impactBoundary && c.neo4jLabel).map((c) => c.neo4jLabel!));
  const types = onto.properties.filter((p) => p.impactDirection !== "none").map((p) => p.neo4jType);
  const catOf = (labels: string[]) => {
    for (const l of labels) {
      const c = classByLabel.get(l);
      if (c?.impactCategory && l !== "Equipment") return c.impactCategory;
    }
    return classByLabel.get(labels[0])?.impactCategory ?? "design";
  };
  const timePropOf = (labels: string[]) => labels.map((l) => classByLabel.get(l)?.timeProperty).find(Boolean) ?? null;

  const nodes = new Map<string, ImpactNode>();
  const windows = new Map<string, { from: string; to: string | null } | null>();
  const add = (eid: string, labels: string[], props: Row, depth: number, via: ImpactNode["via"], inScope = false) => {
    const lab = primaryLabel(labels);
    nodes.set(eid, {
      eid, label: lab, id: ident(props), name: nameOf(props), key: `${lab}:${ident(props)}`,
      category: catOf(labels), depth, via, inScope,
    });
  };

  add(s.eid as string, s.labels as string[], s.props as Row, 0, null, true);
  windows.set(s.eid as string, null);
  let frontier = [s.eid as string];

  // "remove": the change includes everything the target contains (its descendants are part of the change)
  if (changeType === "remove" && (s.labels as string[]).includes("Equipment")) {
    const desc = await read(`MATCH (t) WHERE elementId(t) = $eid MATCH (t)-[:CONTAINS*]->(d)
                             RETURN elementId(d) AS eid, labels(d) AS labels, properties(d) AS props`, { eid: s.eid });
    for (const d of desc) {
      add(d.eid as string, d.labels as string[], d.props as Row, 0, { from: targetKey, rel: "CONTAINS", dir: "forward" }, true);
      windows.set(d.eid as string, null);
      frontier.push(d.eid as string);
    }
  }

  let truncated = false;
  for (let depth = 1; depth <= MAX_DEPTH && frontier.length; depth++) {
    const rows = await read(
      `UNWIND $frontier AS fid
       MATCH (n) WHERE elementId(n) = fid
       MATCH (n)-[r]-(m)
       WHERE type(r) IN $types AND NOT m:Resource
       RETURN fid, elementId(m) AS mid, type(r) AS t, elementId(startNode(r)) = fid AS outgoing,
              labels(m) AS labels, properties(m) AS props, properties(r) AS rprops`,
      { frontier, types },
    );
    const next: string[] = [];
    for (const r of rows) {
      const mid = r.mid as string;
      if (nodes.has(mid)) continue;
      const prop = dirOf.get(r.t as string)!;
      const ok = (prop.impactDirection === "forward" && r.outgoing) || (prop.impactDirection === "reverse" && !r.outgoing);
      if (!ok) continue;
      const labels = r.labels as string[];
      if (labels.some((l) => boundary.has(l))) continue;
      const cat = catOf(labels);
      if (!includeHistory && cat === "history") continue;

      // time window: set when crossing a relationship with validity properties, inherited downstream
      let win = windows.get(r.fid as string) ?? null;
      if (prop.validFrom) {
        const rp = r.rprops as Row;
        if (rp[prop.validFrom]) win = { from: String(rp[prop.validFrom]), to: rp[prop.validTo ?? "to"] ? String(rp[prop.validTo ?? "to"]) : null };
      }
      const tp = timePropOf(labels);
      if (win && tp) {
        const t = (r.props as Row)[tp];
        if (t) {
          const ts = Date.parse(String(t));
          if (ts < Date.parse(win.from) || (win.to && ts >= Date.parse(win.to))) continue;
          win = null; // the window filters the first time-stamped records only; genealogy beyond them is not cut
        }
      }
      const from = nodes.get(r.fid as string)!;
      add(mid, labels, r.props as Row, depth, { from: from.key, rel: r.t as string, dir: prop.impactDirection as "forward" | "reverse" });
      windows.set(mid, win);
      next.push(mid);
      if (nodes.size >= MAX_NODES) {
        truncated = true;
        break;
      }
    }
    if (truncated) break;
    frontier = next;
  }

  const list = [...nodes.values()];
  const byCategory: Record<string, number> = {};
  for (const n of list) if (!n.inScope) byCategory[n.category] = (byCategory[n.category] ?? 0) + 1;
  const used = new Set(list.map((n) => n.via?.rel).filter(Boolean) as string[]);
  const tw = [...windows.values()].find(Boolean);
  return {
    target: { key: targetKey, label, id, name: nameOf(s.props as Row), props: s.props as Row },
    changeType, includeHistory, nodes: list, byCategory,
    rulesUsed: onto.properties.filter((p) => used.has(p.neo4jType)).map((p) => ({ rel: p.neo4jType, direction: p.impactDirection })),
    window: tw ? `${tw.from.slice(0, 10)} to ${tw.to ? tw.to.slice(0, 10) : "today"}` : null,
    truncated, ms: Date.now() - t0,
  };
}

/** Path from the target to a node, following the 'via' links. */
export function pathTo(result: ImpactResult, key: string): string[] {
  const byKey = new Map(result.nodes.map((n) => [n.key, n]));
  const steps: string[] = [];
  let cur = byKey.get(key);
  let guard = 0;
  while (cur && cur.via && guard++ < 20) {
    steps.unshift(`${cur.via.from} -[${cur.via.rel}]- ${cur.key}`);
    cur = byKey.get(cur.via.from);
  }
  return steps;
}

/** Target catalogue for pickers and for the LLM entity linking. */
export async function catalog(): Promise<{ key: string; label: string; name: string }[]> {
  const rows = await read(`
    MATCH (n) WHERE (n:Equipment AND NOT n:Enterprise AND NOT n:Site AND NOT n:Area) OR n:DeviceModel OR n:PhysicalDevice
       OR n:MasterRecipe OR n:Phase OR n:Material OR n:Tag OR n:Role OR n:Document
    WITH n, [l IN labels(n) WHERE NOT l IN ['Equipment']][0] AS label
    RETURN label, coalesce(n.id, n.serial) AS id, coalesce(n.name, n.title, n.model, n.description, '') AS name
    ORDER BY label, id`);
  return rows.map((r) => ({ key: `${r.label}:${r.id}`, label: r.label as string, name: r.name as string }));
}

export function impactRulesTable(o: Ontology) {
  return o.properties.map((p) => ({ rel: p.neo4jType, direction: p.impactDirection, pattern: p.patterns[0] ?? "" }));
}
