import "server-only";
import neo4j, { type Driver, isInt, isDateTime, isDate, isNode, isRelationship, isPath, isDuration } from "neo4j-driver";

let driver: Driver | null = null;

export class DbError extends Error {
  constructor(message: string, public status = 503) {
    super(message);
  }
}

export function hasDb(): boolean {
  return !!process.env.NEO4J_URI;
}

function getDriver(): Driver {
  if (!process.env.NEO4J_URI) throw new DbError("NEO4J_URI is not set (see .env.example).");
  if (!driver) {
    driver = neo4j.driver(
      process.env.NEO4J_URI,
      neo4j.auth.basic(process.env.NEO4J_USERNAME || "neo4j", process.env.NEO4J_PASSWORD || ""),
      { maxConnectionPoolSize: 10, connectionAcquisitionTimeout: 15_000 },
    );
  }
  return driver;
}

/** Neo4j values -> plain JSON (integers, temporals, nodes, paths). */
export function plain(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (isInt(v)) return (v as { toNumber(): number }).toNumber();
  if (isDateTime(v as never) || isDate(v as never) || isDuration(v as never)) {
    const s = String(v);
    return s.replace(/(\.\d{3})\d*/, "$1");
  }
  if (isNode(v as never)) {
    const n = v as unknown as { labels: string[]; properties: Record<string, unknown> };
    return { _labels: n.labels, ...(plain(n.properties) as object) };
  }
  if (isRelationship(v as never)) {
    const r = v as unknown as { type: string; properties: Record<string, unknown> };
    return { _type: r.type, ...(plain(r.properties) as object) };
  }
  if (isPath(v as never)) return "(path)";
  if (Array.isArray(v)) return v.map(plain);
  if (typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = plain(x);
    return out;
  }
  return v;
}

export type Row = Record<string, unknown>;

/** Read-only query (READ transaction + timeout): Neo4j itself refuses any write. */
export async function read(cypher: string, params: Record<string, unknown> = {}, timeoutMs = 15_000): Promise<Row[]> {
  const session = getDriver().session({ defaultAccessMode: neo4j.session.READ });
  try {
    const res = await session.executeRead((tx) => tx.run(cypher, params), { timeout: timeoutMs });
    return res.records.map((r) => plain(r.toObject()) as Row);
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code?.startsWith("Neo.ClientError")) throw e; // query errors go back to the caller (repair loop)
    throw new DbError(`Neo4j unavailable: ${err.message ?? e}`);
  } finally {
    await session.close();
  }
}

// ---- guard for model-written Cypher -----------------------------------------------------------------
// Keywords only, not property names: `pr.set` or `$create` are preceded by '.' or '$'.
const WRITE = /(?<![.\w$`])(CREATE|MERGE|SET|DELETE|DETACH|REMOVE|DROP|LOAD\s+CSV|FOREACH|CALL|GRANT|REVOKE|DENY|ALTER|USE)\b/i;

export class UnsafeQuery extends Error {}

export function checkReadOnly(cypher: string) {
  const stripped = cypher.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, "''").replace(/\/\/.*$/gm, "");
  const m = stripped.match(WRITE);
  if (m) throw new UnsafeQuery(`Rejected: the query contains '${m[1]}'. Only read queries are allowed.`);
}

/** Small local models sometimes emit typographic dashes/quotes, which break IDs like 'SN-TT-48211'. */
export function cleanCypher(q: string): string {
  return q
    .replace(/[‐‑‒–—−]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/^```(?:cypher)?\s*|\s*```$/g, "")
    .trim()
    .replace(/;\s*$/, "");
}
