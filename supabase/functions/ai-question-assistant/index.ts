// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireAdmin } from '../_shared/auth.ts';
import { askJson } from '../_shared/ai.ts';
import { chatPrompt, cleanChat, MAX_MESSAGE, MAX_PER_REQUEST, type ChatMessage, type ListedQuestion } from '../_shared/chat.ts';
import { checkFormat, getFormat, TYPE_NAMES, type QuestionType } from '../_shared/examFormats.ts';
import { answerKey } from '../_shared/scoring.ts';

/**
 * ai-question-assistant (admin only): the chat on the Questions page.
 * It answers normal questions, writes new exam questions and changes the ones waiting on the page.
 * Nothing is saved here. Problems come back as { success: false, busy, error } with status 200.
 *
 * Body: { messages, exam_id?, subject?, draft?, left? }   Reply: { reply, questions, left, dropped, model }
 */
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

async function readExam(id: string) {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const [{ data: exam }, { data: rows, error }] = await Promise.all([
    db.from('exams').select('exam_name, exam_format').eq('id', id).maybeSingle(),
    db.from('questions').select('question_number, section_name, question_type, question_text, option_a, option_b, option_c, option_d, correct_option, correct_answer, marks')
      .eq('exam_id', id).order('question_number'),
  ]);
  if (error) throw new Error(error.message);
  if (!exam) return null;
  const all: any[] = rows || [];
  const saved: ListedQuestion[] = all.map((q) => ({
    n: q.question_number, type: q.question_type || 'MCQ', text: q.question_text, answer: answerKey(q),
    options: [q.option_a, q.option_b, q.option_c, q.option_d],
  }));
  const counts = new Map<string, number>();
  for (const q of all) {
    const k = `${q.section_name || 'General'}, ${TYPE_NAMES[(q.question_type || 'MCQ') as QuestionType] ?? q.question_type}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const format = getFormat(exam.exam_format);
  const missing = format ? checkFormat(format, all).rows.filter((x) => x.need > x.have).map((x) => `${x.need - x.have} ${x.subject}, ${TYPE_NAMES[x.type]}`) : [];
  const summary = [
    `Questions saved: ${all.length}${counts.size ? ` (${[...counts].map(([k, n]) => `${k}: ${n}`).join('; ')})` : ''}.`,
    format ? `Exam format: ${format.name}. ${missing.length ? `Still missing: ${missing.join('; ')}.` : 'Every part is complete.'}` : 'No exam format is set.',
  ].join('\n');
  return { exam: { name: exam.exam_name, format: exam.exam_format, summary }, saved };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  const denied = await requireAdmin(req, corsHeaders);
  if (denied) return denied;

  try {
    const body: any = await req.json().catch(() => ({}));
    const messages: ChatMessage[] = (Array.isArray(body.messages) ? body.messages : [])
      .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && String(m?.content ?? '').trim())
      .map((m: any) => ({ role: m.role, content: String(m.content) }));
    const last = messages[messages.length - 1];
    if (last?.role !== 'user') return json({ success: false, error: 'Write a message first' });
    if (last.content.length > MAX_MESSAGE) {
      return json({ success: false, error: `That message is too long for the chat (${last.content.length} letters, at most ${MAX_MESSAGE}). Send it in parts, or use Paste text.` });
    }
    const draft: ListedQuestion[] = (Array.isArray(body.draft) ? body.draft : []).slice(0, 300);
    const left = Math.min(MAX_PER_REQUEST, Math.max(0, Math.round(Number(body.left)) || 0));
    const subject = String(body.subject ?? '').trim() || undefined;
    const found = body.exam_id ? await readExam(String(body.exam_id)) : null;

    const { system, user } = chatPrompt({ messages, draft, left, subject, exam: found?.exam, saved: found?.saved });
    const { data, model } = await askJson(system, user, { order: ['groq', 'gemini'], temperature: 0.4 });
    return json({ success: true, model, ...cleanChat(data, { draft, left, subject, messages }) });
  } catch (e) {
    const error = e instanceof Error ? e.message : 'Internal error';
    console.error('[ai-question-assistant]', error);
    return json({ success: false, busy: /busy|too many|429/i.test(error), error });
  }
});
