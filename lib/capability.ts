import "server-only";
import { read } from "./neo4j";
import { capabilityAncestors, getOntology, type Ontology } from "./ontology";

/**
 * Capability matching = ontology reasoning + graph data.
 *  - Subsumption: a module that PROVIDES capability C satisfies a requirement R if C subClassOf* R
 *    (HighShearMixing satisfies Agitation and Mixing; plain Agitation does NOT satisfy HighShearMixing).
 *  - Parameter rule: annotated on the capability class in the ontology (requirementParameter, limitProperty,
 *    comparison), inherited by subclasses: e.g. Heating: sp_temperature_c <= PROVIDES.maxTemperatureC.
 */

export interface Requirement {
  step: string; // phase id or free-text step
  name: string; // phase name
  capability: string;
  value: number | null; // setpoint
  param: string | null;
}

export interface Provision {
  unit: string;
  em: string;
  capability: string;
  limits: Record<string, number>;
}

export interface StepCheck {
  step: string;
  name: string;
  capability: string;
  value: number | null;
  param: string | null;
  ok: boolean;
  by: string | null; // module that satisfies it
  reason: string;
}

export const PROVISIONS_CYPHER = `MATCH (u:Unit)-[:CONTAINS]->(em:EquipmentModule)-[p:PROVIDES]->(c:Capability)
RETURN u.id AS unit, em.id AS em, c.name AS capability, properties(p) AS limits ORDER BY unit, em`;

export const REQUIREMENTS_CYPHER = `MATCH (r:MasterRecipe)-[:HAS_UNIT_PROCEDURE]->(up:UnitProcedure)-[:RUNS_ON]->(home:Unit),
      (up)-[:HAS_OPERATION]->(:Operation)-[:HAS_PHASE]->(ph:Phase)-[:REQUIRES]->(c:Capability)
RETURN r.id AS recipe, r.name AS recipeName, up.id AS up, up.name AS upName, home.id AS homeUnit,
       ph.id AS phase, ph.name AS phaseName, c.name AS capability,
       ph['sp_' + coalesce(c.requirementParameter, '_none')] AS value, c.requirementParameter AS param
ORDER BY recipe, up, ph.startMin`;

export async function provisions(): Promise<Provision[]> {
  return (await read(PROVISIONS_CYPHER)) as unknown as Provision[];
}

function ruleFor(o: Ontology, capability: string) {
  const c = o.classes.find((x) => x.name === capability);
  return c ? { param: c.reqParam, limit: c.limitProp, cmp: c.comparison } : { param: null, limit: null, cmp: null };
}

export function checkStep(o: Ontology, req: Requirement, provs: Provision[]): StepCheck {
  const base = { step: req.step, name: req.name, capability: req.capability, value: req.value, param: req.param };
  const rule = ruleFor(o, req.capability);
  const candidates = provs.filter((p) => capabilityAncestors(o, p.capability).includes(req.capability));
  if (!candidates.length) {
    const near = provs.filter((p) => capabilityAncestors(o, req.capability).includes(p.capability));
    const hint = near.length ? ` (${near[0].em} provides ${near[0].capability}, which is more general)` : "";
    return { ...base, ok: false, by: null, reason: `No module provides ${req.capability} or a subclass${hint}` };
  }
  if (req.value == null || !rule.limit) {
    const c = candidates[0];
    return { ...base, ok: true, by: c.em, reason: `${c.em} provides ${c.capability}${c.capability !== req.capability ? ` (subclass of ${req.capability})` : ""}` };
  }
  for (const c of candidates) {
    const lim = c.limits[rule.limit];
    if (lim == null) return { ...base, ok: true, by: c.em, reason: `${c.em} provides ${c.capability} (no limit recorded)` };
    const ok = rule.cmp === ">=" ? req.value >= lim : req.value <= lim;
    if (ok) {
      return { ...base, ok: true, by: c.em, reason: `${c.em}: ${c.capability} ${rule.limit} ${lim} covers ${req.value}` };
    }
  }
  const c = candidates[0];
  const lim = c.limits[rule.limit];
  return {
    ...base, ok: false, by: null,
    reason: `${c.em} provides ${c.capability}, but ${rule.limit} = ${lim} ${rule.cmp === ">=" ? ">" : "<"} required ${req.value}`,
  };
}

export interface UnitFit {
  unit: string;
  checks: StepCheck[];
  gaps: number;
}

export function fitUnits(o: Ontology, reqs: Requirement[], provs: Provision[]): UnitFit[] {
  const units = [...new Set(provs.map((p) => p.unit))];
  return units
    .map((u) => {
      const checks = reqs.map((r) => checkStep(o, r, provs.filter((p) => p.unit === u)));
      return { unit: u, checks, gaps: checks.filter((c) => !c.ok).length };
    })
    .sort((a, b) => a.gaps - b.gaps || a.unit.localeCompare(b.unit));
}

export interface MatrixRow {
  recipe: string;
  recipeName: string;
  up: string;
  upName: string;
  homeUnit: string;
  fits: UnitFit[];
}

/** For every unit procedure of every recipe: which units could run it? */
export async function recipeMatrix(): Promise<{ rows: MatrixRow[]; units: string[]; provisions: Provision[] }> {
  const [o, provs, reqRows] = await Promise.all([getOntology(), provisions(), read(REQUIREMENTS_CYPHER)]);
  const groups = new Map<string, MatrixRow & { reqs: Requirement[] }>();
  for (const r of reqRows) {
    const k = r.up as string;
    if (!groups.has(k)) {
      groups.set(k, { recipe: r.recipe as string, recipeName: r.recipeName as string, up: k, upName: r.upName as string, homeUnit: r.homeUnit as string, fits: [], reqs: [] });
    }
    groups.get(k)!.reqs.push({
      step: r.phase as string, name: r.phaseName as string, capability: r.capability as string,
      value: (r.value as number | null) ?? null, param: (r.param as string | null) ?? null,
    });
  }
  const units = [...new Set(provs.map((p) => p.unit))].sort();
  const rows = [...groups.values()].map(({ reqs, ...g }) => {
    const fits = fitUnits(o, reqs, provs);
    return { ...g, fits: units.map((u) => fits.find((f) => f.unit === u)!) };
  });
  return { rows, units, provisions: provs };
}

/** Setpoint change on a recipe phase: is it still inside the capability of its equipment module? */
export async function checkPhaseChange(phaseId: string, newValue: number) {
  const o = await getOntology();
  const [ph] = await read(
    `MATCH (ph:Phase {id: $id})-[:REQUIRES]->(c:Capability), (ph)-[:RUNS_ON]->(em:EquipmentModule)<-[:CONTAINS]-(u:Unit)
     RETURN ph.id AS id, ph.name AS name, c.name AS capability, c.requirementParameter AS param, em.id AS em, u.id AS unit`,
    { id: phaseId },
  );
  if (!ph) throw new Error(`Phase ${phaseId} not found`);
  const provs = (await provisions()).filter((p) => p.em === ph.em);
  const check = checkStep(o, { step: ph.id as string, name: ph.name as string, capability: ph.capability as string, value: newValue, param: ph.param as string }, provs);
  return { ...check, em: ph.em as string, unit: ph.unit as string };
}
