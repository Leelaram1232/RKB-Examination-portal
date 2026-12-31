import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { checkBridge } from '../_shared/bridge.ts';
import { cancelExam, createLaunch, listFreeExams, studentStates, upsertExam } from '../_shared/appConnection.ts';

/**
 * app-bridge: called only by the RKB app's server, with a signature (see _shared/bridge.ts).
 * Body: { action: 'upsert_exam', test, students, exam_id? } | { action: 'cancel_exam', test_id } | { action: 'list_exams' } | { action: 'launch', test_id, student }
 *       { action: 'states', student_id, test_ids }
 */
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'Not allowed' }, 405);
  const raw = await req.text();
  const refused = await checkBridge(Deno.env.get('EXAM_BRIDGE_SECRET'), 'portal', req.headers, raw);
  if (refused) {
    console.error('[app-bridge] refused:', refused);
    return json({ ok: false, error: 'The exam portal refused the call. Check that EXAM_BRIDGE_SECRET is the same in both projects.' }, 401);
  }
  try {
    const body = JSON.parse(raw);
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    switch (body.action) {
      case 'upsert_exam':
        if (!Array.isArray(body.students)) return json({ ok: false, error: 'Missing student list' }, 400);
        return json(await upsertExam(db, body.test, body.students, body.exam_id ? String(body.exam_id) : undefined));
      case 'list_exams': return json(await listFreeExams(db));
      case 'cancel_exam': return json(await cancelExam(db, String(body.test_id)));
      case 'launch': return json(await createLaunch(db, String(body.test_id), body.student));
      case 'states':
        if (!body.student_id || !Array.isArray(body.test_ids)) return json({ ok: false, error: 'Missing student' }, 400);
        return json(await studentStates(db, String(body.student_id), body.test_ids.map(String)));
      default: return json({ ok: false, error: 'Unknown action' }, 400);
    }
  } catch (e) {
    console.error('[app-bridge] error:', e instanceof Error ? e.message : e);
    return json({ ok: false, error: 'The exam portal had a problem. Please try again.' }, 500);
  }
});
