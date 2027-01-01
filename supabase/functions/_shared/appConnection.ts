// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped Supabase client */
/**
 * Everything the portal does for exams that come from the RKB app:
 *   upsertExam / cancelExam / createLaunch : called by the app (app-bridge)
 *   redeemLaunch                           : a student arriving from Start Exam (exam-login)
 *   pushResults                            : sends published results to the app
 *   pushDetails / tellAppDeleted           : tells the app about an exam edited or deleted in the portal
 *
 * App students are matched by profiles.app_student_id (students.id in the app), never by email, name or phone,
 * so brothers and sisters on one login stay separate. Their profiles have no email.
 */
import { callBridge } from './bridge.ts';
import { rankExam } from './ranking.ts';

/** What RKB app students pay for this exam, in rupees. 0 = nothing. */
export function appFee(exam: any): number {
  if (exam.registration_type !== 'paid') return 0;
  return Math.max(0, Math.min(Number(exam.app_student_fee) || 0, Number(exam.registration_amount) || 0));
}
const isPaid = (r: any) => r.payment_status === 'completed' || r.payment_status === 'success';

export interface AppStudent { id: string; full_name: string; batch?: string | null }
export interface AppTest {
  id: string;
  name: string;
  date: string;              // YYYY-MM-DD
  time: string;              // HH:MM[:SS], India time
  duration_minutes: number;
  total_marks: number;
  description?: string | null;
}
type Reply = { ok: boolean; error?: string; [k: string]: any };

/** What the app shows about an exam. The app copies these after every change on either side. */
export const examDetails = (exam: any, total = exam.total_marks) => ({
  name: String(exam.exam_name).trim(),
  date: String(exam.exam_date).slice(0, 10),
  time: String(exam.exam_time).slice(0, 5),
  duration_minutes: Number(exam.duration_minutes),
  total_marks: Math.round(Number(total)),
  description: exam.description || null,
  fee: appFee(exam),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LAUNCH_SECONDS = 600; // long enough to install the desktop app the first time

function must<T>(res: { data: T; error: any }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

/** Runs a query for ids in groups, so long lists stay within URL and row limits. */
async function byIds(ids: string[], run: (part: string[]) => any, what: string): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 100) out.push(...((must(await run(ids.slice(i, i + 100)), what) as any[]) || []));
  return out;
}

export async function examRegistrations(db: any, examId: string): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = must(
      await db.from('registrations').select('*').eq('exam_id', examId).order('id').range(from, from + 999),
      'read registrations',
    ) as any[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

export const sessionsOf = (db: any, registrationIds: string[]) =>
  byIds(registrationIds, (part) => db.from('exam_sessions').select('id, registration_id, is_completed, is_blocked, exam_status, start_time').in('registration_id', part), 'read sessions');

export function examWindow(exam: { exam_date: string; exam_time: string; duration_minutes: number }) {
  const [y, m, d] = String(exam.exam_date).slice(0, 10).split('-').map(Number);
  const [hh, mm] = String(exam.exam_time).split(':').map(Number);
  const start = Date.UTC(y, m - 1, d, hh - 5, mm - 30); // India time is UTC+5:30
  return { start, end: start + exam.duration_minutes * 60_000 };
}

function checkTest(t: any): string | null {
  if (!t || !UUID.test(String(t.id))) return 'Invalid test';
  if (!String(t.name || '').trim()) return 'The test needs a name';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(t.date))) return 'The test needs a date';
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(String(t.time))) return 'An online exam needs a start time';
  if (!(Number(t.duration_minutes) > 0)) return 'The test needs a duration';
  return null;
}

/**
 * Makes sure each app student has a profile and a registration that follows the exam's fee for app students.
 * Someone who already registered on the website keeps that registration. Returns registrations by app student id.
 */
