import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireAdmin } from '../_shared/auth.ts';
import { rankExam } from '../_shared/ranking.ts';
import { submitTimeOver } from '../_shared/timeOver.ts';
import { appAudience, appEnv, pushDetails, pushResults, sendToApp, tellAppDeleted } from '../_shared/appConnection.ts';

/**
 * publish-results (admin only)
 * Body: { exam_id, action?: 'publish' (default) | 'unpublish' | 'resend' | 'details' }
 *       { app_test_id, action: 'deleted' }
 *       { action: 'app_students' }                                  who can get an exam in the RKB app
 *       { exam_id, action: 'send_to_app', audience, tell }          makes the exam's test in the RKB app
 *
 * First submits the exams of students whose time is over but who never pressed Submit.
 * Ranks every result first, then publishes. If any rank cannot be saved, nothing is published,
 * so students never see missing or old ranks.
 * Exams from the RKB app also have their results sent to the app (or withdrawn). If the app cannot be
 * reached, the portal's own publish still stands and app_sync says what went wrong; 'resend' tries again.
 * 'details' tells the app about an edited exam, and 'deleted' about one that was deleted here.
 */
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Expected refusals use status 200 + success:false so the admin page can show the reason.
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

/** The app's server does not know these actions until its own update is deployed. */
const older = (error?: string) => (error === 'Unknown action' ? 'The RKB app needs its update first: deploy exam-results-in in the app project.' : error);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  const denied = await requireAdmin(req, corsHeaders);
  if (denied) return denied;

  try {
    const body = await req.json().catch(() => null);
    const examId = String(body?.exam_id || '');
    if (!examId && body?.action !== 'deleted' && body?.action !== 'app_students') return json({ success: false, error: 'Missing exam_id' }, 400);

    const url = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const service = createClient(url, serviceKey);

    const action = String(body?.action || 'publish');
    // Change the exam as the signed-in admin, so the audit log records who did it.
    const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') || serviceKey, {
      global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
    });

    if (action === 'deleted') {
      if (!body.app_test_id) return json({ success: false, error: 'Missing app_test_id' }, 400);
      const told = await tellAppDeleted(service, String(body.app_test_id), appEnv());
      return json({ success: told.ok, error: told.ok ? undefined : told.error });
    }
    if (action === 'app_students') {
      const { ok, error, students } = await appAudience(appEnv());
      return json({ success: ok, error: older(error), students });
    }
    if (action === 'send_to_app') {
      const made = await sendToApp(service, examId, body.audience || {}, body.tell === true, appEnv());
      return json({ success: made.ok, error: older(made.error), students: made.students });
    }
    if (action === 'details') {
      const app_sync = await pushDetails(service, examId, appEnv());
      return json({ success: !app_sync.linked || !!app_sync.ok, error: app_sync.message || undefined, app_sync });
    }
    if (action === 'unpublish') {
      const { data, error } = await asCaller.from('exams')
        .update({ results_published: false, results_published_at: null }).eq('id', examId).select('id');
      if (error || !data?.length) return json({ success: false, error: 'Failed to unpublish results' });
      return json({ success: true, app_sync: await pushResults(service, examId, appEnv()) });
    }
    if (action === 'resend') {
      await submitTimeOver(service, examId, url, serviceKey);
      await rankExam(service, examId);
      const app_sync = await pushResults(service, examId, appEnv());
      return json({ success: !!app_sync.ok, error: app_sync.ok ? undefined : app_sync.message || 'This exam is not from the RKB app.', app_sync });
    }
    if (action !== 'publish') return json({ success: false, error: 'Unknown action' }, 400);

    await submitTimeOver(service, examId, url, serviceKey);
    const ranking = await rankExam(service, examId);
    if (ranking.total_results === 0) return json({ success: false, error: 'No student has a result for this exam yet.' });
    if (ranking.failed_updates > 0) {
      return json({ success: false, error: `${ranking.failed_updates} ranks could not be saved. Nothing was published; please try again.` });
    }

    const publishedAt = new Date().toISOString();
    const { data, error } = await asCaller
      .from('exams')
      .update({ results_published: true, results_published_at: publishedAt })
      .eq('id', examId)
      .select('id');
    if (error || !data?.length) {
      console.error('[publish-results] publish failed:', error?.message || 'no row updated');
      return json({ success: false, error: 'Ranks were calculated, but the results could not be published. Please try again.' });
    }

    const app_sync = await pushResults(service, examId, appEnv());
    return json({ success: true, results_published_at: publishedAt, ...ranking, app_sync });
  } catch (e) {
    console.error('[publish-results] unexpected error:', e instanceof Error ? e.message : e);
    return json({ success: false, error: 'Internal error' }, 500);
  }
});
