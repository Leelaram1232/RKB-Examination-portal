// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON from Supabase / AI providers */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireAdmin } from '../_shared/auth.ts';
import { askJson } from '../_shared/ai.ts';
import { answerKey, judgeAnswer } from '../_shared/scoring.ts';

/**
 * ai-answer-tools (admin only)
 *
 * action "verify":    AI independently solves each question and reports whether it agrees
 *                     with the admin's answer key. Nothing is changed in the database.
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
Return ONLY JSON: {"results":[{"id":string,"answer":string,"confidence":number,"note":string}]}
- MCQ: "answer" is the option letter A/B/C/D.
- MULTI: one or more options are correct. "answer" is every correct letter, for example "A,C".
- NUMERICAL: "answer" is the final number only.
- "confidence": 0-1. Use < 0.6 if the question is ambiguous, needs a missing diagram, or has no correct option.
- "note": max 25 words: the key reason / what is ambiguous.`;

const SOLUTION_PROMPT = `You write concise, correct exam solutions for students.
Return ONLY JSON: {"results":[{"id":string,"solution":string}]}
- Explain the method in 2-6 short steps, then state the final answer matching the given correct answer.
- Use LaTeX inside $...$ for math. No preamble, no markdown headings.
- If the given correct answer looks wrong, still explain it but start with "CHECK KEY:".`;

function describe(q: any, withKey: boolean) {
  const opts = ['A', 'B', 'C', 'D']
    .map((k) => (q[`option_${k.toLowerCase()}`] ? `${k}) ${q[`option_${k.toLowerCase()}`]}` : null))
    .filter(Boolean)
    .join('\n');
  const key = answerKey(q);
  return [
    `id: ${q.id}`,
    `type: ${q.question_type || 'MCQ'}`,
    q.image_url ? 'note: this question has a diagram that is NOT shown to you' : '',
    `question: ${q.question_text}`,
    opts,
    withKey ? `correct answer: ${key ?? '(none)'}` : '',
  ].filter(Boolean).join('\n');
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

    const prompt = action === 'verify' ? VERIFY_PROMPT : SOLUTION_PROMPT;
    const user = questions.map((q) => describe(q, action === 'solutions')).join('\n\n---\n\n');
    const { data, model } = await askJson(prompt, user);
    const byId = new Map<string, any>((Array.isArray(data?.results) ? data.results : []).map((r: any) => [String(r?.id), r]));

    const results = questions.map((q) => {
      const r = byId.get(q.id) || {};
      if (action === 'solutions') {
        return { id: q.id, question_number: q.question_number, solution: r.solution ? String(r.solution).slice(0, 4000) : null };
      }
      const ai = r.answer != null ? String(r.answer).trim() : null;
      const key = answerKey(q);
      const agrees = ai == null || key == null
        ? null
        : judgeAnswer(q, q.question_type === 'NUMERICAL' || q.question_type === 'MULTI'
          ? { text_answer: ai }
          : { selected_option: ai.toUpperCase().replace(/[^A-D]/g, '') }).status === 'correct';
      return {
        id: q.id,
        question_number: q.question_number,
        question_type: q.question_type || 'MCQ',
        key: key ?? null,
        ai_answer: ai,
        agrees,
        confidence: Math.max(0, Math.min(1, Number(r.confidence) || 0)),
        note: r.note ? String(r.note).slice(0, 300) : '',
        has_diagram: !!q.image_url,
      };
    });
    return json({ success: true, model, results });
  } catch (e) {
    console.error('[ai-answer-tools] error:', e instanceof Error ? e.message : e);
    return json({ success: false, error: e instanceof Error ? e.message : 'Internal error' }, 502);
  }
});
