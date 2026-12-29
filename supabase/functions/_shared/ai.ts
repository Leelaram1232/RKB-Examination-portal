// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON from Supabase / AI providers */
/**
 * Free-tier AI helper: Gemini first, Groq as fallback. Both asked for strict JSON.
 * Models, retries and the second Groq key are handled in groq.ts.
 * Optional secrets: GEMINI_REASONING_MODEL, GROQ_REASONING_MODEL (tried before the defaults).
 */
import { groqChat, groqKeys, type ContentPart } from './groq.ts';

/**
 * AIs often write LaTeX in JSON with one backslash: "\sigma" is invalid JSON and "\theta" silently becomes a tab + "heta".
 * This doubles those backslashes and leaves real escapes (\", \\, \n, \u00b0) alone.
 */
export function fixLatexEscapes(s: string): string {
  return s.replace(/\\(?:\\|"|\/|u[0-9a-fA-F]{4}|([a-zA-Z]+)|([\s\S]))/g, (m, word, other) => {
    if (other !== undefined) return `\\\\${other}`; // \, \{ \( ...
    if (word === undefined) return m;
    if (!/^[nrtbf]/.test(word)) return `\\\\${word}`;
    const latex = /^(?:nu|neq?|nabla|not|notin|ni|nmid|rho|right|rightarrow|rightleftharpoons|rangle|rbrace|rceil|rfloor|rm|rtimes|theta|textit|tilde|triangleq|nexists|rvert|rVert|boxed|breve|bigl?|bigr|Bigl?|theta|tan|tanh|times|text|textbf|to|tau|therefore|triangle|tfrac|top|beta|bar|begin|binom|big|Big|bmod|bullet|because|bot|bf|boldsymbol|frac|forall|flat)$/;
    return latex.test(word) ? `\\\\${word}` : m;
  });
}

export function parseJsonLoose(text: string): any {
  const cleaned = fixLatexEscapes(String(text || '').replace(/```(?:json)?/gi, '').replace(/```/g, '').trim());
  try {
    return JSON.parse(cleaned);
  } catch {
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    if (s >= 0 && e > s) return JSON.parse(cleaned.slice(s, e + 1));
    throw new Error('Model did not return valid JSON');
  }
}

type Ask = { order?: ('gemini' | 'groq')[]; temperature?: number; effort?: 'medium' | 'high'; budgetMs?: number; pictures?: string[] };

async function ask(only: 'gemini' | 'groq', system: string, user: string, { temperature = 0, effort = 'medium', budgetMs = 65_000, pictures }: Ask) {
  const { content, model } = await groqChat({
    only,
    models: pictures?.length ? ['qwen/qwen3.8-27b', 'qwen/qwen3.6-27b'] : ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'],
    envKey: pictures?.length ? 'GROQ_VISION_MODEL' : 'GROQ_REASONING_MODEL',
    geminiEnvKey: 'GEMINI_REASONING_MODEL',
    temperature,
    maxTokens: 6000,
    budgetMs, // two providers have to fit in Supabase's 150 seconds
    effort,
    json: true,
    messages: [{ role: 'system', content: system }, {
      role: 'user',
      content: pictures?.length ? [{ type: 'text', text: user } as ContentPart, ...pictures.map((url): ContentPart => ({ type: 'image_url', image_url: { url } }))] : user,
    }],
  });
  return { data: parseJsonLoose(content), model: only === 'groq' ? `groq:${model}` : model.replace('/', ':') };
}

export async function askJson(system: string, user: string, opts: Ask = {}): Promise<{ data: any; model: string }> {
  const errors: string[] = [];
  for (const provider of opts.order ?? (['gemini', 'groq'] as const)) {
    try {
      return await ask(provider, system, user, opts);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  throw new Error(`All AI providers failed: ${errors.join(' | ')}`);
}

/** Web search with Groq's built-in browser_search tool (free with a Groq key when this was written; see console.groq.com/docs/browser-search). */
export async function searchWeb(question: string): Promise<string> {
  let problem = 'The Groq key is not set on the server';
  for (const key of groqKeys()) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'openai/gpt-oss-20b', messages: [{ role: 'user', content: question }], max_completion_tokens: 2000,
        reasoning_effort: 'low', tools: [{ type: 'browser_search' }], tool_choice: 'required',
      }),
      signal: AbortSignal.timeout(90_000),
    });
    const data = await res.json().catch(() => null);
    const text = String(data?.choices?.[0]?.message?.content ?? '').trim();
    if (res.ok && text) return text.slice(0, 5000);
    problem = data?.error?.message ? String(data.error.message).slice(0, 200) : `status ${res.status}`;
    console.error('[ai] web search failed:', problem);
  }
  throw new Error(`Web search did not work: ${problem}`);
}
