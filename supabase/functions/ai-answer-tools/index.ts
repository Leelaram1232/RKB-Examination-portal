// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON from Supabase / AI providers */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireAdmin } from '../_shared/auth.ts';
import { askJson } from '../_shared/ai.ts';
import { asDataUrl } from '../_shared/pictures.ts';
import { answerKey } from '../_shared/scoring.ts';
import { readVote, settled, verdict, type Vote } from '../_shared/verify.ts';

/**
 * ai-answer-tools (admin only)
 *
 * action "verify":    AI solves each question without the answer key. When it does not match the key, or is not sure,
 *                     the other AI solves it too, and a third try decides between them. Questions with pictures go one
 *                     by one to an AI that can see them. Nothing is changed in the database.
 * action "solutions": AI drafts step-by-step solutions and returns them for admin review.
 *                     Saved only when the admin saves them (questions.explanation).
 *
 * Body: { action, exam_id, question_ids?: string[] }   (max 10 questions per call)
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const MAX_PER_CALL = 10;

const VERIFY_PROMPT = `You are a careful exam answer-key auditor. For EACH question, solve it yourself step by step
(internally), then give the final answer. Do not trust any given key — solve independently.
Return ONLY JSON: {"results":[{"id":string,"answer":string,"calc":string,"confidence":number,"note":string}]}
- MCQ: "answer" is the option letter A/B/C/D.
- MULTI: one or more options are correct. "answer" is every correct letter, for example "A,C".
- NUMERICAL: "answer" is the final number only. "calc" is one line of plain arithmetic that gives this number, with only numbers, + - * / ^ ! ( ),
  sqrt, sin, cos, tan, asin, acos, atan (radians), ln, log (base 10), exp and pi, for example "0.5*9.8*2^2". Leave "calc" out for other types.
- "confidence": 0-1. Use < 0.6 if the question is ambiguous, needs a missing diagram, or has no correct option.
- "note": max 25 words: the key reason / what is ambiguous.`;

const SOLUTION_PROMPT = `You write concise, correct exam solutions for students.
Return ONLY JSON: {"results":[{"id":string,"solution":string}]}
- Explain the method in 2-6 short steps, then state the final answer matching the given correct answer.
- Use LaTeX inside $...$ for math. No preamble, no markdown headings.
- If the given correct answer looks wrong, still explain it but start with "CHECK KEY:".`;

function describe(q: any, withKey: boolean, seesPictures = false) {
  const opts = ['A', 'B', 'C', 'D']
    .map((k) => (q[`option_${k.toLowerCase()}`] ? `${k}) ${q[`option_${k.toLowerCase()}`]}` : null))
    .filter(Boolean)
    .join('\n');
  const key = answerKey(q);
  return [
    `id: ${q.id}`,
    `type: ${q.question_type || 'MCQ'}`,
    seesPictures ? 'note: its pictures are attached, first the diagram of the question if it has one, then the options in their order' : q.image_url ? 'note: this question has a diagram that is NOT shown to you' : '',
    `question: ${q.question_text}`,
    opts,
    withKey ? `correct answer: ${key ?? '(none)'}` : '',
  ].filter(Boolean).join('\n');
}

/** A picture of a question as the AI wants it, or null when it cannot be read. */
async function picture(db: any, url: string): Promise<string | null> {
  try {
    const m = url.split('?')[0].match(/\/storage\/v1\/object\/(?:public|authenticated|sign)\/([^/]+)\/(.+)$/);
    if (!m || m[1] !== 'question-uploads') return null; // only our own files
    const { data } = await db.storage.from(m[1]).download(decodeURIComponent(m[2]));
    if (!data || data.size > 3_000_000) return null;
    return await asDataUrl(data);
  } catch { return null; }
}

