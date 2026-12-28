/**
 * AI chat call: Groq first, Google Gemini as the backup, with automatic retry.
 *
 * - Groq models are tried in order (GROQ_MODELS secret, else the caller's list). Retired/unknown models are skipped
 *   (llama-3.3-70b-versatile and llama-3.1-8b-instant were shut down 16 Aug 2026), and JSON mode is dropped once
 *   if a model refuses it.
 * - Busy (429) or a server error: wait briefly and try the same model again (the wait Groq asks for, up to 10 s;
 *   at most 20 s of waiting per request), then the next model.
 * - GROQ_API_KEY_2 (optional) is a second Groq key, used when the first is invalid, busy or out of quota.
 * - When every Groq model is busy, down or the Groq key is bad, and GEMINI_API_KEY is set, the same request goes to
 *   Gemini through its OpenAI-compatible endpoint (GEMINI_MODELS secret, else gemini-3.6-flash, gemini-3.5-flash-lite;
 *   both read pictures, so vision calls use them too).
 */
export type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string | ContentPart[] };

export class GroqError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
  }
}

export interface GroqChatOptions {
  messages: ChatMessage[];
  /** Default Groq model order when GROQ_MODELS is not set. */
  models: string[];
  temperature?: number;
  maxTokens?: number;
  /** Ask for a JSON object reply (response_format json_object); falls back to plain text if refused. */
  json?: boolean;
  /** Secret holding the preferred Groq model order (default GROQ_MODELS; vision calls use GROQ_VISION_MODELS). */
  envKey?: string;
  /** Secret holding a preferred Gemini model for this kind of call (tried before GEMINI_MODELS). */
  geminiEnvKey?: string;
  /** How long gpt-oss / Gemini may think. "low" is quick; solving exam questions needs "medium" or "high". */
  effort?: "low" | "medium" | "high";
  /** Use only this provider (a second opinion must not come from the AI that wrote the first). */
  only?: AiProvider;
  /** Longest time for the whole call. Supabase stops a free function after 150 seconds (status 546). */
  budgetMs?: number;
}

export type AiProvider = "groq" | "gemini";

/** The Groq keys set on this server, main key first. */
export function groqKeys(): string[] {
  return [...new Set(["GROQ_API_KEY", "GROQ_API_KEY_2"].map((n) => (Deno.env.get(n) ?? "").trim()).filter(Boolean))];
}

/** Which providers have a key on this server. */
export function availableProviders(): AiProvider[] {
  return [groqKeys().length ? "groq" : null, Deno.env.get("GEMINI_API_KEY") ? "gemini" : null].filter(Boolean) as AiProvider[];
}

/** Stable Gemini models with a free tier (Gemini API docs, Dec 2026). Override with GEMINI_MODELS. */
export const GEMINI_DEFAULT_MODELS = ["gemini-3.6-flash", "gemini-3.5-flash-lite"];

interface Provider {
  name: AiProvider;
  url: string;
  key: string;
  models: string[];
}

const DEFAULT_BUDGET_MS = 120_000;
const MAX_RETRY_WAIT_MS = 10_000;
const TOTAL_WAIT_BUDGET_MS = 20_000;

const isModelGone = (status: number, code: string, msg: string) =>
  status === 404 ||
  code === "model_decommissioned" ||
  code === "model_not_found" ||
  /decommission|does not exist|not found|no longer supported|model_terms_required|access to model|does not support (?:image|vision)|image input is not supported|content must be a string|is not supported for|unsupported model/i.test(msg);

const isJsonModeProblem = (code: string, msg: string) =>
  code === "json_validate_failed" || /response_format|json mode|json_object|response_mime_type/i.test(msg);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const listFromEnv = (name: string) => (Deno.env.get(name) ?? "").split(",").map((m) => m.trim()).filter(Boolean);