export async function ensureStudents(db: any, exam: any, students: AppStudent[]): Promise<Map<string, any>> {
  const wanted = [...new Map(students.filter((s) => UUID.test(String(s?.id))).map((s) => [s.id, s])).values()];
  const readProfiles = () =>
    byIds(wanted.map((s) => s.id), (part) => db.from('profiles').select('id, app_student_id, full_name').in('app_student_id', part), 'read students');

  let profiles = await readProfiles();
  const known = new Map(profiles.map((p) => [p.app_student_id, p]));
  const missing = wanted.filter((s) => !known.has(s.id));
  if (missing.length) {
    must(
      await db.from('profiles').upsert(
        missing.map((s) => ({ id: crypto.randomUUID(), app_student_id: s.id, full_name: s.full_name || 'Student', email: null, class: s.batch || null })),
        { onConflict: 'app_student_id', ignoreDuplicates: true },
      ),
      'add students',
    );
    profiles = await readProfiles(); // read back: another call may have added the same student first
  }
  for (const s of wanted) {
    const p = known.get(s.id);
    if (p && s.full_name && p.full_name !== s.full_name) must(await db.from('profiles').update({ full_name: s.full_name }).eq('id', p.id), 'rename student');
  }

  // Registered on the website, and recognised there as this app student.
  const own = await byIds(wanted.map((s) => s.id), async (part) => {
    const found = await db.from('registrations').select('*').eq('exam_id', exam.id).in('app_student_id', part);
    return found.error ? { data: [], error: null } : found; // the column comes with the fees migration
  }, 'read website registrations');
  const onWebsite = new Set(own.map((r) => r.app_student_id));
  const profileIds = profiles.filter((p) => !onWebsite.has(p.app_student_id)).map((p) => p.id);
  const readRegistrations = () =>
    byIds(profileIds, (part) => db.from('registrations').select('*').eq('exam_id', exam.id).in('student_id', part), 'read registrations');
  const fee = appFee(exam);
  let registrations = await readRegistrations();
  const registered = new Set(registrations.map((r) => r.student_id));
  const toRegister = profileIds.filter((id) => !registered.has(id));
  if (toRegister.length) {
    const rows: any[] = [];
    for (let i = 0; i < toRegister.length; i += 10) {
      rows.push(...await Promise.all(toRegister.slice(i, i + 10).map(async (student_id) => ({
        exam_id: exam.id,
        student_id,
        registration_number: must(await db.rpc('next_registration_number', { p_exam_id: exam.id }), 'registration number'),
        approval_status: fee ? 'pending' : 'approved',
        payment_status: fee ? 'pending' : 'not_required',
        payment_amount: fee || null,
        exam_login_enabled: !fee,
      }))));
    }
    // One insert for all rows: the older numbering trigger only counts correctly that way.
    must(await db.from('registrations').upsert(rows, { onConflict: 'exam_id,student_id', ignoreDuplicates: true }), 'register students');
    registrations = await readRegistrations();
  }
  const appIdByProfile = new Map(profiles.map((p) => [p.id, p.app_student_id]));
  const byStudent = new Map<string, any>([
    ...registrations.map((r) => [appIdByProfile.get(r.student_id), r] as [string, any]),
    ...own.map((r) => [r.app_student_id, r] as [string, any]),
  ]);
  await settleFees(db, fee, [...byStudent.values()]);
  return byStudent;
}

/** Makes registrations follow the current fee for app students. Paid ones, and students who already started, are never charged again. */
async function settleFees(db: any, fee: number, registrations: any[]) {
  const started = new Set((await sessionsOf(db, registrations.map((r) => r.id))).map((s) => s.registration_id));
  const change = async (rows: any[], values: any) => {
    await byIds(rows.map((r) => r.id), (part) => db.from('registrations').update(values).in('id', part), 'update fees');
    rows.forEach((r) => Object.assign(r, values));
  };
  const open = registrations.filter((r) => !started.has(r.id) && r.approval_status !== 'rejected');
  const cleared = open.filter((r) => isPaid(r) || !fee);
  await change(cleared.filter((r) => !isPaid(r) && r.payment_status !== 'not_required'), { payment_status: 'not_required', payment_amount: null });
  await change(cleared.filter((r) => r.approval_status !== 'approved' || !r.exam_login_enabled), { approval_status: 'approved', exam_login_enabled: true });
  if (!fee) return;
  // Once a payment was begun its amount stays, so a payment on its way still matches.
  await change(
    open.filter((r) => !isPaid(r) && (r.payment_status === 'not_required' || (Number(r.payment_amount) !== fee && !r.cashfree_order_id))),
    { payment_status: 'pending', payment_amount: fee, approval_status: 'pending', exam_login_enabled: false },
  );
}

