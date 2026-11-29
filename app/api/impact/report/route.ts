import { NextResponse } from "next/server";
import { analyseImpact, type ChangeType } from "@/lib/impact";
import { impactReport } from "@/lib/impact-llm";
import { checkPhaseChange } from "@/lib/capability";
import { body, fail } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Re-runs the traversal server-side (the client cannot inject objects into the report), then asks the LLM. */
export async function POST(req: Request) {
  try {
    const { target, changeType, includeHistory, request, newValue } =
      await body<{ target: string; changeType: ChangeType; includeHistory?: boolean; request?: string; newValue?: number | null }>(req);
    if (!target?.includes(":")) return NextResponse.json({ error: "target must look like Label:id" }, { status: 400 });
    const result = await analyseImpact(target, changeType, includeHistory !== false);
    let extra = "";
    if (target.startsWith("Phase:") && typeof newValue === "number") {
      const c = await checkPhaseChange(target.slice(6), newValue);
      extra = `Capability check for the new setpoint ${newValue}: ${c.ok ? "OK" : "NOT OK"}: ${c.reason}`;
    }
    return NextResponse.json({ ...(await impactReport(result, request, extra)), extra });
  } catch (e) {
    return fail(e);
  }
}
