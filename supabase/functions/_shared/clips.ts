// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped rows from Supabase */
import { sendWithFiles, type MailFile } from './bigMail.ts';
import { warningClips } from './mails.ts';

/** Short videos of warnings: <session>/<record>_camera.mp4. They are mailed to the admins after the exam and then deleted. */
export const CLIPS = 'warning-clips';
/** Camera and screen together. */
export const MOST_FILES = 24;
/** All students together, so the free storage never fills up. */
const MOST_WAITING = 900;
/** Files in one mail. More go into the next mail. */
export const MAIL_BYTES = 6_000_000;
const CLAIM_MS = 3 * 60_000;
export const MOST_ATTEMPTS = 6;

export interface ClipRow { id: string; session_id: string; exam_id: string; record_id: string; type: string; kind: 'camera' | 'screen'; path: string; created_at: string; attempts: number }

const DONE = ['finally_submitted', 'terminated_by_admin', 'auto_submitted'];
/** The student is finished, or the time was over long ago and the browser never said so. */
export function isOver(s: any, minutes: number, now = Date.now()) {
  if (s?.is_completed || DONE.includes(s?.exam_status)) return true;
  return !!s?.start_time && Date.parse(s.start_time) + (minutes + (s.is_blocked ? 360 : 30)) * 60_000 < now; // a pause makes the exam longer
}

/** Fits the files into mails, in the order they were made. Camera and screen of one warning stay together when they can. */
export function firstMail<T extends { record_id: string; size: number }>(files: T[], most = MAIL_BYTES): T[] {
  const out: T[] = [];
  let total = 0;
  for (const id of new Set(files.map((f) => f.record_id))) {
    const both = files.filter((f) => f.record_id === id), size = both.reduce((n, f) => n + f.size, 0);
    if (out.length && total + size > most) break;
    out.push(...both);
    total += size;
  }
  return out;
}

/** Places to upload one warning's files to. Null: this exam makes no clips, or there are enough of them. */
export async function clipPlaces(db: any, session: string, body: any) {
  const { data: s, error } = await db.from('exam_sessions')
    .select('id, is_completed, submitted_at, registrations!inner(exam_id, exams!inner(record_clips))').eq('id', session).maybeSingle();
  if (error) throw new Error(error.message);
  if (!s) return null;
  const registration = s.registrations, exam = registration.exams;
  if (!exam?.record_clips) return null;
  // The last warning can end the exam while its video is still being made.
  if (s.is_completed && !(s.submitted_at && Date.now() - Date.parse(s.submitted_at) < 10 * 60_000)) return null;
  const record = String(body.id || '').replace(/[^\w-]/g, '').slice(0, 40), ext = body.ext === 'webm' ? 'webm' : 'mp4';
  const kinds = ['camera', 'screen'].filter((k) => Array.isArray(body.kinds) && body.kinds.includes(k));
  if (!record || !kinds.length) return null;
  const [{ count: mine }, { count: all }] = await Promise.all([
    db.from('warning_clips').select('id', { count: 'exact', head: true }).eq('session_id', session),
    db.from('warning_clips').select('id', { count: 'exact', head: true }).is('mailed_at', null),
  ]);
  if ((mine ?? 0) + kinds.length > MOST_FILES || (all ?? 0) >= MOST_WAITING) return null;
  const places = [];
  for (const kind of kinds) {
    const path = `${session}/${record}_${kind}.${ext}`;
    const { data, error: refused } = await db.storage.from(CLIPS).createSignedUploadUrl(path, { upsert: true });
    if (refused) throw new Error(refused.message);
    places.push({ kind, path, token: data.token });
  }
  const { error: failed } = await db.from('warning_clips').upsert(places.map(({ kind, path }) => ({
    session_id: session, exam_id: registration.exam_id, record_id: record, type: String(body.type || 'Warning').slice(0, 60), kind, path,
  })), { onConflict: 'session_id,record_id,kind', ignoreDuplicates: true });
  if (failed) throw new Error(failed.message);
  return places;
}

/**
 * Sends one mail: the next clips of one student whose exam is over. The files are deleted only after the mail server took the mail.
 * One mail for each call keeps a function call small; `more` tells the caller to ask again.
 */