/**
 * Creates the draft exam for an app test, or updates it. The app owns name, schedule and students; the portal owns the rest.
 * With existingExamId the test takes over an exam made in the portal: it stays as it is, and stays open to the website.
 */
export async function upsertExam(db: any, test: AppTest, students: AppStudent[], existingExamId?: string): Promise<Reply> {
  const bad = checkTest(test);
  if (bad) return { ok: false, error: bad };

  const findExam = async () => must(await db.from('exams').select('*').eq('app_test_id', test.id).maybeSingle(), 'find exam') as any;
  const { end } = examWindow({ exam_date: test.date, exam_time: test.time, duration_minutes: test.duration_minutes });
  const schedule = {
    exam_date: test.date,
    exam_time: test.time,
    duration_minutes: Math.round(test.duration_minutes),
    registration_end: new Date(end).toISOString(),
  };
  const total = Math.round(Number(test.total_marks)) || 100;

  let exam = await findExam();
  let created = false;
  let linkedNow = false;
  let scheduleLocked = false;
  if (!exam && existingExamId) {
    if (!UUID.test(existingExamId)) return { ok: false, error: 'Invalid exam' };
    const taken = must(
      await db.from('exams').update({ app_test_id: test.id, public_registration: true })
        .eq('id', existingExamId).is('app_test_id', null).eq('results_published', false).select('id'),
      'link exam',
    ) as any[];
    if (!taken.length) return { ok: false, error: 'That exam cannot be used any more: it was deleted, published, or already belongs to another test.' };
    linkedNow = true;
    exam = await findExam();
  }
  if (!exam) {
    const { error } = await db.from('exams').insert({
      ...schedule,
      app_test_id: test.id,
      exam_name: test.name.trim(),
      exam_code: `RKB-${test.id.replace(/-/g, '').slice(0, 10).toUpperCase()}`,
      description: test.description || null,
      total_marks: total,
      passing_marks: Math.round(total * 0.35),
      status: 'draft',
      is_active: true,
      registration_start: new Date().toISOString(),
      registration_type: 'free',
      registration_amount: 0,
      photo_required: false,
      signature_required: false,
      approval_required: false,
      notify_on_approval: false,
      reminders_enabled: false,
    });
    if (error && error.code !== '23505') throw new Error(`create exam: ${error.message}`);
    created = !error;
    exam = await findExam(); // also covers two clicks at once
    if (!exam) return { ok: false, error: 'The exam could not be created in the portal.' };
  }

  const registrations = await examRegistrations(db, exam.id);
  const sessions = await sessionsOf(db, registrations.map((r) => r.id));
  if (!created && !linkedNow) {
    const sameSchedule = String(exam.exam_date).slice(0, 10) === test.date &&
      String(exam.exam_time).slice(0, 5) === test.time.slice(0, 5) && exam.duration_minutes === schedule.duration_minutes;
    // Once a student has started, moving the exam would change their running time.
    scheduleLocked = sessions.length > 0 && !sameSchedule;
    must(
      await db.from('exams').update({
        exam_name: test.name.trim(),
        is_active: true,
        ...(test.description === undefined ? {} : { description: test.description || null }),
        ...(sessions.length ? {} : exam.public_registration ? { ...schedule, registration_end: exam.registration_end } : schedule),
        ...(exam.status === 'draft' && !exam.exam_format ? { total_marks: total, passing_marks: Math.min(exam.passing_marks ?? 0, total) } : {}),
      }).eq('id', exam.id),
      'update exam',
    );
    exam = await findExam();
  }
  const details = examDetails(exam);

  // After the exam has been held the list is final: someone who joins the batch later must not show up as absent.
  if (sessions.length && Date.now() > examWindow(exam).end) {
    return { ok: true, exam_id: exam.id, exam_code: exam.exam_code, status: exam.status, created, students: registrations.length, removed: 0, schedule_locked: scheduleLocked, exam: details };
  }
  const byStudent = await ensureStudents(db, exam, students);

  // Students taken off the test: remove them unless they already started.
  // Everyone else on the exam registered on the website: they are never removed from here.
  const keep = new Set([...byStudent.values()].map((r) => r.id));
  const started = new Set(sessions.map((s) => s.registration_id));
  const gone = await appOnly(db, registrations.filter((r) => !keep.has(r.id) && !started.has(r.id) && !isPaid(r)));
  await byIds(gone, (part) => db.from('registrations').delete().in('id', part), 'remove students');
  const removed = gone.length;
  return { ok: true, exam_id: exam.id, exam_code: exam.exam_code, status: exam.status, created, students: byStudent.size, removed, schedule_locked: scheduleLocked, exam: details };
}

