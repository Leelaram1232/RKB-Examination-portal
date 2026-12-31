import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { examWindow, refreshPublished } from '../_shared/appConnection.ts';
import { auditLog, requireAdmin } from '../_shared/auth.ts';
import { changedSince, gatherSheets, needsConfirm, savedAnswers, type PrintRow, type SheetPage } from '../_shared/omrSheet.ts';
import { scoreExam } from '../_shared/scoring.ts';

/**
 * save-omr-results (admin only)
 * Body: { exam_id, registrations: [id], replace_online?: [id], accept_changes?: true, last?: true }
 *       { exam_id, remove: [id] } takes back marks that came from paper, when the sheet belongs to somebody else. Never an online attempt.
 *
 * Counts the marks of scanned OMR sheets and saves them like those of an online exam. What was read is taken from
 * omr_sheets, never from the browser. A sheet that still needs a decision is not saved. Up to 25 students at a time;
 * `last` ranks again and tells the app when the results are already published.
 * Answer: { success, saved: [{ id, marks }], failed: [{ id, reason, text }] }
 */
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const REASONS: Record<string, string> = {
  online: 'This student has an online attempt in this exam.',
  student: 'The student is not in this exam any more.',
  look: 'This sheet still needs a look.',
  changed: 'The exam was changed after this paper was printed.',
  error: 'Could not be saved. Please try again.',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  const denied = await requireAdmin(req, corsHeaders);
  if (denied) return denied;

  try {
    const body = await req.json().catch(() => null);
    const examId = String(body?.exam_id || ''), wanted: string[] = Array.isArray(body?.registrations) ? [...new Set<string>(body.registrations.map(String))] : [];
    if (!examId || wanted.length > 25) return json({ success: false, error: 'Wrong request' }, 400);

    if (Array.isArray(body?.remove)) {
      const ids = [...new Set<string>(body.remove.map(String))].slice(0, 25);
      const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
      const { data: mine, error } = await db.from('registrations').select('id').eq('exam_id', examId).in('id', ids);
      if (error) throw new Error(error.message);
      // The answers and the result go with the attempt.
      const { data: gone, error: failure } = await db.from('exam_sessions').delete().eq('on_paper', true).in('registration_id', mine.map((r) => r.id)).select('registration_id');
      if (failure) throw new Error(failure.message);
      const removed = gone.map((s) => s.registration_id as string);
      if (removed.length) {
        await db.from('registrations').update({ exam_login_enabled: true }).in('id', removed).eq('approval_status', 'approved');
        await auditLog(req, 'omr_marks_removed', 'exam', examId, examId, { students: removed.length, registrations: removed });
        await refreshPublished(db, examId);
      }
      return json({ success: true, removed });
    }
    const replace = new Set<string>(Array.isArray(body?.replace_online) ? body.replace_online.map(String) : []);
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const all = async <T>(query: () => any): Promise<T[]> => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const out: T[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await query().range(from, from + 999);
        if (error) throw new Error(error.message);
        out.push(...data);
        if (data.length < 1000) return out;
      }
    };
    const { data: exam, error } = await db.from('exams').select('*').eq('id', examId).maybeSingle();
    if (error || !exam) return json({ success: false, error: 'This exam was not found.' });

    const saved: { id: string; marks: number }[] = [], failed: { id: string; reason: string; text: string }[] = [];
    if (wanted.length) {
      const [pages, prints, students, questions] = await Promise.all([
        all<SheetPage>(() => db.from('omr_sheets').select('id, code, page, number, registration_id, filled, unsure, checked, created_at, saved_at').eq('exam_id', examId).order('id')),
        all<PrintRow>(() => db.from('omr_prints').select('code, layout, sets, questions').eq('exam_id', examId).order('id')),
        all<{ id: string; registration_number: string | null }>(() => db.from('registrations').select('id, registration_number').eq('exam_id', examId).eq('approval_status', 'approved').order('id')),
        // deno-lint-ignore no-explicit-any
        all<any>(() => db.from('questions').select('*').eq('exam_id', examId).order('id')),
      ]);
      const sheets = new Map(gatherSheets(pages, prints, students.map((s) => ({ id: s.id, number: s.registration_number ?? '' }))).filter((s) => s.student).map((s) => [s.student!, s]));
      const printOf = new Map(prints.map((p) => [p.code, p])), confirm = new Map(prints.map((p) => [p.code, needsConfirm(changedSince(p, questions))]));
      const live = new Set(questions.map((q) => q.id)), { start, end } = examWindow(exam);

      const one = async (id: string) => {
        const fail = (reason: string) => { failed.push({ id, reason, text: REASONS[reason] }); };
        const sheet = sheets.get(id);
        if (!sheet || sheet.problems.length || !sheet.set || !sheet.code) return fail('look');
        if (confirm.get(sheet.code) && body?.accept_changes !== true) return fail('changed');
        const answers = savedAnswers(printOf.get(sheet.code)!, sheet.set, sheet.answers).filter((a) => live.has(a.question_id));
        const score = scoreExam(exam, questions, answers);
        const { per_question: _, ...result } = score;
        const { data, error: failure } = await db.rpc('save_omr_result', {
          p_registration: id, p_exam: examId, p_start: new Date(start).toISOString(), p_end: new Date(end).toISOString(),
          p_answers: answers, p_result: result, p_sheets: [...sheet.pages, ...sheet.copies].map((p) => p.id), p_replace: replace.has(id),
        });
        if (failure || !data?.ok) {
          if (failure) console.error('[save-omr-results]', id, failure.message);
          return fail(data?.reason ?? 'error');
        }
        saved.push({ id, marks: score.obtained_marks });
      };
      for (let i = 0; i < wanted.length; i += 5) await Promise.all(wanted.slice(i, i + 5).map(one));
      if (saved.length) await auditLog(req, 'omr_marks_saved', 'exam', examId, examId, { students: saved.length, instead_of_online: saved.filter((s) => replace.has(s.id)).length });
    }
    if (body?.last) await refreshPublished(db, examId);
    return json({ success: true, saved, failed });
  } catch (e) {
    console.error('[save-omr-results]', e instanceof Error ? e.message : e);
    return json({ success: false, error: 'The marks could not be saved. Please try again.' }, 500);
  }
});
