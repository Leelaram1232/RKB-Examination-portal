import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { clipPlaces } from '../_shared/clips.ts';
import { jpegBytes, PICTURES } from '../_shared/pictures.ts';

/**
 * proctoring-event
 *
 * Students write the exam without a Supabase login, so their browser cannot touch the
 * database itself. The session id is the key.
 *
 * Body: { session_id, action, ... }
 *   pulse      { camera_ok, picture?, screen?, read?, ends? } "I am here", every half minute. Gives the state of the exam, the
 *                                                     time left and the teacher's messages. `read`: ids of messages read.
 *                                                     `ends`: [{ id, seconds }] how long recorded things lasted.
 *   violation  { id, type, details?, picture?, place?, late? }  counted. place: the question; late: seconds ago. The last one pauses the exam (exam_record in the database).
 *   warning    the same                                in the record, not counted
 *   clip       { id, type, kinds, ext }                where to upload the videos of a warning. Empty when none are wanted.
 *   status, heartbeat, camera_heartbeat, block         for exam pages opened before the update
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const recordId = (id: unknown) => String(id || '').replace(/[^\w-]/g, '').slice(0, 40);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ success: false, error: 'Method not allowed' }, 405);

  try {
    const body = await req.json().catch(() => null);
    const session = String(body?.session_id || '');
    const action = String(body?.action || '');
    if (!UUID_RE.test(session) || !action) return json({ success: false, error: 'session_id and action are required' }, 400);

    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const store = async (name: string, bytes: Uint8Array) => {
      const { error } = await db.storage.from(PICTURES).upload(`${session}/${name}`, bytes, { contentType: 'image/jpeg', upsert: true, cacheControl: '0' });
      if (error) console.error('[proctoring-event] picture not stored:', error.message);
      return !error;
    };
    const answer = (data: Record<string, unknown> | null, error: { message: string } | null) => {
      if (error) {
        console.error(`[proctoring-event] ${action} failed:`, error.message);
        return json({ success: false, error: 'The exam server is not ready' }, 500);
      }
      return data ? json({ success: true, ...data }) : json({ success: false, error: 'Session not found' }, 404);
    };

    switch (action) {
      case 'pulse':
      case 'heartbeat':
      case 'camera_heartbeat': {
        const picture = jpegBytes(body.picture);
        const screen = jpegBytes(body.screen);
        const read = Array.isArray(body.read) ? body.read.filter((id: unknown) => UUID_RE.test(String(id))).slice(0, 50) : null;
        const camera = typeof body.camera_ok === 'boolean' ? body.camera_ok : body.camera_status ? body.camera_status === 'active' : null;
        const ends = (Array.isArray(body.ends) ? body.ends : []).slice(0, 50)
          .map((e: { id?: unknown; seconds?: unknown }) => ({ id: recordId(e?.id), seconds: Math.round(Number(e?.seconds)) })).filter((e: { id: string; seconds: number }) => e.id && e.seconds > 0);
        if (ends.length) {
          const { error: unwritten } = await db.rpc('exam_ended', { p_session: session, p_ends: ends });
          if (unwritten) console.error('[proctoring-event] how long it lasted is not stored:', unwritten.message);
        }
        const { data, error } = await db.rpc('exam_pulse', { p_session: session, p_camera: camera, p_picture: !!picture, p_screen: !!screen, p_read: read?.length ? read : null });
        // Only after the database knows the session, so strangers cannot fill the folder.
        if (data && !data.is_completed) await Promise.all([picture && store('live.jpg', picture), screen && store('screen.jpg', screen)]);
        return answer(data, error);
      }

      case 'violation':
      case 'warning': {
        const id = recordId(body.id) || crypto.randomUUID();
        const record: Record<string, unknown> = { id, type: String(body.type || 'Warning').slice(0, 60) };
        if (body.details != null) record.details = String(body.details).slice(0, 300);
        if (body.place) record.place = String(body.place).slice(0, 80);
        // After an internet problem it arrives later than it happened.
        const late = Math.round(Number(body.late));
        if (late >= 3 && late <= 3600) record.late = late;
        const picture = jpegBytes(body.picture);
        if (picture) {
          const { data: state } = await db.rpc('exam_state', { p_session: session });
          const name = `v_${Date.now()}_${id}.jpg`;
          if (state && !state.is_completed && await store(name, picture)) record.picture = name;
        }
        const { data, error } = await db.rpc('exam_record', { p_session: session, p_record: record, p_counted: action === 'violation' });
        return answer(data, error);
      }

      case 'clip':
        return json({ success: true, places: (await clipPlaces(db, session, body)) ?? [] });

      case 'status': {
        const { data, error } = await db.rpc('exam_state', { p_session: session });
        return answer(data, error);
      }

      case 'block': {
        const { error } = await db.from('exam_sessions')
          .update({ is_blocked: true, blocked_at: new Date().toISOString(), block_reason: 'warnings' })
          .eq('id', session).eq('is_completed', false).eq('is_blocked', false);
        return error ? answer(null, error) : json({ success: true });
      }

      default:
        return json({ success: false, error: `Unknown action: ${action}` }, 400);
    }
  } catch (e) {
    console.error('[proctoring-event] unexpected error:', e instanceof Error ? e.message : e);
    return json({ success: false, error: 'Internal error' }, 500);
  }
});