async function verify(db: any, questions: any[]) {
  const start = Date.now();
  const { data: optionPictures } = await db.from('question_images').select('question_id, image_url, option_key').in('question_id', questions.map((q) => q.id)).not('option_key', 'is', null).order('option_key');
  const urls = (q: any): string[] => [q.image_url, ...(optionPictures ?? []).filter((p: any) => p.question_id === q.id).map((p: any) => p.image_url)].filter(Boolean);
  const pictures = new Map<string, string[]>();
  for (const q of questions) {
    if (!urls(q).length) continue;
    const read = await Promise.all(urls(q).map((u) => picture(db, u)));
    if (read.every(Boolean)) pictures.set(q.id, read as string[]);
  }

  const votes = new Map<string, Vote[]>(questions.map((q) => [q.id, []]));
  const models = new Set<string>();
  let problem: unknown = null;
  const solve = async (some: any[], opts: Parameters<typeof askJson>[2]) => {
    if (!some.length) return;
    const plain = some.filter((q) => !pictures.has(q.id));
    const jobs = [...(plain.length ? [plain] : []), ...some.filter((q) => pictures.has(q.id)).map((q) => [q])];
    await Promise.all(jobs.map(async (job) => {
      const seen = pictures.get(job[0].id);
      try {
        const { data, model } = await askJson(VERIFY_PROMPT, job.map((q) => describe(q, false, !!seen)).join('\n\n---\n\n'), { ...opts, pictures: seen });
        models.add(model);
        const lines: any[] = Array.isArray(data?.results) ? data.results : [];
        for (const q of job) {
          const line = lines.find((r) => String(r?.id) === q.id) ?? (job.length === 1 ? lines[0] : null);
          if (line) votes.get(q.id)!.push(readVote(q, line, model.split(':')[0]));
        }
      } catch (e) { problem = e; }
    }));
  };
  const open = () => questions.filter((q) => !settled(q, votes.get(q.id)!));
  await solve(questions, { order: ['gemini', 'groq'], budgetMs: 40_000 });
  if (!models.size) throw problem;
  // The other AI: for each question the one that has not answered it yet
  if (open().length && Date.now() - start < 85_000) {
    const by = (name: string) => open().filter((q) => votes.get(q.id)!.some((v) => v.by === name));
    const nobody = open().filter((q) => !votes.get(q.id)!.length); // left out of the first answer
    const [groqDid, geminiDid] = [by('groq'), by('gemini')];
    await Promise.all([solve(groqDid, { order: ['gemini'], budgetMs: 40_000 }), solve([...geminiDid, ...nobody], { order: ['groq'], budgetMs: 40_000 })]);
  }
  // Still two different answers: a third, longer try decides.
  const split = open().filter((q) => votes.get(q.id)!.filter((v) => v.answer).length > 1);
  if (split.length && Date.now() - start < 95_000) await solve(split, { order: ['groq'], budgetMs: 40_000, effort: 'high', temperature: 0.3 });

  return {
    model: [...models].join(', '),
    results: questions.map((q) => ({
      id: q.id, question_number: q.question_number, question_type: q.question_type || 'MCQ', key: answerKey(q) ?? null, ...verdict(q, votes.get(q.id)!),
      has_diagram: urls(q).length > 0, saw_diagram: pictures.has(q.id),
    })),
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  const denied = await requireAdmin(req, corsHeaders);
  if (denied) return denied;

  try {
    const body = await req.json().catch(() => ({}));
    const action = body?.action;
    if (action !== 'verify' && action !== 'solutions') return json({ success: false, error: 'Unknown action' }, 400);
    if (!body?.exam_id) return json({ success: false, error: 'exam_id is required' }, 400);

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    let query = supabase
      .from('questions')
      .select('id, question_number, question_text, question_type, option_a, option_b, option_c, option_d, correct_option, correct_answer, image_url')
      .eq('exam_id', body.exam_id)
      .order('question_number');
    if (Array.isArray(body.question_ids) && body.question_ids.length) query = query.in('id', body.question_ids.slice(0, MAX_PER_CALL));
    const { data: questions, error } = await query.limit(MAX_PER_CALL);
    if (error) return json({ success: false, error: error.message }, 500);
    if (!questions?.length) return json({ success: true, results: [] });

    if (action === 'verify') return json({ success: true, ...await verify(supabase, questions) });

    const { data, model } = await askJson(SOLUTION_PROMPT, questions.map((q) => describe(q, true)).join('\n\n---\n\n'));
    const byId = new Map<string, any>((Array.isArray(data?.results) ? data.results : []).map((r: any) => [String(r?.id), r]));
    const results = questions.map((q) => {
      const solution = byId.get(q.id)?.solution;
      return { id: q.id, question_number: q.question_number, solution: solution ? String(solution).slice(0, 4000) : null };
    });
    return json({ success: true, model, results });
  } catch (e) {
    console.error('[ai-answer-tools] error:', e instanceof Error ? e.message : e);
    return json({ success: false, error: e instanceof Error ? e.message : 'Internal error' }, 502);
  }
});
