// deno-lint-ignore-file no-explicit-any
import { examRegistrations, sessionsOf } from './appConnection.ts';

/** The same extra time save-answer gives for a slow connection. */
const GRACE_MS = 2 * 60_000;

/**
 * Submits the exams of students whose time is over but whose browser never did it, for example
 * because they closed the laptop. Their saved answers are marked. Blocked, resumed and running exams stay as they are.
 */
export async function submitTimeOver(db: any, examId: string, url: string, serviceKey: string): Promise<number> {
  const { data: exam } = await db.from('exams').select('duration_minutes').eq('id', examId).maybeSingle();
  const minutes = Number(exam?.duration_minutes || 0);
  if (!minutes) return 0;
  const registrations = await examRegistrations(db, examId);
  const over = (await sessionsOf(db, registrations.map((r: any) => r.id))).filter((s: any) =>
    !s.is_completed && !s.is_blocked && (s.exam_status || 'in_progress') === 'in_progress' && s.start_time &&
    new Date(s.start_time).getTime() + minutes * 60_000 + GRACE_MS < Date.now());
  let done = 0;
  for (let i = 0; i < over.length; i += 10) {
    await Promise.all(over.slice(i, i + 10).map(async (s: any) => {
      const reply = await fetch(`${url}/functions/v1/submit-exam`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serviceKey}` },
        body: JSON.stringify({ session_id: s.id, is_auto_submit: true }),
      }).then((r) => r.json()).catch(() => null);
      if (reply?.success) done++;
      else console.error('[timeOver] not submitted:', s.id, reply?.error || 'no answer');
    }));
  }
  return done;
}
