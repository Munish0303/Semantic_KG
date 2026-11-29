import { NextResponse } from "next/server";
import { defaultModel, hasKey } from "@/lib/groq";
import { hasDb, read } from "@/lib/neo4j";

export const dynamic = "force-dynamic";

export async function GET() {
  let db: { ok: boolean; nodes?: number; ontologyClasses?: number; violations?: number; error?: string } = { ok: false };
  if (hasDb()) {
    try {
      const [r] = await read(`CALL () { MATCH (n) RETURN count(n) AS nodes }
                              CALL () { MATCH (c:Class) RETURN count(c) AS classes }
                              CALL () { MATCH (v:Violation) RETURN count(v) AS violations }
                              RETURN nodes, classes, violations`);
      db = { ok: true, nodes: r.nodes as number, ontologyClasses: r.classes as number, violations: r.violations as number };
    } catch (e) {
      db = { ok: false, error: (e as Error).message.slice(0, 200) };
    }
  } else db.error = "NEO4J_URI not set";
  return NextResponse.json({ llm: hasKey(), model: defaultModel(), db });
}
