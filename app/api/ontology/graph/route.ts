import { NextResponse } from "next/server";
import { GRAPH_VIEWS } from "@/lib/graph-views";
import { readGraph } from "@/lib/neo4j";
import { fail } from "@/lib/http";

export const dynamic = "force-dynamic";

/** GET ?view=<id>: nodes + relationships for one preset picture (lib/graph-views.ts). Only preset queries run. */
export async function GET(req: Request) {
  try {
    const id = new URL(req.url).searchParams.get("view");
    const view = GRAPH_VIEWS.find((v) => v.id === id);
    if (!view) return NextResponse.json({ error: `unknown view; use one of ${GRAPH_VIEWS.map((v) => v.id).join(", ")}` }, { status: 400 });
    return NextResponse.json(await readGraph(view.cypher));
  } catch (e) {
    return fail(e);
  }
}
