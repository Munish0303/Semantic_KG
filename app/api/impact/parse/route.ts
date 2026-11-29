import { NextResponse } from "next/server";
import { parseChangeRequest } from "@/lib/impact-llm";
import { body, fail } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const { text } = await body<{ text: string }>(req);
    if (!text?.trim()) return NextResponse.json({ error: "text is required" }, { status: 400 });
    return NextResponse.json(await parseChangeRequest(text));
  } catch (e) {
    return fail(e);
  }
}
