// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON from Supabase / AI providers */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireAdmin, escapeHtml } from '../_shared/auth.ts';
import { sendEmail, siteUrl } from '../_shared/mailer.ts';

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

function reminderHtml(name: string, exam: any, link: string) {
  return `<!DOCTYPE html><html><body style="font-family:Segoe UI,Arial,sans-serif;background:#f4f4f4;padding:20px">
<table width="600" align="center" style="background:#fff;border-radius:8px;padding:28px">
<tr><td>
<h2 style="color:#1976D2;margin:0 0 16px">Your exam is tomorrow</h2>
<p>Dear <strong>${escapeHtml(name)}</strong>,</p>
<p>This is a reminder that <strong>${escapeHtml(exam.exam_name)}</strong> is scheduled for
<strong>${escapeHtml(exam.exam_date)}</strong> at <strong>${escapeHtml(exam.exam_time)}</strong>.</p>
<ul style="line-height:1.8;color:#444">
<li>Log in 15 minutes early with your email and date of birth (DDMMYY).</li>
<li>Check your camera, microphone and internet connection today.</li>
<li>Sit alone in a quiet, well-lit room. Keep phones away.</li>
</ul>
<p style="text-align:center;margin:24px 0"><a href="${link}" style="background:#1976D2;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600">Download Hall Ticket</a></p>
<p style="color:#777;font-size:13px">RKB Exam Portal</p>
</td></tr></table></body></html>`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  const denied = await requireAdmin(req, corsHeaders);
  if (denied) return denied;

  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const body = await req.json().catch(() => ({}));

    let examQuery = supabase.from('exams').select('id, exam_name, exam_date, exam_time, reminders_enabled');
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
        .select('student_id, profiles:student_id ( full_name, email )')
        .eq('exam_id', exam.id)
        .eq('approval_status', 'approved')
        .limit(MAX_EMAILS_PER_RUN);

      const link = `${siteUrl()}/exam/${exam.id}/hall-ticket`;
      let sent = 0;
      let failed = 0;
      for (const r of regs || []) {
        const p: any = Array.isArray((r as any).profiles) ? (r as any).profiles[0] : (r as any).profiles;
        if (!p?.email) { failed++; continue; }
        const ok = await sendEmail(p.email, `Reminder: ${exam.exam_name} is tomorrow`, reminderHtml(p.full_name || 'Student', exam, link))
          .catch(() => false);
        if (ok) sent++; else failed++;
        await new Promise((res) => setTimeout(res, 150));
      }
      await supabase.from('reminder_log').update({ recipients: sent, failed }).eq('id', claim.id);
      report.push({ exam_id: exam.id, exam_name: exam.exam_name, sent, failed });
    }
    return json({ success: true, date: istDate(1), report });
  } catch (e) {
    console.error('[send-reminders] error:', e instanceof Error ? e.message : e);
    return json({ success: false, error: 'Internal error' }, 500);
  }
});
