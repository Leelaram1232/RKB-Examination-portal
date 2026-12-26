import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireAdmin } from '../_shared/auth.ts';
import { sendEach, sendEmail } from '../_shared/mailer.ts';
import { resultPublished } from '../_shared/mails.ts';

/**
 * send-result-emails (admin): emails marks and rank.
 * Body: { exam_id }                                             everyone who has a result
 *       { exam_id, student_id, pdf_attachment?, pdf_filename? } one student, with the scorecard
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  const denied = await requireAdmin(req, corsHeaders);
  if (denied) return denied;

  try {
    const { exam_id, student_id, pdf_attachment, pdf_filename } = await req.json();
    if (!exam_id) return json({ success: false, error: 'Missing exam_id' }, 400);
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const { data: exam } = await supabase.from('exams').select('id, exam_name, exam_code, total_marks, app_test_id').eq('id', exam_id).maybeSingle();
    if (!exam) return json({ success: false, error: 'Exam not found' }, 404);

    let regQuery = supabase.from('registrations').select('student_id, registration_number, app_student_id').eq('exam_id', exam_id);
    let resultQuery = supabase.from('results').select('student_id, obtained_marks, rank, is_pass').eq('exam_id', exam_id);
    if (student_id) {
      regQuery = regQuery.eq('student_id', student_id);
      resultQuery = resultQuery.eq('student_id', student_id);
    }
    const [{ data: regs, error: regError }, { data: results, error: resultError }] = await Promise.all([regQuery, resultQuery]);
    if (regError || resultError) throw new Error((regError || resultError)!.message);

    const resultOf = new Map((results || []).map((r) => [r.student_id, r]));
    // The RKB app emails its own students, so they are left out unless the admin picks one.
    const due = (regs || []).filter((r) => resultOf.has(r.student_id) && (student_id || !(exam.app_test_id && r.app_student_id)));

    const profileOf = new Map<string, { id: string; full_name: string; email: string | null }>();
    for (let i = 0; i < due.length; i += 100) {
      const { data, error } = await supabase.from('profiles').select('id, full_name, email').in('id', due.slice(i, i + 100).map((r) => r.student_id));
      if (error) throw new Error(error.message);
      for (const p of data || []) profileOf.set(p.id, p);
    }

    const list = due.filter((r) => profileOf.get(r.student_id)?.email);
    if (student_id && !list.length) return json({ success: false, error: due.length ? 'This student has no email address' : 'This student has no result yet' }, 400);

    const { sent, failed } = await sendEach(list, async (reg) => {
      const profile = profileOf.get(reg.student_id)!;
      const result = resultOf.get(reg.student_id)!;
      const attachment = student_id && pdf_attachment
        ? { content: pdf_attachment, filename: pdf_filename || `${exam.exam_code}_Scorecard.pdf` }
        : undefined;
      const mail = resultPublished(
        { name: profile.full_name, email: profile.email!, registrationNumber: reg.registration_number },
        exam,
        { marks: result.obtained_marks ?? 0, total: exam.total_marks, rank: result.rank, passed: result.is_pass, attached: !!attachment },
      );
      return await sendEmail(profile.email!, mail.subject, mail.html, attachment);
    });

    if (student_id && !sent) return json({ success: false, error: 'The email could not be sent' }, 502);
    return json({ success: true, message: `${sent} sent, ${failed} failed`, sent_count: sent, fail_count: failed });
  } catch (error) {
    console.error('[send-result-emails]', error instanceof Error ? error.message : error);
    return json({ success: false, error: 'Internal error' }, 500);
  }
});
