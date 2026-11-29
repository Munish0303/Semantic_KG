import { NextResponse } from "next/server";
import { getOntology, ontologyContext } from "@/lib/ontology";
import { fail } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const o = await getOntology();
    return NextResponse.json({ ...o, contextChars: ontologyContext(o).length });
  } catch (e) {
    return fail(e);
  }
}
