import { NextResponse } from "next/server";
import { ask, systemPrompt, type Mode } from "@/lib/nl2cypher";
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

/** GET ?mode=ontology|schema returns the exact system prompt (transparency). */
export async function GET(req: Request) {
  try {
    const mode = new URL(req.url).searchParams.get("mode") === "schema" ? "schema" : "ontology";
    return NextResponse.json({ mode, prompt: await systemPrompt(mode) });
  } catch (e) {
    return fail(e);
  }
}