/** Ids of the registrations that were added by the app (their profiles belong to app students). */
async function appOnly(db: any, registrations: any[]): Promise<string[]> {
  const profiles = await byIds(registrations.map((r) => r.student_id), (part) => db.from('profiles').select('id, app_student_id').in('id', part), 'read students');
  const fromApp = new Set(profiles.filter((p) => p.app_student_id).map((p) => p.id));
  return registrations.filter((r) => fromApp.has(r.student_id)).map((r) => r.id);
}

/** Why an exam cannot be given to a new app test. Null: it can. */
export function whyNotFree(exam: any, now = Date.now()): 'connected' | 'published' | 'over' | 'closed' | null {
  if (exam.app_test_id) return 'connected';
  if (exam.results_published) return 'published';
  if (!exam.exam_time || examWindow(exam).end <= now) return 'over';
  return exam.is_active ? null : 'closed';
}

/** Portal exams an app test can use, and the other ones of the last month with the reason, so nobody wonders where they are. */
export async function listFreeExams(db: any, now = Date.now()): Promise<Reply> {
  const from = new Date(now - 30 * 86_400_000).toISOString().slice(0, 10);
  const exams = (must(await db.from('exams').select('*').gte('exam_date', from).order('exam_date').limit(300), 'read exams') as any[])
    .map((e) => ({ e, why: whyNotFree(e, now) }));
  return {
    ok: true,
    exams: exams.filter((x) => !x.why).map(({ e }) => ({ id: e.id, code: e.exam_code, ...examDetails(e) })),
    others: exams.filter((x) => x.why).map(({ e, why }) => ({ id: e.id, name: String(e.exam_name).trim(), date: String(e.exam_date).slice(0, 10), time: String(e.exam_time || '').slice(0, 5), why })),
  };
}

/** Batches and names of the app's active students, for choosing who gets an exam. */
export const appAudience = (env: { url?: string; secret?: string }): Promise<Reply> =>
  callBridge({ url: env.url, secret: env.secret, audience: 'app', payload: { action: 'audience' } });

/** "Send to RKB app": the app makes the test and then links it here with upsertExam. */
export async function sendToApp(
  db: any, examId: string, audience: { batch?: string | null; student_ids?: string[] | null }, tell: boolean, env: { url?: string; secret?: string }, now = Date.now(),
): Promise<Reply> {
  const exam = must(await db.from('exams').select('*').eq('id', examId).maybeSingle(), 'find exam') as any;
  if (!exam) return { ok: false, error: 'This exam was not found.' };
  const why = whyNotFree(exam, now);
  if (why) {
    return { ok: false, error: {
      connected: 'This exam is already in the RKB app. Change its students in the app, on the test.',
      published: 'The results of this exam are published, so it cannot be given to new students.',
      over: 'The time of this exam is over. Change its date first.',
      closed: 'This exam is closed. Make it active first.',
    }[why] };
  }
  // The app calls back here while it works on this, so it gets more time than a single call.
  return await callBridge({
    url: env.url, secret: env.secret, audience: 'app', timeoutMs: 60_000,
    payload: { action: 'create_test', exam_id: exam.id, exam: examDetails(exam), audience, tell },
  });
}

