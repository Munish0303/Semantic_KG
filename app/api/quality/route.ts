import { NextResponse } from "next/server";
import { listViolations, rerunRules } from "@/lib/quality";
import { fail } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** GET: findings stored in the graph by the n10s build; ?rules=1 additionally re-runs the Cypher rules live. */
export async function GET(req: Request) {
  try {
    const live = new URL(req.url).searchParams.get("rules") === "1";
    const [violations, rules] = await Promise.all([listViolations(), live ? rerunRules() : Promise.resolve(null)]);
    return NextResponse.json({ violations, rules });
  } catch (e) {
    return fail(e);
  }
}
