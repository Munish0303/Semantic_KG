import { NextResponse } from "next/server";
import { ask, resolveIds, systemPrompt, type Mode } from "@/lib/nl2cypher";
import { getOntology } from "@/lib/ontology";
import { body, fail } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const { question, mode, model } = await body<{ question: string; mode?: Mode; model?: string }>(req);
    if (!question?.trim()) return NextResponse.json({ error: "question is required" }, { status: 400 });
    const result = await ask(question.trim().slice(0, 500), mode === "schema" ? "schema" : "ontology", model);
    return NextResponse.json(result);
  } catch (e) {
    return fail(e);
  }
}

/**
 * GET ?mode=ontology|schema returns the system prompt (transparency). With &q=<question> it returns the exact
 * prompt sent for that question (the ontology mode only includes the dictionary entries the question touches).
 */
export async function GET(req: Request) {
  try {
    const params = new URL(req.url).searchParams;
    const mode = params.get("mode") === "schema" ? "schema" : "ontology";
    const q = params.get("q")?.trim().slice(0, 500);
    const labels = q && mode === "ontology" ? (await resolveIds(await getOntology(), q).catch(() => [])).map((i) => i.label) : [];
    return NextResponse.json({ mode, prompt: await systemPrompt(mode, q ? { question: q, labels } : undefined) });
  } catch (e) {
    return fail(e);
  }
}
