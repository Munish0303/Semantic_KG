import { NextResponse } from "next/server";
import { draftProposal, gate, type Proposal } from "@/lib/quality";
import { body, fail } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** {text} -> LLM drafts a proposal, then the SHACL gate checks it. {proposal} -> gate only (after a human edit). Nothing is written. */
export async function POST(req: Request) {
  try {
    const b = await body<{ text?: string; proposal?: Proposal }>(req);
    let proposal = b.proposal;
    let model: string | null = null;
    if (!proposal) {
      if (!b.text?.trim()) return NextResponse.json({ error: "text or proposal required" }, { status: 400 });
      const d = await draftProposal(b.text);
      proposal = d.proposal;
      model = d.model;
    }
    if (!Array.isArray(proposal.nodes) || !Array.isArray(proposal.rels) || proposal.nodes.length > 20) {
      return NextResponse.json({ error: "proposal must have nodes[] (max 20) and rels[]" }, { status: 400 });
    }
    return NextResponse.json({ proposal, model, ...(await gate(proposal)) });
  } catch (e) {
    return fail(e);
  }
}