/** How long the provider asks us to wait: Retry-After header, or "try again in 2.5s" / "1m3s" in the message. */
export function retryAfterMs(header: string | null, msg: string): number | null {
  const h = Number(header);
  if (header && Number.isFinite(h) && h >= 0) return h * 1000;
  const m = msg.match(/try again in\s+(?:(\d+)m(?!s))?\s*(\d+(?:\.\d+)?)?\s*(ms|s)?/i);
  if (!m || (!m[1] && !m[2])) return null;
  const minutes = Number(m[1] || 0);
  const value = Number(m[2] || 0);
  return minutes * 60_000 + (m[3]?.toLowerCase() === "ms" ? value : value * 1000);
}

/**
 * Groq counts the prompt plus the allowed answer against the per-minute limit and refuses with
 * "Request too large ... Limit 8000, Requested 9500". Returns the answer size that fits, or null when
 * this is another error or the room left (under 1000 tokens) is not worth using.
 */
export function tokensThatFit(msg: string, maxTokens: number): number | null {
  if (!/too large/i.test(msg)) return null;
  const m = msg.match(/Limit\s+(\d+),\s*Requested\s+(\d+)/i);
  if (!m) return null;
  const fits = maxTokens - (Number(m[2]) - Number(m[1])) - 50;
  return fits >= 1000 && fits < maxTokens ? fits : null;
}

function providers(opts: GroqChatOptions): Provider[] {
  const out: Provider[] = [];
  for (const groqKey of groqKeys()) {
    out.push({
      name: "groq",
      url: "https://api.groq.com/openai/v1/chat/completions",
      key: groqKey,
      models: [...new Set([...listFromEnv(opts.envKey ?? "GROQ_MODELS"), ...opts.models])],
    });
  }
  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  if (geminiKey) {
    // Defaults stay at the end, so a retired model in a secret does not switch Gemini off.
    const fromEnv = [...(opts.geminiEnvKey ? listFromEnv(opts.geminiEnvKey) : []), ...listFromEnv("GEMINI_MODELS")];
    out.push({
      name: "gemini",
      url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      key: geminiKey,
      models: [...new Set([...fromEnv, ...GEMINI_DEFAULT_MODELS])],
    });
  }
  return opts.only ? out.filter((p) => p.name === opts.only) : out;
}

