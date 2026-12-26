// deno-lint-ignore-file no-explicit-any
import { groqChat, groqKeys, tokensThatFit } from "../supabase/functions/_shared/groq.ts";
import { rankExam } from "../supabase/functions/_shared/ranking.ts";
import { findCandidates, pickStudent } from "../supabase/functions/_shared/studentAuth.ts";
import { scoreExam } from "../supabase/functions/_shared/scoring.ts";

const eq = (a: unknown, b: unknown, m: string) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
};
const ENV = ["GROQ_API_KEY", "GROQ_API_KEY_2", "GEMINI_API_KEY", "GEMINI_MODELS", "GROQ_MODELS"];

/** Runs fn with a fake AI server; each call is recorded as "key model max". */
async function withAi(env: Record<string, string>, reply: (key: string, model: string, body: any) => [number, unknown], fn: (calls: string[]) => Promise<void>) {
  const realFetch = globalThis.fetch;
  const calls: string[] = [];
  for (const k of ENV) Deno.env.delete(k);
  for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
  globalThis.fetch = ((_url: string, init: any) => {
    const key = init.headers.Authorization.slice(7);
    const body = JSON.parse(init.body);
    calls.push(`${key} ${body.model}`);
    const [status, data] = reply(key, body.model, body);
    return Promise.resolve(new Response(JSON.stringify(data), { status }));
  }) as any;
  try {
    await fn(calls);
  } finally {
    globalThis.fetch = realFetch;
    for (const k of ENV) Deno.env.delete(k);
  }
}
const ok = (text: string) => [200, { choices: [{ message: { content: text } }] }] as [number, unknown];
const ask = { models: ["m1", "m2"], messages: [{ role: "user" as const, content: "hi" }] };

Deno.test("AI: a bad first Groq key moves to the second key, not to Gemini", async () => {
  await withAi({ GROQ_API_KEY: "k1", GROQ_API_KEY_2: "k2", GEMINI_API_KEY: "g" },
    (key) => key === "k1" ? [401, { error: { message: "Invalid API Key" } }] : ok("from " + key),
    async (calls) => {
      eq((await groqChat(ask)).content, "from k2", "answer");
      eq(calls, ["k1 m1", "k2 m1"], "calls");
    });
});

Deno.test("AI: a retired model is skipped", async () => {
  await withAi({ GROQ_API_KEY: "k1" },
    (_k, model) => model === "m1" ? [400, { error: { code: "model_decommissioned", message: "decommissioned" } }] : ok("fine"),
    async (calls) => {
      eq((await groqChat(ask)).model, "m2", "model");
      eq(calls.length, 2, "calls");
    });
});

Deno.test("AI: an oversized request is retried once with a shorter answer", async () => {
  await withAi({ GROQ_API_KEY: "k1" },
    (_k, _m, body) => body.max_completion_tokens > 6500
      ? [413, { error: { message: "Request too large for model `m1` on tokens per minute (TPM): Limit 8000, Requested 9500, please reduce" } }]
      : ok(String(body.max_completion_tokens)),
    async (calls) => {
      eq((await groqChat({ ...ask, maxTokens: 8000 })).content, "6450", "tokens");
      eq(calls, ["k1 m1", "k1 m1"], "same model");
    });
  eq(tokensThatFit("Too many requests", 8000), null, "other errors untouched");
  eq(tokensThatFit("too large: Limit 8000, Requested 20000", 8000), null, "no room left");
});

Deno.test("AI: thinking text is removed and only the second key also works", async () => {
  await withAi({ GROQ_API_KEY_2: "k2" }, () => ok("<think>hmm {x}</think>{\"a\":1}"), async () => {
    eq(groqKeys(), ["k2"], "keys");
    eq((await groqChat(ask)).content, '{"a":1}', "content");
  });
});

/** Small fake of the Supabase query builder: enough for eq / in / order / range / update / maybeSingle. */
function fakeDb(tables: Record<string, any[]>) {
  return {
    from(name: string) {
      let rows = tables[name];
      let patch: any = null;
      let range: [number, number] | null = null;
      const q: any = {
        select: () => q,
        order: () => q,
        range: (a: number, b: number) => ((range = [a, b]), q),
        update: (p: any) => ((patch = p), q),
        eq: (c: string, v: any) => ((rows = rows.filter((r) => r[c] === v)), q),
        in: (c: string, v: any[]) => ((rows = rows.filter((r) => v.includes(r[c]))), q),
        maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
        then: (res: any, rej: any) => {
          if (patch) rows.forEach((r) => Object.assign(r, patch));
          return Promise.resolve({ data: range ? rows.slice(range[0], range[1] + 1) : rows, error: null }).then(res, rej);
        },
      };
      return q;
    },
  };
}

Deno.test("ranking: saves shared ranks for every student, past the 1000-row page", async () => {
  const results = Array.from({ length: 1203 }, (_, i) => ({ id: `r${i}`, exam_id: "e", obtained_marks: i < 2 ? 100 : 50 - (i % 40), wrong_count: 0, rank: null as number | null }));
  const other = { id: "x", exam_id: "other", obtained_marks: 1, wrong_count: 0, rank: null };
  const db = fakeDb({ exams: [{ id: "e", rank_tie_break: "none" }], results: [...results, other] });
  const s = await rankExam(db, "e");
  eq([s.total_results, s.ranks_updated, s.failed_updates], [1203, 1203, 0], "summary");
  eq([results[0].rank, results[1].rank], [1, 1], "tie shares rank 1");
  eq(results.some((r) => r.rank === null), false, "nobody without a rank");
  eq(other.rank, null, "other exam untouched");
});

const family = () => fakeDb({
  profiles: [
    { id: "p1", full_name: "Anu", email: "fam@x.in", date_of_birth: "2009-05-01" },
    { id: "p2", full_name: "Ravi", email: "fam@x.in", date_of_birth: "2011-08-25" },
    { id: "p3", full_name: "Sita", email: "fam@x.in", date_of_birth: "2011-08-25" },
  ],
  registrations: [
    { id: "a", student_id: "p1", exam_id: "e" },
    { id: "b", student_id: "p2", exam_id: "e" },
    { id: "c", student_id: "p3", exam_id: "twins" },
    { id: "d", student_id: "p2", exam_id: "twins", exam_password: "ravi-77" },
  ],
});

Deno.test("login: siblings on one email are told apart by date of birth", async () => {
  const list = await findCandidates(family(), "e", " FAM@x.in", "id");
  const who = (pw: string) => { const r = pickStudent(list, pw); return r.kind === "match" ? r.student.profile.full_name : r.kind; };
  eq([who("010509"), who("25-08-11"), who("010101"), who("")], ["Anu", "Ravi", "none", "none"], "siblings");
});

Deno.test("login: twins need the admin password", async () => {
  const list = await findCandidates(family(), "twins", "fam@x.in", "id, exam_password");
  eq(pickStudent(list, "250811").kind, "ambiguous", "same date of birth");
  const r = pickStudent(list, "ravi-77");
  eq(r.kind === "match" && r.student.profile.full_name, "Ravi", "admin password");
});

Deno.test("scoring: a 1-mark EAPCET question scores 1, with no negative", () => {
  const r = scoreExam({ marks_per_question: 1, negative_marking: false } as any,
    [{ id: "1", correct_option: "A", marks: 1 }, { id: "2", correct_option: "B", marks: 1 }] as any,
    [{ question_id: "1", selected_option: "A" }, { question_id: "2", selected_option: "C" }]);
  eq([r.obtained_marks, r.total_marks], [1, 2], "marks");
});