export async function sendNextClips(db: any, only: { session?: string; exam?: string; force?: boolean }): Promise<{ sent: number; more: boolean; problem?: string }> {
  const nothing = { sent: 0, more: false };
  const claimable = new Date(Date.now() - CLAIM_MS).toISOString();
  let q = db.from('warning_clips').select('*').is('mailed_at', null).or(`claimed_at.is.null,claimed_at.lt.${claimable}`).order('created_at').limit(300);
  if (!only.force) q = q.lt('attempts', MOST_ATTEMPTS);
  if (only.session) q = q.eq('session_id', only.session);
  if (only.exam) q = q.eq('exam_id', only.exam);
  const { data: waiting, error } = await q as { data: ClipRow[] | null; error: any };
  if (error) throw new Error(error.message);
  if (!waiting?.length) return nothing;

  const ids = [...new Set(waiting.map((c) => c.session_id))];
  const { data: sessions, error: unread } = await db.from('exam_sessions')
    .select('id, is_completed, is_blocked, exam_status, start_time, submitted_at, registrations!inner(registration_number, student_id, exams!inner(id, exam_name, exam_date, duration_minutes))').in('id', ids);
  if (unread) throw new Error(unread.message);
  // Not while the browser may still be uploading, unless it says itself that it is finished.
  const settled = (s: any) => !!only.session || !s.submitted_at || Date.now() - Date.parse(s.submitted_at) > 2 * 60_000;
  const ready = ids.map((id) => sessions.find((s: any) => s.id === id)).filter((s: any) => s && isOver(s, Number(s.registrations.exams.duration_minutes || 0)) && settled(s));
  if (!ready.length) return nothing;
  const session = ready[0], rows = waiting.filter((c) => c.session_id === session.id);

  const { data: files, error: unlisted } = await db.storage.from(CLIPS).list(session.id, { limit: 200 });
  if (unlisted) throw new Error(unlisted.message);
  const sizes = new Map<string, number>(files.map((f: any) => [`${session.id}/${f.name}`, Number(f.metadata?.size) || 0]));
  const lost = rows.filter((c) => !sizes.get(c.path));
  // Announced, but the upload never arrived.
  if (lost.length) await db.from('warning_clips').delete().in('id', lost.map((c) => c.id));
  const there = rows.filter((c) => sizes.get(c.path)).map((c) => ({ ...c, size: sizes.get(c.path)! }));
  if (!there.length) return { sent: 0, more: ready.length > 1 };

  const { data: people } = await db.from('admin_members').select('email').eq('gets_clips', true).eq('is_pending', false);
  if (!people?.length) return { ...nothing, problem: 'No admin is set to get the videos. Choose one on the Settings page.' };

  // Two callers at the same time: each line can be taken once.
  const mail = firstMail(there), left = there.length > mail.length || ready.length > 1;
  const { data: mine, error: unclaimed } = await db.from('warning_clips').update({ claimed_at: new Date().toISOString(), attempts: Math.max(...mail.map((c) => c.attempts)) + 1 })
    .in('id', mail.map((c) => c.id)).is('mailed_at', null).or(`claimed_at.is.null,claimed_at.lt.${claimable}`).select('id');
  if (unclaimed) throw new Error(unclaimed.message);
  const got = mail.filter((c) => mine.some((m: any) => m.id === c.id));
  if (!got.length) return nothing;
  const release = () => db.from('warning_clips').update({ claimed_at: null }).in('id', got.map((c) => c.id));

  try {
    const registration = session.registrations;
    const { data: student } = await db.from('profiles').select('full_name').eq('id', registration.student_id).maybeSingle();
    const time = (at: string) => new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Kolkata' });
    const attachments: MailFile[] = [];
    for (const [i, c] of got.entries()) {
      const { data: file, error: unloaded } = await db.storage.from(CLIPS).download(c.path);
      if (unloaded) throw new Error(unloaded.message);
      const ext = c.path.split('.').pop()!, name = `${String(i + 1).padStart(2, '0')} ${time(c.created_at)} ${c.type} ${c.kind}`.replace(/[^\w -]+/g, '.');
      attachments.push({ filename: `${name}.${ext}`, contentType: ext === 'webm' ? 'video/webm' : 'video/mp4', bytes: new Uint8Array(await file.arrayBuffer()) });
    }
    const events = [...new Map(got.map((c) => [c.record_id, c])).values()].map((c) => [time(c.created_at), c.type] as [string, string]);
    const m = warningClips({ student: student?.full_name || 'Student', number: registration.registration_number, exam: registration.exams, sessionId: session.id, events, more: there.length > got.length });
    await sendWithFiles(people.map((p: any) => p.email), m.subject, m.html, attachments);
  } catch (e) {
    console.error('[clips] not sent:', (e as Error)?.message);
    await release();
    return { ...nothing, problem: 'The mail server did not take the mail. The videos are kept.' };
  }
  await db.from('warning_clips').update({ mailed_at: new Date().toISOString() }).in('id', got.map((c) => c.id));
  const { error: undeleted } = await db.storage.from(CLIPS).remove(got.map((c) => c.path));
  if (undeleted) console.error('[clips] mailed, but not deleted (the daily clean-up does it):', undeleted.message);
  return { sent: got.length, more: left };
}

/** The daily clean-up: files that were mailed, and files nobody could be sent for a week. */
export async function tidyClips(db: any): Promise<number> {
  const week = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const { data, error } = await db.from('warning_clips').select('id, path').or(`mailed_at.not.is.null,created_at.lt.${week}`).limit(1000);
  if (error || !data?.length) return 0;
  const { data: gone } = await db.storage.from(CLIPS).remove(data.map((c: any) => c.path));
  await db.from('warning_clips').delete().lt('created_at', week);
  return gone?.length ?? 0;
}
