import { NextResponse } from "next/server";
import { PROVISIONS_CYPHER, REQUIREMENTS_CYPHER, recipeMatrix } from "@/lib/capability";
import { fail } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ ...(await recipeMatrix()), cypher: { provisions: PROVISIONS_CYPHER, requirements: REQUIREMENTS_CYPHER } });
  } catch (e) {
    return fail(e);
  }
}
