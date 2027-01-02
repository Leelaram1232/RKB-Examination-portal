// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON */
import { requireAdmin } from '../_shared/auth.ts';
import { askJson, searchWeb } from '../_shared/ai.ts';
import { cleanCompleted, cleanGenerated, COMPLETE_PROMPT, completeInput, drawPrompt, MAX_WRITE, researchPrompt, SOLVE_PROMPT, solveInput, writePrompt, type WriteRequest } from '../_shared/questionGen.ts';
import { readVote } from '../_shared/verify.ts';
import { TYPE_NAMES } from '../_shared/examFormats.ts';

/**
 * generate-questions (admin only). Nothing is saved here: the admin reviews and saves on the page.
 *
 * action "research": notes from the web on what the exam asks (optional; Groq's own web search).
 * action "write":    writes up to 3 questions with answer, solution and figure or table data.
 * action "draw":     draws the diagram of one question again, or says what a picture of it has to show.
 * action "complete": writes options that could not be read in a paper, and says which one is correct.
 * action "check":    solves questions WITHOUT being given the answer, using the other AI than the one that wrote them.
 *
 * Problems come back as { success: false, busy, error } with status 200, so the page can show the reason.
 */
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  const denied = await requireAdmin(req, corsHeaders);
  if (denied) return denied;

  try {
    const body: any = await req.json().catch(() => ({}));

    if (body.action === 'research') {
      const chapters = Array.isArray(body.chapters) ? body.chapters : [];
      return json({ success: true, notes: await searchWeb(researchPrompt(body.format, body.subject, chapters)) });
    }

    if (body.action === 'write') {
      const r = body as WriteRequest;
      if (!r.subject || !Object.hasOwn(TYPE_NAMES, r.type)) return json({ success: false, error: 'Choose a subject and a question type' });
      const count = Math.min(MAX_WRITE, Math.max(1, Math.round(Number(r.count)) || 1));
      const extra = r.extra === 'diagram' || r.extra === 'table' ? r.extra : undefined;
      const { system, user } = writePrompt({ ...r, extra, count });
      const { data, model } = await askJson(system, user, { order: ['groq', 'gemini'], temperature: 0.6 });
      const { questions, dropped } = cleanGenerated(data, r.type, Math.random, extra);
      return json({ success: true, model, questions, dropped });
    }

    if (body.action === 'draw') {
      if (!body.question?.question_text) return json({ success: false, error: 'No question to draw for' });
      const { system, user } = drawPrompt(body.question, String(body.wish ?? ''));
      const { data, model } = await askJson(system, user, { order: ['groq', 'gemini'], temperature: 0.3 });
      return json({ success: true, model, figure: data?.figure ?? null, picture: typeof data?.picture === 'string' ? data.picture.slice(0, 900) : '' });
    }

    if (body.action === 'complete') {
      const questions = Array.isArray(body.questions) ? body.questions.slice(0, MAX_WRITE) : [];
      if (!questions.length) return json({ success: false, error: 'No questions to complete' });
      const { data, model } = await askJson(COMPLETE_PROMPT, completeInput(questions), { order: ['gemini', 'groq'] });
      return json({ success: true, model, results: cleanCompleted(data, questions) });
    }

    if (body.action === 'check') {
      const questions = Array.isArray(body.questions) ? body.questions.slice(0, MAX_WRITE) : [];
      if (!questions.length) return json({ success: false, error: 'No questions to check' });
      const writer = String(body.writer || '').startsWith('gemini') ? 'gemini' : 'groq';
      const { data, model } = await askJson(SOLVE_PROMPT, solveInput(questions), { order: writer === 'groq' ? ['gemini', 'groq'] : ['groq', 'gemini'] });
      const byN = new Map((Array.isArray(data?.results) ? data.results : []).map((x: any) => [Number(x?.n), x]));
      return json({
        success: true, model, independent: !model.startsWith(writer),
        results: questions.map((_: unknown, i: number) => {
          const { answer, confidence, note } = readVote({ question_type: questions[i]?.question_type }, byN.get(i + 1) as never, model);
          return { answer, confidence, note };
        }),
      });
    }

    return json({ success: false, error: 'Unknown action' });
  } catch (e) {
    const error = e instanceof Error ? e.message : 'Internal error';
    console.error('[generate-questions]', error);
    return json({ success: false, busy: /busy|too many|429/i.test(error), error });
  }
});
