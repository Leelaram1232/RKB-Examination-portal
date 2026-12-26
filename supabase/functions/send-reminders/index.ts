// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON from Supabase / AI providers */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireAdmin } from '../_shared/auth.ts';
import { sendEach, sendEmail } from '../_shared/mailer.ts';
import { examReminder } from '../_shared/mails.ts';

/**
 * send-reminders (service role or admin)
 *
 * Scheduled daily (pg_cron, see docs/REMINDERS.md): emails every approved student whose
 * exam is TOMORROW (India time) a reminder with their hall-ticket link.
 * Each exam is reminded at most once (reminder_log unique key claims it before sending).
 *
 * Body (optional): { exam_id } — admin manual send for one exam, ignoring the date.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const MAX_EMAILS_PER_RUN = 300;
const KIND = 'exam_tomorrow';

function istDate(offsetDays: number) {
  const ist = new Date(Date.now() + 5.5 * 3600_000 + offsetDays * 86_400_000);
  return ist.toISOString().slice(0, 10);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  const denied = await requireAdmin(req, corsHeaders);
  if (denied) return denied;

  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const body = await req.json().catch(() => ({}));

    let examQuery = supabase.from('exams').select('id, exam_name, exam_date, exam_time, duration_minutes, reminders_enabled');
    examQuery = body?.exam_id ? examQuery.eq('id', body.exam_id) : examQuery.eq('exam_date', istDate(1)).eq('reminders_enabled', true);
    const { data: exams, error } = await examQuery;
    if (error) return json({ success: false, error: error.message }, 500);

    const report: any[] = [];
    for (const exam of exams || []) {
      // Claim the reminder first so parallel runs cannot double-send
      const { data: claim, error: claimErr } = await supabase
        .from('reminder_log')
        .insert({ exam_id: exam.id, kind: KIND })
        .select('id')
        .maybeSingle();
      if (claimErr || !claim) {
        report.push({ exam_id: exam.id, skipped: 'already sent' });
        continue;
      }

      const { data: regs } = await supabase
        .from('registrations')
        .select('student_id, registration_number, exam_password, profiles:student_id ( full_name, email )')
        .eq('exam_id', exam.id)
        .eq('approval_status', 'approved')
        .limit(MAX_EMAILS_PER_RUN);

      // Students added by the RKB app have no email here. The app reminds them.
      const list = (regs || [])
        .map((r: any) => ({ ...r, profile: Array.isArray(r.profiles) ? r.profiles[0] : r.profiles }))
        .filter((r: any) => r.profile?.email);
      const when = exam.exam_date === istDate(1) ? 'tomorrow' : 'soon';
      const { sent, failed } = await sendEach(list, (r: any) => {
        const mail = examReminder({ name: r.profile.full_name, email: r.profile.email, registrationNumber: r.registration_number }, exam, when, r.exam_password);
        return sendEmail(r.profile.email, mail.subject, mail.html);
      });
      await supabase.from('reminder_log').update({ recipients: sent, failed }).eq('id', claim.id);
      report.push({ exam_id: exam.id, exam_name: exam.exam_name, sent, failed });
    }
    return json({ success: true, date: istDate(1), report });
  } catch (e) {
    console.error('[send-reminders] error:', e instanceof Error ? e.message : e);
    return json({ success: false, error: 'Internal error' }, 500);
  }
});