/** Closes the exam. Nothing is deleted: questions and any answers stay in the portal. */
export async function cancelExam(db: any, testId: string): Promise<Reply> {
  const exam = must(await db.from('exams').select('*').eq('app_test_id', testId).maybeSingle(), 'find exam') as any;
  if (!exam) return { ok: true, found: false };
  if (exam.public_registration) {
    // The website's exam goes on without the app: only students the app added, who neither started nor paid, leave it.
    const registrations = await examRegistrations(db, exam.id);
    const started = new Set((await sessionsOf(db, registrations.map((r) => r.id))).map((s) => s.registration_id));
    const gone = await appOnly(db, registrations.filter((r) => !started.has(r.id) && !isPaid(r)));
    await byIds(gone, (part) => db.from('registrations').delete().in('id', part), 'remove students');
    must(await db.from('exams').update({ app_test_id: null }).eq('id', exam.id), 'unlink exam');
    return { ok: true, found: true };
  }
  if (exam.results_published) return { ok: false, error: 'Results of this exam are published. Unpublish them in the exam portal first.' };
  must(await db.from('exams').update({ is_active: false }).eq('id', exam.id), 'close exam');
  return { ok: true, found: true };
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Handed in, and not opened again by the teacher. */
const isFinished = (s: any) => s.exam_status === 'finally_submitted' || (s.is_completed && s.exam_status !== 'resumed');

/** Which of these tests the student has begun or handed in. Only looks, never adds anybody to an exam. */
export async function studentStates(db: any, studentId: string, testIds: string[]): Promise<Reply> {
  const states: Record<string, 'started' | 'submitted'> = {};
  const exams = must(await db.from('exams').select('id, app_test_id').in('app_test_id', testIds.slice(0, 50)), 'find exams') as any[];
  if (!exams.length) return { ok: true, states };
  const examIds = exams.map((e) => e.id);
  const profiles = must(await db.from('profiles').select('id').eq('app_student_id', studentId), 'find student') as any[];
  const [mine, linked] = await Promise.all([
    db.from('registrations').select('id, exam_id').in('exam_id', examIds).eq('app_student_id', studentId),
    profiles.length ? db.from('registrations').select('id, exam_id').in('exam_id', examIds).in('student_id', profiles.map((p) => p.id)) : { data: [], error: null },
  ]);
  const registrations = [...must(mine, 'find registrations') as any[], ...must(linked, 'find registrations') as any[]];
  if (!registrations.length) return { ok: true, states };
  const testOf = new Map(exams.map((e) => [e.id, e.app_test_id as string]));
  const testOfRegistration = new Map(registrations.map((r) => [r.id, testOf.get(r.exam_id)!]));
  for (const s of await sessionsOf(db, [...testOfRegistration.keys()])) {
    const test = testOfRegistration.get(s.registration_id)!;
    if (isFinished(s)) states[test] = 'submitted';
    else states[test] ??= 'started';
  }
  return { ok: true, states };
}

/** A one-time link for a student the app has already checked. */
export async function createLaunch(db: any, testId: string, student: AppStudent, now = Date.now()): Promise<Reply> {
  const exam = must(await db.from('exams').select('*').eq('app_test_id', testId).maybeSingle(), 'find exam') as any;
  if (!exam || !exam.is_active) return { ok: false, error: 'This exam is not in the exam portal. Please tell your teacher.' };
  if (exam.results_published || exam.status === 'results_published') return { ok: false, error: 'This exam is over. See your marks in Results.' };
  const { start, end } = examWindow(exam);
  const fee = appFee(exam);
  if (now < start && !fee) return { ok: false, error: 'This exam has not started yet. Please come back at the start time.' };
  if (now > end) return { ok: false, error: 'The time for this exam is over.' };
  if (exam.status === 'draft') return { ok: false, error: 'Your teacher has not opened this exam yet. Please try again in a few minutes.' };

  const registration = (await ensureStudents(db, exam, [student])).get(student.id);
  if (!registration) return { ok: false, error: 'You could not be added to this exam. Please tell your teacher.' };
  const registrationId = registration.id;
  if (registration.approval_status === 'rejected') return { ok: false, error: 'Your registration for this exam was not accepted. Please tell your teacher.' };
  if (!isPaid(registration) && registration.payment_status !== 'not_required') {
    return { ok: false, error: `Pay the exam fee of ₹${registration.payment_amount} first.`, pay: { registration_id: registrationId, amount: Number(registration.payment_amount) } };
  }
  if (now < start) return { ok: false, paid: true, error: 'This exam has not started yet. Please come back at the start time.' };
  const [session] = await sessionsOf(db, [registrationId]);
  if (session && isFinished(session)) {
    return { ok: false, error: 'You have already submitted this exam.' };
  }

  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  must(
    await db.from('exam_launch_tokens').insert({
      token_hash: await sha256(token), exam_id: exam.id, registration_id: registrationId,
      expires_at: new Date(now + LAUNCH_SECONDS * 1000).toISOString(),
    }),
    'create link',
  );
  await db.from('exam_launch_tokens').delete().lt('expires_at', new Date(now - 86_400_000).toISOString());
  return { ok: true, exam_id: exam.id, token };
}

/** Uses up a Start Exam link. Null when it is wrong, for another exam, already used, or too old. */
export async function redeemLaunch(db: any, examId: string, token: string, now = Date.now()) {
  if (!/^[0-9a-f]{64}$/.test(String(token))) return null;
  const at = new Date(now).toISOString();
  const used = must(
    await db.from('exam_launch_tokens').update({ used_at: at })
      .eq('token_hash', await sha256(token)).eq('exam_id', examId).is('used_at', null).gt('expires_at', at)
      .select('registration_id'),
    'use link',
  ) as any[];
  if (!used?.length) return null;
  const registration = must(
    await db.from('registrations').select('id, student_id, registration_number, approval_status, exam_login_enabled').eq('id', used[0].registration_id).maybeSingle(),
    'read registration',
  ) as any;
  if (!registration) return null;
  const profile = must(
    await db.from('profiles').select('id, full_name, email, date_of_birth').eq('id', registration.student_id).maybeSingle(), 'read student',
  ) as any;
  return profile ? { registration, profile } : null;
}

export interface ResultRow { student_id: string; status: 'scored' | 'absent'; marks: number; rank: number | null }

/** One row per app student. Someone who started but never submitted is not absent: they are only counted. */
export function buildResultRows(registrations: any[], profiles: any[], sessions: any[], results: any[]) {
  const appId = new Map(profiles.filter((p) => p.app_student_id).map((p) => [p.id, p.app_student_id as string]));
  const started = new Set(sessions.map((s) => s.registration_id));
  const byStudent = new Map(results.map((r) => [r.student_id, r]));
  const rows: ResultRow[] = [];
  let unfinished = 0;
  const done = new Set<string>();
  for (const reg of registrations) {
    const student_id = reg.app_student_id || appId.get(reg.student_id);
    if (!student_id || done.has(student_id)) continue;
    const result = byStudent.get(reg.student_id);
    if (result) { rows.push({ student_id, status: 'scored', marks: Number(result.obtained_marks), rank: result.rank ?? null }); done.add(student_id); }
    else if (started.has(reg.id)) unfinished++;
    else rows.push({ student_id, status: 'absent', marks: 0, rank: null });
  }
  return { rows, unfinished };
}

/** Sends the exam's current state to the app: all results when published, or "take them back" when not. Never throws. */
export async function pushResults(
  db: any, examId: string, env: { url?: string; secret?: string },
): Promise<{ linked: boolean; ok?: boolean; message?: string; sent?: number; absent?: number; unfinished?: number }> {
  let linked = false;
  let ok = false;
  let message = '';
  let sent = 0, absent = 0, unfinished = 0;
  try {
    // Taken before reading, so the app can ignore an older message that arrives late.
    const version = Date.now();
    const exam = must(await db.from('exams').select('*').eq('id', examId).maybeSingle(), 'find exam') as any;
    if (!exam?.app_test_id) return { linked: false };
    linked = true;

    let rows: ResultRow[] = [];
    let total = Number(exam.total_marks);
    if (exam.results_published) {
      const registrations = await examRegistrations(db, examId);
      const profiles = await byIds(registrations.map((r) => r.student_id), (part) => db.from('profiles').select('id, app_student_id').in('id', part), 'read students');
      const sessions = await sessionsOf(db, registrations.map((r) => r.id));
      const results = await byIds(
        registrations.map((r) => r.student_id),
        (part) => db.from('results').select('student_id, obtained_marks, total_marks, rank').eq('exam_id', examId).in('student_id', part), 'read results',
      );
      ({ rows, unfinished } = buildResultRows(registrations, profiles, sessions, results));
      total = Number(results[0]?.total_marks) || total;
    }
    absent = rows.filter((r) => r.status === 'absent').length;
    sent = rows.length - absent;

    const reply = await callBridge({
      url: env.url, secret: env.secret, audience: 'app',
      payload: { action: 'results', test_id: exam.app_test_id, version, published: !!exam.results_published, total_marks: total, rows, exam: examDetails(exam, total) },
    });
    ok = reply.ok;
    message = reply.ok
      ? (reply.skipped > 0 ? `${reply.skipped} student(s) are no longer in the app and were skipped.` : '')
      : reply.error || 'The RKB app refused the results.';
  } catch (e) {
    console.error('[pushResults]', e instanceof Error ? e.message : e);
    message = 'The results could not be prepared for the RKB app.';
  }
  if (linked) {
    const { error } = await db.from('app_exam_sync').upsert(
      { exam_id: examId, ok, message: message || null, sent, absent, unfinished, attempted_at: new Date().toISOString() },
      { onConflict: 'exam_id' },
    );
    if (error) console.error('[pushResults] status not saved:', error.message);
  }
  return { linked, ok, message, sent, absent, unfinished };
}

/** After an exam is edited in the portal: the app gets its name, date, time, duration and marks. Never throws. */
export async function pushDetails(db: any, examId: string, env: { url?: string; secret?: string }): Promise<{ linked: boolean; ok?: boolean; message?: string }> {
  try {
    const exam = must(await db.from('exams').select('*').eq('id', examId).maybeSingle(), 'find exam') as any;
    if (!exam?.app_test_id) return { linked: false };
    // Published results, or a message the app missed earlier (perhaps a withdrawal): send everything.
    const { data: last } = await db.from('app_exam_sync').select('ok').eq('exam_id', examId).maybeSingle();
    if (exam.results_published || last?.ok === false) return await pushResults(db, examId, env);
    const reply = await callBridge({
      url: env.url, secret: env.secret, audience: 'app', payload: { action: 'details', test_id: exam.app_test_id, exam: examDetails(exam) },
    });
    const message = reply.ok ? '' : reply.error || 'The RKB app refused the change.';
    const { error } = await db.from('app_exam_sync').upsert(
      { exam_id: examId, ok: reply.ok, message: message || null, attempted_at: new Date().toISOString() }, { onConflict: 'exam_id' });
    if (error) console.error('[pushDetails] status not saved:', error.message);
    return { linked: true, ok: reply.ok, message };
  } catch (e) {
    console.error('[pushDetails]', e instanceof Error ? e.message : e);
    return { linked: true, ok: false, message: 'The change could not be sent to the RKB app.' };
  }
}

/** After an exam from the app is deleted in the portal. */
export async function tellAppDeleted(db: any, testId: string, env: { url?: string; secret?: string }): Promise<Reply> {
  const left = must(await db.from('exams').select('id').eq('app_test_id', testId).maybeSingle(), 'find exam');
  if (left) return { ok: false, error: 'This exam still exists.' };
  return await callBridge({ url: env.url, secret: env.secret, audience: 'app', payload: { action: 'deleted', test_id: testId } });
}

/**
 * Call after marks change. If the exam is already published, everyone's rank may move, so rank again
 * and send the new marks to the app (for exams from the app). Never throws.
 */
export async function refreshPublished(db: any, examId: string): Promise<void> {
  try {
    const exam = must(await db.from('exams').select('results_published').eq('id', examId).maybeSingle(), 'find exam') as any;
    if (!exam?.results_published) return;
    await rankExam(db, examId);
    await pushResults(db, examId, appEnv());
  } catch (e) {
    console.error('[refreshPublished]', e instanceof Error ? e.message : e);
  }
}

export const appEnv = () => ({ url: Deno.env.get('RKB_APP_BRIDGE_URL'), secret: Deno.env.get('EXAM_BRIDGE_SECRET') });
