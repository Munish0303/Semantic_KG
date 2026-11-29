import { NextResponse } from "next/server";
import { catalog } from "@/lib/impact";
import { fail } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ items: await catalog() });
  } catch (e) {
    return fail(e);
  }
}
