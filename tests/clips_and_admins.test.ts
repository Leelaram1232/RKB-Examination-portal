import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { manageAdmins, passwordProblem, Refused } from '../supabase/functions/_shared/admins.ts';
import { firstMail, isOver, sendNextClips } from '../supabase/functions/_shared/clips.ts';

// deno-lint-ignore-file no-explicit-any
type Row = Record<string, any>;
/** A small database in memory with the few filters these functions use. */
function fakeDb(tables: Record<string, Row[]>, files: Map<string, Uint8Array> = new Map()) {
  const passwords: Record<string, string> = {}, log: string[] = [];
  const from = (name: string) => {
    const tests: ((r: Row) => boolean)[] = [];
    let job = 'select', patch: any = null;
    const run = () => {
      const all = (tables[name] ??= []), hit = all.filter((r) => tests.every((t) => t(r)));
      if (job === 'update') hit.forEach((r) => Object.assign(r, patch));
      if (job === 'delete') tables[name] = all.filter((r) => !hit.includes(r));
      if (job === 'insert') all.push(...[patch].flat());
      if (job === 'upsert') for (const p of [patch].flat()) { const old = all.find((r) => r.user_id === p.user_id); if (old) Object.assign(old, p); else all.push({ gets_clips: true, ...p }); }
      return structuredClone(hit);
    };
    const q: any = {
      select: () => q, order: () => q, limit: () => q,
      update: (p: any) => { job = 'update'; patch = p; return q; }, delete: () => { job = 'delete'; return q; },
      insert: (p: any) => { job = 'insert'; patch = p; return q; }, upsert: (p: any) => { job = 'upsert'; patch = p; return q; },
      eq: (k: string, v: any) => { tests.push((r) => r[k] === v); return q; }, is: (k: string, v: any) => { tests.push((r) => (r[k] ?? null) === v); return q; },
      in: (k: string, v: any[]) => { tests.push((r) => v.includes(r[k])); return q; }, lt: (k: string, v: any) => { tests.push((r) => r[k] < v); return q; },
      ilike: (k: string, v: string) => { tests.push((r) => r[k].toLowerCase() === v.replace(/\\/g, '')); return q; },
      or: (text: string) => { const limit = text.split('claimed_at.lt.')[1]; tests.push((r) => !r.claimed_at || r.claimed_at < limit); return q; },
      maybeSingle: () => Promise.resolve({ data: run()[0] ?? null, error: null }),
      then: (ok: any, no: any) => Promise.resolve({ data: run(), error: null }).then(ok, no),
    };
    return q;
  };
  const db = {
    from, passwords, log, tables, files,
    storage: { from: () => ({
      list: (folder: string) => Promise.resolve({ data: [...files].filter(([k]) => k.startsWith(folder)).map(([k, v]) => ({ name: k.split('/')[1], metadata: { size: v.length } })), error: null }),
      download: (path: string) => Promise.resolve({ data: new Blob([files.get(path)! as BlobPart]), error: null }),
      remove: (paths: string[]) => { paths.forEach((p) => { files.delete(p); log.push(`deleted ${p}`); }); return Promise.resolve({ data: paths, error: null }); },
    }) },
    auth: { admin: {
      createUser: ({ email, password }: Row) => {
        if (tables.users.some((u) => u.email === email)) return Promise.resolve({ data: { user: null }, error: { message: 'already registered' } });
        const id = `u-${email}`;
        tables.users.push({ id, email });
        tables.user_roles.push({ id, user_id: id, role: 'student' }); // the trigger in the database
        passwords[id] = password;
        return Promise.resolve({ data: { user: { id } }, error: null });
      },
      getUserById: (id: string) => Promise.resolve({ data: { user: tables.users.find((u) => u.id === id) } }),
      updateUserById: (id: string, { password }: Row) => { passwords[id] = password; return Promise.resolve({ error: null }); },
    } },
  };
  return db;
}
const FIRST = 'first#Pass1';
const people = () => fakeDb({
  users: [{ id: 'main', email: 'main@x.co' }, { id: 'stu', email: 'stu@x.co' }], profiles: [{ id: 'stu', email: 'Stu@x.co' }],
  user_roles: [{ id: 1, user_id: 'main', role: 'admin' }, { id: 2, user_id: 'stu', role: 'student' }],
  admin_members: [{ user_id: 'main', email: 'main@x.co', is_owner: true, is_pending: false, gets_clips: true, invited_at: new Date().toISOString() }],
});
const main = { id: 'main', email: 'main@x.co' };
const role = (db: any, id: string) => db.tables.user_roles.filter((r: Row) => r.user_id === id).map((r: Row) => r.role).join();

