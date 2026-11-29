// Text-to-Cypher benchmark: schema-only prompt vs prompt + ontology layer.
//
//   npm run dev                       (app on :3000 with GROQ_API_KEY and NEO4J_* set)
//   npm run benchmark                 (all models in MODELS, both modes)
//   BASE=http://localhost:3100 MODES=ontology DELAY=45 npm run benchmark
//
// Generation goes through the app's own /api/ask (same prompt, same guard, same repair loop as the UI).
// Gold queries run directly against Neo4j. A prediction is correct when every gold row is contained in some
// returned row AND every returned row contains some gold row (values compared after normalisation; column
// names and extra columns do not matter). Results -> lib/generated/benchmark.json
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import neo4j from "neo4j-driver";

const root = new URL("..", import.meta.url);
const env = {};
for (const f of [".env.local", ".env"]) {
  const p = new URL(f, root);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/);
    if (m && !(m[1] in env)) env[m[1]] = m[2];
  }
}
const get = (k, d) => process.env[k] ?? env[k] ?? d;
const BASE = get("BASE", "http://localhost:3000");
const MODELS = get("MODELS", "openai/gpt-oss-120b").split(",").map((s) => s.trim()).filter(Boolean);
const MODES = get("MODES", "schema,ontology").split(",").map((s) => s.trim()).filter(Boolean);
const DELAY = Number(get("DELAY", "0")) * 1000; // seconds between questions (free Groq tier: 8k tokens/min)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const questions = JSON.parse(readFileSync(new URL("lib/benchmark-questions.json", root), "utf8"));
const outFile = new URL("lib/generated/benchmark.json", root);

const driver = neo4j.driver(get("NEO4J_URI", "bolt://localhost:7689"), neo4j.auth.basic(get("NEO4J_USERNAME", "neo4j"), get("NEO4J_PASSWORD", "")));

function norm(v) {
  if (v === null || v === undefined) return [];
  if (neo4j.isInt(v)) return [String(v.toNumber())];
  if (Array.isArray(v)) return v.flatMap(norm);
  if (typeof v === "number") return [String(Math.round(v * 10) / 10)];
  if (typeof v === "object") return [JSON.stringify(v)];
  const s = String(v).trim().toLowerCase();
  return /^-?\d+(\.\d+)?$/.test(s) ? [String(Math.round(Number(s) * 10) / 10)] : [s];
}
const rowSet = (r) => new Set(Object.values(r).flatMap(norm));
const contains = (big, small) => [...small].every((x) => big.has(x));

function compare(gold, pred) {
  if (!pred.length) return gold.length === 0;
  const g = gold.map(rowSet);
  const p = pred.map(rowSet);
  return g.every((gr) => p.some((pr) => contains(pr, gr))) && p.every((pr) => g.some((gr) => contains(pr, gr)));
}

async function gold(q) {
  const s = driver.session({ defaultAccessMode: neo4j.session.READ });
  try {
    return (await s.run(q.gold)).records.map((r) => r.toObject());
  } finally {
    await s.close();
  }
}

const previous = existsSync(outFile) ? JSON.parse(readFileSync(outFile, "utf8")) : { runs: [] };
const runs = previous.runs.filter((r) => !(MODELS.includes(r.model) && MODES.includes(r.mode)));

for (const model of MODELS) {
  for (const mode of MODES) {
    const results = [];
    for (const q of questions) {
      const g = await gold(q);
      let r;
      if (DELAY) await sleep(DELAY);
      try {
        for (let tries = 0; ; tries++) {
          const res = await fetch(`${BASE}/api/ask`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ question: q.question, mode, model }),
          });
          r = await res.json();
          if (res.ok) break;
          const msg = r.error ?? `HTTP ${res.status}`;
          // rate limit or network hiccup: wait and ask the same question again instead of scoring it as wrong
          if (tries < 4 && /429|rate limit|fetch failed|ENOTFOUND|EAI_AGAIN/i.test(msg)) {
            if (/tokens per day/i.test(msg)) {
              console.error(`
Daily Groq token limit reached at ${q.id}. Stopping without saving, so the existing results stay as they are.
${msg.slice(0, 300)}`);
              await driver.close();
              process.exit(2);
            }
            console.log(`   ${q.id} rate-limited, waiting 65 s (try ${tries + 1}/4)`);
            await sleep(65_000);
            continue;
          }
          throw new Error(msg);
        }
        const ok = compare(g, r.rows);
        results.push({ id: q.id, correct: ok, cypher: r.cypher, rows: r.rows.length, repaired: r.attempts.length > 1 });
        console.log(`${model.padEnd(22)} ${mode.padEnd(8)} ${q.id} ${ok ? "PASS" : "fail"}  ${r.rows.length} rows`);
      } catch (e) {
        results.push({ id: q.id, correct: false, cypher: r?.cypher ?? "", rows: 0, error: String(e.message ?? e).slice(0, 200) });
        console.log(`${model.padEnd(22)} ${mode.padEnd(8)} ${q.id} ERROR ${String(e.message ?? e).slice(0, 120)}`);
      }
    }
    const correct = results.filter((x) => x.correct).length;
    runs.push({ model, mode, correct, total: results.length, results });
    console.log(`==> ${model} ${mode}: ${correct}/${results.length}`);
    writeFileSync(outFile, JSON.stringify({ generatedAt: new Date().toISOString(), runs }, null, 1));
  }
}
await driver.close();
console.log(`saved ${outFile.pathname}`);