export async function groqChat(opts: GroqChatOptions): Promise<{ content: string; model: string; provider: AiProvider }> {
  const list = providers(opts);
  if (!list.length) {
    throw opts.only
      ? new GroqError(`The ${opts.only === "gemini" ? "Gemini" : "Groq"} key is not set on the server`, 503, "no_provider")
      : new GroqError("No AI key is set on the server (GROQ_API_KEY or GEMINI_API_KEY)", 500, "no_key");
  }

  let last = new GroqError("No model available", 502, "no_model");
  let waited = 0;
  const until = Date.now() + (opts.budgetMs ?? DEFAULT_BUDGET_MS);

  providerLoop: for (const p of list) {
    for (const model of p.models) {
      let useJson = !!opts.json;
      let retries = 0;
      let maxTokens = opts.maxTokens ?? 2000;
      for (let attempt = 0; attempt < 5; attempt++) {
        const body: Record<string, unknown> = {
          model,
          messages: opts.messages,
          temperature: opts.temperature ?? 0.4,
        };
        if (p.name === "groq") {
          body.max_completion_tokens = maxTokens;
          // gpt-oss models "think" first; keep that short so the answer fits and comes back quickly.
          if (model.startsWith("openai/gpt-oss")) body.reasoning_effort = opts.effort ?? "low";
        } else {
          // Gemini 3 always thinks a little; leave room for it on top of the answer.
          body.max_tokens = maxTokens + (opts.effort && opts.effort !== "low" ? 6000 : 2000);
          body.reasoning_effort = opts.effort ?? (model.startsWith("gemini-2.5") ? "none" : "low");
        }
        if (useJson) body.response_format = { type: "json_object" };

        const time = until - Date.now();
        if (time < 3000) throw last.code === 'no_model' ? new GroqError('The AI took too long to answer', 504, 'timeout') : last;
        let res: Response;
        try {
          res = await fetch(p.url, {
            method: "POST",
            headers: { Authorization: `Bearer ${p.key}`, "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(time),
          });
        } catch (e) {
          if (Date.now() >= until - 100) throw new GroqError('The AI took too long to answer', 504, 'timeout');
          // Network trouble: one short retry, then the next model.
          console.error(`[ai] ${p.name} ${model} -> network ${e instanceof Error ? e.message : e}`);
          last = new GroqError("The AI could not be reached, try again in a minute", 503, "network");
          if (retries++ < 1 && waited + 1500 <= TOTAL_WAIT_BUDGET_MS) {
            waited += 1500;
            await sleep(1500);
            continue;
          }
          break;
        }

        if (res.ok) {
          const data = await res.json().catch(() => null);
          // Some vision models put their thinking in the reply; it is never part of the answer.
          const content = String(data?.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
          if (content) {
            if (p.name === "gemini") console.log(`[ai] answered by backup ${model}`);
            return { content, model: p.name === "gemini" ? `gemini/${model}` : model, provider: p.name };
          }
          last = new GroqError("The AI returned an empty answer", 502, "empty");
          break; // next model
        }

        const text = await res.text();
        let code = "";
        let msg = text;
        try {
          const parsed = JSON.parse(text);
          const e = Array.isArray(parsed) ? parsed[0]?.error : parsed?.error;
          code = String(e?.code ?? e?.type ?? e?.status ?? "");
          msg = String(e?.message ?? text);
        } catch { /* keep raw text */ }
        console.error(`[ai] ${p.name} ${model} -> ${res.status} ${code} ${msg.slice(0, 300)}`);

        // Gemini answers a wrong key with 400 "API key not valid".
        if (res.status === 401 || res.status === 403 || /api[ _]key not valid|API_KEY_INVALID|invalid api key/i.test(msg)) {
          // A bad key: every model of this provider would fail the same way; try the other provider.
          last = new GroqError(`The ${p.name === "groq" ? "Groq" : "Gemini"} API key is invalid or expired`, 401, "bad_key");
          continue providerLoop;
        }
        if (useJson && isJsonModeProblem(code, msg)) {
          useJson = false; // same model, plain text this time
          continue;
        }

        // The request is bigger than the per-minute token limit: ask for a shorter answer, once.
        const fits = tokensThatFit(msg, maxTokens);
        if (fits && maxTokens === (opts.maxTokens ?? 2000)) {
          maxTokens = fits;
          continue;
        }
        const tooLarge = res.status === 413;

        const busy = res.status === 429 || res.status >= 500;
        last = new GroqError(
          busy ? "The AI is busy, try again in a minute" : `The AI could not answer (${code || res.status})`,
          busy && res.status !== 429 ? 503 : res.status,
          code || String(res.status),
        );
        if (busy) {
          // Wait what the provider asks (a short default for server errors), once per model, within the budget.
          const ask = retryAfterMs(res.headers.get("retry-after"), msg) ?? (res.status === 429 ? 2000 : 1000);
          const wait = Math.min(Math.max(ask, 500), MAX_RETRY_WAIT_MS);
          if (retries++ < 1 && ask <= MAX_RETRY_WAIT_MS && waited + wait <= TOTAL_WAIT_BUDGET_MS) {
            waited += wait;
            await sleep(wait);
            continue;
          }
          break; // next model
        }
        if (tooLarge || isModelGone(res.status, code, msg)) break; // next model (limits differ per model)
        // A real request problem (too long, bad input): other models of this provider would fail the same way.
        if (p === list[list.length - 1]) throw last;
        continue providerLoop;
      }
    }
    // A bad key or no model of this provider answered: fall through to the next provider.
  }
  throw last;
}

/** Pull the first JSON object or array out of a model reply (handles ```json fences and stray text). */
export function extractJson<T = unknown>(raw: string, kind: "object" | "array"): T | null {
  const cleaned = raw.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch { /* fall through */ }
  const m = kind === "array" ? cleaned.match(/\[[\s\S]*\]/) : cleaned.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]) as T;
  } catch {
    return null;
  }
}
