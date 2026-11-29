import "server-only";
import { NextResponse } from "next/server";
import { LlmError } from "./groq";
import { DbError, UnsafeQuery } from "./neo4j";

/** Uniform JSON error responses for the route handlers. */
export function fail(e: unknown) {
  if (e instanceof UnsafeQuery) return NextResponse.json({ error: e.message }, { status: 400 });
  if (e instanceof LlmError || e instanceof DbError) return NextResponse.json({ error: e.message }, { status: e.status });
  const msg = e instanceof Error ? e.message : String(e);
  console.error(e);
  return NextResponse.json({ error: msg.slice(0, 400) }, { status: 500 });
}

export async function body<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new Error("Invalid JSON body");
  }
}
