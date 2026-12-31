import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { getCallerKind } from '../_shared/auth.ts';
import { sendNextClips } from '../_shared/clips.ts';

/**
 * send-clips: mails the videos of warnings to the admins and deletes them. One mail for each call: { sent, more, problem? }.
 *
 * Body: { session_id }  the student's page, after the exam is submitted. It can only send what is waiting for this exam.
 *       { exam_id? }    an admin: what is still waiting, for one exam or all. `force` tries again what failed many times.
 */
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const session = UUID_RE.test(String(body?.session_id || '')) ? String(body.session_id) : undefined;
    const exam = UUID_RE.test(String(body?.exam_id || '')) ? String(body.exam_id) : undefined;
    if (!session && (await getCallerKind(req)) === 'none') return json({ success: false, error: 'Unauthorized: admin access required' }, 401);
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const done = await sendNextClips(db, { session, exam: session ? undefined : exam, force: !session && !!body?.force });
    return json({ success: true, ...done });
  } catch (e) {
    console.error('[send-clips]', e);
    return json({ success: false, error: 'The videos could not be sent. They are kept and tried again.' }, 500);
  }
});
