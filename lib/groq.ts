import "server-only";
export interface Usage { prompt: number; completion: number }

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
export const MODELS = ["openai/gpt-oss-120b", "qwen/qwen3.8-27b"] as const;

export type ChatMsg =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ToolDef {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export class LlmError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

/**
 * API keys, in order: GROQ_API_KEYS (comma-separated), then GROQ_API_KEY, GROQ_API_KEY_2 … _5 (GROQ_API_KEY2 … 5 also work).
 * Note: Groq rate limits are per ACCOUNT (organisation). Keys from the same account share one budget,
 * so rotating only helps with keys from different accounts.
 */
export function apiKeys(): string[] {
  const list = [
    ...(process.env.GROQ_API_KEYS ?? "").split(","),
    process.env.GROQ_API_KEY,
    ...[2, 3, 4, 5].flatMap((i) => [process.env[`GROQ_API_KEY_${i}`], process.env[`GROQ_API_KEY${i}`]]),
  ].map((k) => (k ?? "").trim()).filter(Boolean);
  return [...new Set(list)];
}

export function hasKey(): boolean {
  return apiKeys().length > 0;
}

// key rotation state (per server instance): which key+model is limited until when, and whose turn it is
const blockedUntil = new Map<string, number>();
const deadKeys = new Set<string>();
let turn = 0;
const slot = (key: string, model: string) => `${key.slice(-6)}|${model}`;

/** Parse "try again in 9m40.17s" from a Groq error body (fallback when headers are missing). */
function delayFromBody(text: string): number | null {
  const m = text.match(/try again in (?:(\d+)h)?(?:(\d+)m)?([\d.]+)s/i);
  return m ? ((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 + Number(m[3])) * 1000 : null;
}

export function defaultModel(): string {
  return process.env.GROQ_MODEL || MODELS[0];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Parse Groq's "retry-after" / "x-ratelimit-reset-tokens" (e.g. "3.2s", "1m2s") into ms. */
function retryDelay(res: Response): number {
  const ra = res.headers.get("retry-after");
  if (ra && !Number.isNaN(Number(ra))) return Number(ra) * 1000;
  const reset = res.headers.get("x-ratelimit-reset-tokens") ?? "";
  const m = reset.match(/(?:(\d+)m)?([\d.]+)s/);
  if (m) return (Number(m[1] ?? 0) * 60 + Number(m[2])) * 1000;
  return 4000;
}

/**
 * One chat completion against Groq (OpenAI-compatible).
 * - explicit model: no fallback (needed for fair model comparison in the eval)
 * - otherwise: GROQ_MODEL, then the fallback list
 * - several API keys rotate; on a 429 the limited key is parked and the next key is used immediately
 */
export async function chat(opts: {
  messages: ChatMsg[];
  tools?: ToolDef[];
  json?: boolean;
  model?: string;
  maxTokens?: number;
  temperature?: number;
}): Promise<{ message: { content: string | null; tool_calls?: ToolCall[] }; usage: Usage; model: string }> {
  const keys = apiKeys().filter((k) => !deadKeys.has(k));
  if (!keys.length) {
    throw new LlmError(deadKeys.size ? "All Groq API keys were rejected (401/403)." : "GROQ_API_KEY missing. Free key: https://console.groq.com/keys", 503);
  }

  const models = opts.model ? [opts.model] : [defaultModel(), ...MODELS].filter((m, i, a) => a.indexOf(m) === i);
  let lastErr = "";
  for (const model of models) {
    let validationRetry = false;
    for (let round = 0; round < keys.length * 2 + 3; round++) {
      // pick the next key (round-robin) that is not rate-limited for this model
      const live = apiKeys().filter((k) => !deadKeys.has(k));
      const now = Date.now();
      const order = live.map((_, i) => live[(turn + i) % live.length]);
      const key = order.find((k) => (blockedUntil.get(slot(k, model)) ?? 0) <= now);
      if (!key) {
        // every key is limited: wait for the soonest one, unless that is far away (daily limit)
        const soonest = Math.min(...live.map((k) => blockedUntil.get(slot(k, model)) ?? 0)) - now;
        if (soonest > 30_000) break; // try the next model instead of hanging
        await sleep(Math.max(soonest, 500));
        continue;
      }
      turn = (live.indexOf(key) + 1) % live.length;

      const res = await fetch(GROQ_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages: opts.messages,
          temperature: opts.temperature ?? 0.1,
          max_tokens: opts.maxTokens ?? 1500,
          ...(opts.tools?.length ? { tools: opts.tools, tool_choice: "auto" } : {}),
          ...(opts.json ? { response_format: { type: "json_object" } } : {}),
          ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
          ...(model.startsWith("qwen/") ? { reasoning_effort: "none" } : {}),
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const msg = data?.choices?.[0]?.message ?? {};
        return {
          message: { content: msg.content ?? null, tool_calls: msg.tool_calls?.length ? msg.tool_calls : undefined },
          usage: { prompt: data?.usage?.prompt_tokens ?? 0, completion: data?.usage?.completion_tokens ?? 0 },
          model,
        };
      }
      const text = (await res.text()).slice(0, 400);
      lastErr = `${model} ${res.status}: ${text}`;
      if (res.status === 429) {
        // limit hit on this key: park it and move straight on to the next key
        const wait = delayFromBody(text) ?? retryDelay(res);
        blockedUntil.set(slot(key, model), Date.now() + wait + 250);
        continue;
      }
      if (res.status === 401 || res.status === 403) {
        deadKeys.add(key); // bad or revoked key: stop using it, try the others
        if (!apiKeys().some((k) => !deadKeys.has(k))) throw new LlmError(`Groq authentication failed (${res.status})`, 502);
        continue;
      }
      // Model's own tool-call/JSON validation failure: retry once on the same model.
      if (res.status === 400 && /tool_use_failed|json_validate_failed/.test(text) && !validationRetry) {
        validationRetry = true;
        continue;
      }
      break;
    }
  }
  throw new LlmError(`Groq error: ${lastErr}`);
}

/** Robust JSON extraction (models occasionally wrap JSON in prose or code fences). */
export function parseJson<T = unknown>(text: string | null): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      return JSON.parse(m[0]) as T;
    } catch {
      return null;
    }
  }
}