Deno.test('a new admin has no access before choosing an own password', async () => {
  const db = people();
  await manageAdmins(db, main, true, { action: 'add', email: ' New@X.co ' }, FIRST);
  const id = 'u-new@x.co', me = { id, email: 'new@x.co' };
  assertEquals([role(db, id), db.passwords[id]], ['student', FIRST]);
  assertEquals(await manageAdmins(db, me, false, { action: 'me' }, FIRST), { pending: true });
  await assertRejects(() => manageAdmins(db, me, false, { action: 'list' }, FIRST), Refused);
  await assertRejects(() => manageAdmins(db, me, false, { action: 'first_password', password: FIRST.toUpperCase() }, FIRST), Refused);
  assertEquals(role(db, id), 'student');
  await manageAdmins(db, me, false, { action: 'first_password', password: 'my own 123' }, FIRST);
  assertEquals([role(db, id), db.passwords[id]], ['admin', 'my own 123']);
  await assertRejects(() => manageAdmins(db, me, true, { action: 'first_password', password: 'other 1234' }, FIRST), Refused);
});

Deno.test('the first password stops working after a week', async () => {
  const db = people();
  await manageAdmins(db, main, true, { action: 'add', email: 'new@x.co' }, FIRST);
  db.tables.admin_members[1].invited_at = new Date(Date.now() - 8 * 86_400_000).toISOString();
  await assertRejects(() => manageAdmins(db, { id: 'u-new@x.co', email: 'new@x.co' }, false, { action: 'first_password', password: 'my own 123' }, FIRST), Refused);
  assertEquals(role(db, 'u-new@x.co'), 'student');
});

Deno.test('only a main admin adds and removes, and nobody removes a main admin', async () => {
  const db = people(), other = { id: 'u-b@x.co', email: 'b@x.co' };
  await manageAdmins(db, main, true, { action: 'add', email: 'b@x.co' }, FIRST);
  await manageAdmins(db, other, false, { action: 'first_password', password: 'my own 123' }, FIRST);
  for (const body of [{ action: 'add', email: 'c@x.co' }, { action: 'remove', user_id: 'main' }, { action: 'clips', user_id: 'main', on: false }]) await assertRejects(() => manageAdmins(db, other, true, body, FIRST), Refused);
  for (const body of [{ action: 'add', email: 'main@x.co', again: true }, { action: 'remove', user_id: 'main' }, { action: 'add', email: 'b@x.co' }, { action: 'add', email: 'nonsense' }]) await assertRejects(() => manageAdmins(db, main, true, body, FIRST), Refused);
  await assertRejects(() => manageAdmins(db, { id: 'stu', email: 'stu@x.co' }, false, { action: 'add', email: 'stu@x.co' }, FIRST), Refused);
  await manageAdmins(db, main, true, { action: 'remove', user_id: other.id }, FIRST);
  assertEquals([role(db, other.id), db.tables.admin_members.length], ['student', 1]);
  assert(db.passwords[other.id] !== 'my own 123' && db.passwords[other.id] !== FIRST);
});

Deno.test('a student can become an admin with the same account; without the secret nobody is added', async () => {
  const db = people();
  await assertRejects(() => manageAdmins(db, main, true, { action: 'add', email: 'stu@x.co' }, ''), Refused);
  await manageAdmins(db, main, true, { action: 'add', email: 'stu@x.co' }, FIRST);
  assertEquals([db.tables.users.length, role(db, 'stu'), db.passwords.stu], [2, 'student', FIRST]);
});

Deno.test('own passwords', () => {
  assertEquals(['short1', FIRST, 'a@x.co123', 'onlyletters', 'good pass 9'].map((p) => !!passwordProblem(p, FIRST, 'a@x.co123')), [true, true, true, true, false]);
});

Deno.test('mails stay small and a warning keeps both videos', () => {
  const f = (record_id: string, size: number) => ({ record_id, size });
  assertEquals(firstMail([f('a', 2), f('a', 3), f('b', 2), f('b', 4)], 10).length, 2);
  assertEquals(firstMail([f('a', 2), f('b', 3), f('c', 4)], 10).length, 3);
  assertEquals(firstMail([f('a', 50)], 10).length, 1); // a big one goes alone
});

Deno.test('when an exam is over', () => {
  const at = Date.parse('2027-01-01T10:00:00Z'), s = { start_time: '2027-01-01T09:00:00Z' };
  assertEquals([isOver({ is_completed: true }, 60), isOver(s, 60, at), isOver(s, 60, at + 31 * 60_000), isOver({ ...s, is_blocked: true }, 60, at + 31 * 60_000)], [true, false, true, false]);
});

