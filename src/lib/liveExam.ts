import { supabase } from '@/integrations/supabase/client';

/** The teacher's side of a running exam. The database functions are in migration 20261228000002_live_exam.sql. */

export interface ExamEvent {
  id?: string;
  type?: string;
  details?: string;
  timestamp?: string;
  counted?: boolean;
  cancelled?: boolean;
  /** File name in the student's folder */
  picture?: string;
  /** What the second AI saw in the same picture */
  check?: 'agrees' | 'not_seen';
  /** How long it lasted */
  seconds?: number;
  /** Seconds of the exam that were used */
  at?: number;
  /** "Question 5, Physics" */
  place?: string;
}

export interface LiveStudent {
  id: string;
  name: string;
  number: string | null;
  is_completed: boolean;
  is_auto_submitted: boolean;
  exam_status: string | null;
  is_blocked: boolean;
  block_reason: string | null;
  blocked_at: string | null;
  violation_count: number;
  ends_at: string | null;
  seen_seconds: number | null;
  camera_ok: boolean | null;
  snapshot_at: string | null;
  screen_at: string | null;
  events: ExamEvent[];
  message: { body: string; created_at: string; delivered_at: string | null; read_at: string | null } | null;
}

const OLD_DATABASE = 'The database update for live exams is missing. Run 20261228000002_live_exam.sql in Supabase.';

async function call<T>(name: string, args: object): Promise<T> {
  // Newer than the generated types.
  const { data, error } = await supabase.rpc(name as never, args as never);
  if (error) throw new Error(error.code === 'PGRST202' ? OLD_DATABASE : error.message);
  return data as T;
}

/** Tells the students' pages to ask the server for news now. It has no content, so it is safe to fail: they ask every half minute anyway. */
async function knock(ids: string[]) {
  await Promise.allSettled(ids.map(async (id) => {
    const channel = supabase.channel(`exam_${id}`);
    try { await channel.httpSend('knock', {}); } finally { supabase.removeChannel(channel); }
  }));
}

export const loadLive = (examId: string) => call<LiveStudent[]>('live_exam', { p_exam: examId });

/** Gives how many students get it. */
export async function sendMessage(ids: string[], body: string) {
  const sent = await call<number>('live_message', { p_sessions: ids, p_body: body });
  await knock(ids);
  return sent;
}
export async function pauseExam(id: string) { const done = await call<boolean>('live_pause', { p_session: id }); await knock([id]); return done; }
export async function allowExam(id: string) { const done = await call<boolean>('live_allow', { p_session: id }); await knock([id]); return done; }
export async function cancelWarning(id: string, warning: string) { const done = await call<boolean>('live_cancel', { p_session: id, p_id: warning }); await knock([id]); return done; }
export async function watchStudent(id: string, on: boolean, tell = true) { await call('live_watch', { p_session: id, p_on: on }); if (tell) await knock([id]); }
export const tellStudent = (id: string) => knock([id]);

/** Addresses of private pictures that work for ten minutes. */
export async function signPictures(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data } = await supabase.storage.from('proctoring-snapshots').createSignedUrls(paths, 600);
  return Object.fromEntries((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path!, d.signedUrl]));
}

/** The students' pages report every 30 seconds. */
export const isOnline = (s: LiveStudent) => s.seen_seconds !== null && s.seen_seconds < 90;

/** Time left in milliseconds. During a pause it stands still. */
export const timeLeft = (s: LiveStudent, now: number) =>
  s.ends_at ? Math.max(0, Date.parse(s.ends_at) - (s.is_blocked && s.blocked_at ? Date.parse(s.blocked_at) : now)) : null;

export const eventLabel = (e: ExamEvent) => (e.cancelled ? 'Cancelled' : e.counted === false ? 'Not counted' : 'Counted');
