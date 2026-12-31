import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { auditLog, getCallerKind } from '../_shared/auth.ts';
import { manageAdmins, Refused } from '../_shared/admins.ts';

/**
 * manage-admins: the Settings page. Body: { action, ... }
 *   list                             all admins
 *   add     { email, name?, again? } main admin only. The person gets a mail, and no access until the first password is replaced.
 *   remove  { user_id }              main admin only
 *   clips   { user_id, on }          who gets the videos of warnings
 *   me, first_password { password }  a new admin, before having access
 *
 * The first password is the secret ADMIN_FIRST_PASSWORD, never a part of the website.
 */
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
    const { data, error } = await db.auth.getUser(token);
    if (error || !data?.user?.email) return json({ success: false, error: 'Please log in again.' }, 401);
    const body = await req.json().catch(() => ({}));
    const caller = { id: data.user.id, email: data.user.email };
    const reply = await manageAdmins(db, caller, (await getCallerKind(req)) === 'admin', body, Deno.env.get('ADMIN_FIRST_PASSWORD') || '');
    if (body.action === 'add' || body.action === 'remove') await auditLog(req, body.action === 'add' ? 'admin_added' : 'admin_removed', 'admin', body.user_id ?? null, null, { email: body.email });
    return json({ success: true, ...reply });
  } catch (e) {
    if (e instanceof Refused) return json({ success: false, error: e.message });
    console.error('[manage-admins]', e);
    const missing = /admin_members/.test(String((e as Error)?.message));
    return json({ success: false, error: missing ? 'The database update is missing. Run 20261231000001_clips_and_admins.sql in Supabase.' : 'That did not work. Please try again.' }, 500);
  }
});