/** A mail server on this computer. */
function mailServer(refuse: boolean) {
  const mails: string[] = [], server = Deno.listen({ port: 0, hostname: '127.0.0.1' });
  (async () => {
    for await (const c of server) (async () => {
      const say = (s: string) => c.write(new TextEncoder().encode(`${s}\r\n`)), b = new Uint8Array(65536);
      await say('220 hello');
      for (let data = false, mail = '';;) {
        const n = await c.read(b);
        if (n === null) break;
        const s = new TextDecoder().decode(b.subarray(0, n));
        if (data) { mail += s; if (mail.endsWith('\r\n.\r\n')) { data = false; mails.push(mail); mail = ''; await say(refuse ? '552 too large' : '250 ok'); } continue; }
        if (/^EHLO/.test(s)) await say('250-hello\r\n250 AUTH LOGIN');
        else if (/^AUTH|^dQ==/.test(s)) await say('334 more');
        else if (/^cA==/.test(s)) await say('235 ok');
        else if (/^DATA/.test(s)) { data = true; await say('354 go'); } else await say(/^QUIT/.test(s) ? '221 bye' : '250 ok');
      }
    })().catch(() => {});
  })().catch(() => {});
  Object.entries({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String((server.addr as Deno.NetAddr).port), SMTP_USER: 'u', SMTP_PASSWORD: 'p', SMTP_FROM_EMAIL: 'Portal <a@b.co>' }).forEach(([k, v]) => Deno.env.set(k, v));
  return { mails, stop: () => server.close() };
}
const clipsDb = (session: Row) => {
  const files = new Map([['s1/r1_camera.mp4', new Uint8Array(3000).fill(7)], ['s1/r1_screen.mp4', new Uint8Array(4000).fill(8)]]);
  const row = (id: string, record_id: string, kind: string) => ({ id, session_id: 's1', exam_id: 'e1', record_id, type: 'Phone Detected', kind, path: `s1/${record_id}_${kind}.mp4`, created_at: '2027-01-01T05:00:00Z', claimed_at: null, attempts: 0, mailed_at: null });
  return fakeDb({
    warning_clips: [row('1', 'r1', 'camera'), row('2', 'r1', 'screen'), row('3', 'r2', 'camera')],
    exam_sessions: [{ id: 's1', ...session, registrations: { registration_number: 'RKB1', student_id: 'stu', exams: { id: 'e1', exam_name: 'Mock', exam_date: '2027-01-01', duration_minutes: 60 } } }],
    admin_members: [{ user_id: 'main', email: 'main@x.co', gets_clips: true, is_pending: false }, { user_id: 'b', email: 'b@x.co', gets_clips: false, is_pending: false }, { user_id: 'c', email: 'c@x.co', gets_clips: true, is_pending: true }],
    profiles: [{ id: 'stu', full_name: 'Ravi' }],
  }, files);
};

Deno.test({ name: 'videos are mailed to the chosen admins and then deleted', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const server = mailServer(false), db = clipsDb({ is_completed: true, submitted_at: '2027-01-01T06:00:00Z' });
  assertEquals(await sendNextClips(db, { session: 's1' }), { sent: 2, more: false });
  assertEquals([server.mails.length, db.files.size, db.tables.warning_clips.length], [1, 0, 2]); // the upload that never came is forgotten
  assert(db.tables.warning_clips.every((c) => c.mailed_at));
  assert(/main@x\.co/.test(server.mails[0]) && !/[bc]@x\.co>/.test(server.mails[0].split('Subject')[0].split('To:')[1]));
  assertEquals(server.mails[0].match(/filename="/g)?.length, 2);
  // One picture of the warning inside the text, both videos below it
  const inline = mailServer(false), withPicture = clipsDb({ is_completed: true, proctoring_violations: [{ id: 'r1', type: 'Phone Detected', timestamp: '2027-01-01T05:00:00Z', counted: true, picture: 'v_1.jpg' }] });
  withPicture.files.set('s1/v_1.jpg', new Uint8Array(900).fill(9));
  assertEquals(await sendNextClips(withPicture, { session: 's1' }), { sent: 2, more: false });
  const raw = inline.mails[0], text = atob(raw.split('Content-Transfer-Encoding: base64')[1].split('--rkb_')[0].replace(/\s/g, ''));
  assertEquals([raw.match(/Content-Disposition: inline/g)?.length, raw.match(/Content-Disposition: attachment/g)?.length, raw.match(/multipart\/(mixed|related)/g)?.length], [1, 2, 2]);
  assert(/<picture1@rkb>/.test(raw) && text.includes('cid:picture1@rkb'));
  assertEquals(raw.match(/_text--/g)?.length, 1);
  inline.stop();
  assertEquals(await sendNextClips(db, { session: 's1' }), { sent: 0, more: false });
  server.stop();
} });

Deno.test({ name: 'nothing is deleted when the mail is refused, and nothing goes out during the exam', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const server = mailServer(true), db = clipsDb({ is_completed: true, submitted_at: '2027-01-01T06:00:00Z' });
  const reply = await sendNextClips(db, { session: 's1' });
  assertEquals([reply.sent, !!reply.problem, db.files.size, db.log.length], [0, true, 2, 0]);
  assertEquals(db.tables.warning_clips.map((c) => [c.claimed_at, c.attempts, c.mailed_at]), [[null, 1, null], [null, 1, null]]);
  const running = clipsDb({ is_completed: false, start_time: new Date().toISOString() });
  assertEquals([await sendNextClips(running, { session: 's1' }), running.tables.warning_clips.length], [{ sent: 0, more: false }, 3]);
  server.stop();
} });
