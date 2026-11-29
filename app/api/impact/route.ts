import { NextResponse } from "next/server";
import { analyseImpact, type ChangeType } from "@/lib/impact";
import { body, fail } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const { target, changeType, includeHistory } = await body<{ target: string; changeType?: ChangeType; includeHistory?: boolean }>(req);
    if (!target?.includes(":")) return NextResponse.json({ error: "target must look like Label:id" }, { status: 400 });
    const ct: ChangeType = changeType === "remove" || changeType === "replace" ? changeType : "modify";
    return NextResponse.json(await analyseImpact(target, ct, includeHistory !== false));
  } catch (e) {
    return fail(e);
  }
}
