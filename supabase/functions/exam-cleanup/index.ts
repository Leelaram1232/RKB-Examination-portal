import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireAdmin } from '../_shared/auth.ts';
import { tidyClips } from '../_shared/clips.ts';
import { PICTURES, picturesToDelete } from '../_shared/pictures.ts';

/**
 * exam-cleanup (admin). The dashboard calls it once a day.
 *
 * Deletes pictures of scanned OMR sheets after 60 days, camera and screen pictures that are no longer needed (see picturesToDelete) and old rows such as login attempts.
 * Stops after 40 seconds and goes on the next time: { deleted, more }.
 */
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUDGET_MS = 40_000;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  const denied = await requireAdmin(req, corsHeaders);
  if (denied) return denied;

  try {
    const until = Date.now() + BUDGET_MS;
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const bucket = db.storage.from(PICTURES);
    const { error: tidyError } = await db.rpc('exam_tidy');
    if (tidyError) return json({ success: false, error: tidyError.message }, 500);

    /** The students' folders inside `parent`, all pages. */
    const folders = async (parent: string) => {
      const out: string[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await bucket.list(parent, { limit: 1000, offset });
        if (error) throw error;
        out.push(...data.filter((f) => UUID_RE.test(f.name)).map((f) => f.name));
        if (data.length < 1000) return out;
      }
    };

    let deleted = await tidyClips(db);
    let more = false;
    // Scanned OMR sheets: only the pictures go, what was read stays. By age, so those of deleted exams go too.
    const scans = db.storage.from('omr-scans');
    const { data: exams } = await scans.list('', { limit: 1000 }); // no bucket yet: nothing to do
    for (const exam of (exams ?? []).filter((f) => UUID_RE.test(f.name))) {
      if (Date.now() > until - 20_000) { more = true; break; }
      const { data: files } = await scans.list(exam.name, { limit: 1000, sortBy: { column: 'created_at', order: 'asc' } });
      const old = (files ?? []).filter((f) => f.created_at && Date.now() - Date.parse(f.created_at) > 60 * 86_400_000).map((f) => `${exam.name}/${f.name}`);
      if (!old.length) continue;
      const { error } = await scans.remove(old);
      if (error) throw error;
      deleted += old.length;
      if (old.length === 1000) more = true;
    }
    for (const parent of ['', 'screen']) {
      const ids = await folders(parent);
      for (let i = 0; i < ids.length && !more; i += 100) {
        const part = ids.slice(i, i + 100);
        const { data: sessions, error } = await db.from('exam_sessions').select('id, start_time, created_at, proctoring_violations').in('id', part);
        if (error) throw error; // never delete when the sessions could not be read
        const byId = new Map(sessions.map((s) => [s.id, s]));
        for (const id of part) {
          if (Date.now() > until) { more = true; break; }
          const s = byId.get(id);
          // Without a session the student or the exam was deleted.
          const started = s ? Date.parse(s.start_time || s.created_at) : 0;
          if (Date.now() - started < 7 * 86_400_000) continue;
          const folder = parent ? `${parent}/${id}` : id;
          for (let offset = 0; ;) {
            const { data: files, error: listError } = await bucket.list(folder, { limit: 1000, offset });
            if (listError) throw listError;
            const old = picturesToDelete(files.map((f) => f.name), started, Array.isArray(s?.proctoring_violations) ? s.proctoring_violations : [], Date.now());
            if (old.length) {
              const { error: removeError } = await bucket.remove(old.map((n) => `${folder}/${n}`));
              if (removeError) throw removeError;
              deleted += old.length;
            }
            if (files.length < 1000) break;
            offset += files.length - old.length; // the deleted ones moved the rest up
            if (Date.now() > until) { more = true; break; }
          }
        }
      }
    }
    return json({ success: true, deleted, more });
  } catch (e) {
    console.error('[exam-cleanup]', e);
    return json({ success: false, error: (e as Error)?.message || 'Cleanup failed' }, 500);
  }
});
