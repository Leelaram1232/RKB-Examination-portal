import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/**
 * Shared caller verification for edge functions.
 *
 * Most functions run with verify_jwt = false and the anon key is public in the
 * frontend bundle, so every privileged function must check its caller itself.
 */

export type CallerKind = 'service' | 'admin' | 'none';

function bearerToken(req: Request): string {
  const header = req.headers.get('Authorization') || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

/**
 * Identify the caller:
 *  - 'service' : another edge function calling with the service-role key
 *  - 'admin'   : a signed-in Supabase user with the admin role
 *  - 'none'    : anyone else (anon key, students, no header)
 */
export async function getCallerKind(req: Request): Promise<CallerKind> {
  const token = bearerToken(req);
  if (!token) return 'none';

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (serviceKey && token === serviceKey) return 'service';

  try {
    const service = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey);
    const { data: userData, error: userError } = await service.auth.getUser(token);
    if (userError || !userData?.user) return 'none';

    const { data: role, error: roleError } = await service
      .from('user_roles')
      .select('role')
      .eq('user_id', userData.user.id)
      .eq('role', 'admin')
      .maybeSingle();

    if (roleError) {
      console.error('[auth] role lookup failed:', roleError.message);
      return 'none';
    }
    return role ? 'admin' : 'none';
  } catch (e) {
    console.error('[auth] caller verification failed:', e instanceof Error ? e.message : e);
    return 'none';
  }
}

/** True for admins and internal service-role calls. */
export async function isPrivilegedCaller(req: Request): Promise<boolean> {
  return (await getCallerKind(req)) !== 'none';
}

/**
 * Returns a 401 Response when the caller is not an admin (or service role),
 * otherwise null. Usage:
 *   const denied = await requireAdmin(req, corsHeaders);
 *   if (denied) return denied;
 */
export async function requireAdmin(
  req: Request,
  corsHeaders: Record<string, string>,
): Promise<Response | null> {
  if (await isPrivilegedCaller(req)) return null;
  return new Response(
    JSON.stringify({ success: false, error: 'Unauthorized: admin access required' }),
    { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  );
}

/**
 * Write an admin audit-log row with the real admin as actor (edge functions use the
 * service role, so DB triggers cannot see who called). Never throws.
 */
export async function auditLog(
  req: Request,
  action: string,
  entity: string,
  entityId: string | null,
  examId: string | null,
  details?: Record<string, unknown>,
): Promise<void> {
  try {
    const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const token = bearerToken(req);
    let actorId: string | null = null;
    let actorEmail: string | null = null;
    if (token && token !== Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) {
      const { data } = await service.auth.getUser(token);
      actorId = data?.user?.id ?? null;
      actorEmail = data?.user?.email ?? null;
    }
    const { error } = await service.from('admin_audit_log').insert({
      actor_id: actorId,
      actor_email: actorEmail,
      action,
      entity,
      entity_id: entityId,
      exam_id: examId,
      details: details ?? null,
    });
    if (error) console.error('[audit] insert failed:', error.message);
  } catch (e) {
    console.error('[audit] failed:', e instanceof Error ? e.message : e);
  }
}

/** Escape user-controlled text before inserting it into HTML (emails). */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
