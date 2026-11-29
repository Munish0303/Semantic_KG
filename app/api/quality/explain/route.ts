import { NextResponse } from "next/server";
import { explainViolation } from "@/lib/quality";
import { body, fail } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const { id } = await body<{ id: string }>(req);
    if (!/^V-\d{3}$/.test(id ?? "")) return NextResponse.json({ error: "id like V-001 required" }, { status: 400 });
    return NextResponse.json(await explainViolation(id));
  } catch (e) {
    return fail(e);
  }
}
