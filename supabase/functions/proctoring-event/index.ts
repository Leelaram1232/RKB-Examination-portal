import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/**
 * proctoring-event
 *
 * Students take the exam without a Supabase login, so RLS blocks their browser
 * from writing to exam_sessions. All proctoring reads/writes go through this
 * function, which validates the session id and only touches proctoring columns.
 *
 * Body: { session_id, action, ...payload }
 *   status            -> returns block/violation state (used on load and while blocked)
 *   heartbeat         -> heartbeat_at
 *   camera_heartbeat  -> camera_heartbeat_at, camera_status ('active'|'disconnected')
 *   snapshot          -> latest_snapshot_url  (path must be "<session_id>/...")
 *   screen            -> latest_screen_url    (path must be "screen/<session_id>/...")
 *   violation         -> appends { type, details, timestamp } and increments violation_count
 *   warning           -> appends { type, details, timestamp, counted:false } (automatic nudge, not counted)
 *   block             -> is_blocked = true, blocked_at = now
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_VIOLATION_RECORDS = 200;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ success: false, error: 'Method not allowed' }, 405);

  try {
    const body = await req.json().catch(() => null);
    const sessionId = String(body?.session_id || '');
    const action = String(body?.action || '');

    if (!UUID_RE.test(sessionId) || !action) {
      return json({ success: false, error: 'session_id and action are required' }, 400);
    }

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const { data: session, error } = await supabase
      .from('exam_sessions')
      .select('id, is_completed, is_blocked, exam_status, violation_count, proctoring_violations')
      .eq('id', sessionId)
      .maybeSingle();

    if (error) {
      console.error('[proctoring-event] lookup failed:', error.message);
      return json({ success: false, error: 'Session lookup failed' }, 500);
    }
    if (!session) return json({ success: false, error: 'Session not found' }, 404);

    if (action === 'status') {
      return json({
        success: true,
        is_blocked: !!session.is_blocked,
        is_completed: !!session.is_completed,
        exam_status: session.exam_status,
        violation_count: session.violation_count || 0,
        proctoring_violations: Array.isArray(session.proctoring_violations) ? session.proctoring_violations : [],
      });
    }

    // No writes once the exam is finished
    if (session.is_completed || session.exam_status === 'finally_submitted' || session.exam_status === 'terminated_by_admin') {
      return json({ success: false, error: 'Session already completed' }, 409);
    }

    const now = new Date().toISOString();
    let update: Record<string, unknown> = {};
    let extra: Record<string, unknown> = {};

    switch (action) {
      case 'heartbeat':
        update = { heartbeat_at: now };
        break;

      case 'camera_heartbeat': {
        const status = body?.camera_status === 'active' ? 'active' : 'disconnected';
        update = { camera_heartbeat_at: now, camera_status: status };
        break;
      }

      case 'snapshot': {
        const path = String(body?.path || '');
        if (!path.startsWith(`${sessionId}/`) || path.length > 200) {
          return json({ success: false, error: 'Invalid snapshot path' }, 400);
        }
        update = { latest_snapshot_url: path, snapshot_updated_at: now };
        break;
      }

      case 'screen': {
        const path = String(body?.path || '');
        if (!path.startsWith(`screen/${sessionId}/`) || path.length > 200) {
          return json({ success: false, error: 'Invalid screen path' }, 400);
        }
        update = { latest_screen_url: path };
        break;
      }

      case 'violation': {
        const type = String(body?.type || 'unknown').slice(0, 60);
        const details = body?.details != null ? String(body.details).slice(0, 300) : undefined;
        const list = Array.isArray(session.proctoring_violations) ? session.proctoring_violations : [];
        const record: Record<string, unknown> = { type, timestamp: now };
        if (details) record.details = details;
        const nextList = [...list, record].slice(-MAX_VIOLATION_RECORDS);
        const nextCount = (session.violation_count || 0) + 1;
        update = { violation_count: nextCount, proctoring_violations: nextList };
        extra = { violation_count: nextCount, proctoring_violations: nextList };
        break;
      }

      // Automatic on-screen warning shown to the student: logged for the admin
      // timeline but NOT counted towards max_violations.
      case 'warning': {
        const type = String(body?.type || 'Warning').slice(0, 60);
        const details = body?.details != null ? String(body.details).slice(0, 300) : undefined;
        const list = Array.isArray(session.proctoring_violations) ? session.proctoring_violations : [];
        const record: Record<string, unknown> = { type, timestamp: now, counted: false };
        if (details) record.details = details;
        update = { proctoring_violations: [...list, record].slice(-MAX_VIOLATION_RECORDS) };
        break;
      }

      case 'block':
        update = { is_blocked: true, blocked_at: now };
        break;

      default:
        return json({ success: false, error: `Unknown action: ${action}` }, 400);
    }

    const { error: updateError } = await supabase.from('exam_sessions').update(update).eq('id', sessionId);
    if (updateError) {
      console.error(`[proctoring-event] ${action} update failed:`, updateError.message);
      return json({ success: false, error: 'Update failed' }, 500);
    }

    return json({ success: true, ...extra });
  } catch (e) {
    console.error('[proctoring-event] unexpected error:', e instanceof Error ? e.message : e);
    return json({ success: false, error: 'Internal error' }, 500);
  }
});
