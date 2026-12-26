#!/usr/bin/env node
/**
 * Exam load test — simulates many students answering at the same time.
 *
 * NEVER run against production. Use a test project with test students (docs/LOCAL_TESTING.md).
 *
 * Usage:
 *   node scripts/load-test.mjs --url https://<TEST_REF>.supabase.co --anon <ANON_KEY> \
 *        --exam <EXAM_ID> --students students.csv [--minutes 5] [--interval 15] [--submit]
 *
 * students.csv: one "email,password" per line (password = DOB DDMMYY or admin-set password).
 * Each simulated student logs in (exam-login), then saves a random answer every --interval
 * seconds (save-answer) for --minutes, then optionally submits (submit-exam).
 * Reports success rate and latency percentiles per function. No dependencies (Node 18+).
 */
import fs from 'node:fs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => {
    if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]);
    return acc;
  }, []),
);

const PROD_REF = 'hwhhgprivdgdbnlqruln';
const url = String(args.url || '').replace(/\/+$/, '');
if (!url || !args.anon || !args.exam || !args.students) {
  console.error('Missing --url, --anon, --exam or --students. See the header of this file.');
  process.exit(1);
}
if (url.includes(PROD_REF) && !args['i-know-this-is-production']) {
  console.error('Refusing to load-test the production project. Use a test project.');
  process.exit(1);
}

const minutes = Number(args.minutes || 5);
const interval = Number(args.interval || 15);
const students = fs.readFileSync(args.students, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  .map((l) => { const [email, password] = l.split(','); return { email: email.trim(), password: (password || '').trim() }; });

const stats = {};
function record(name, ms, ok) {
  stats[name] ??= { ok: 0, fail: 0, times: [] };
  stats[name][ok ? 'ok' : 'fail']++;
  stats[name].times.push(ms);
}

async function call(fn, body) {
  const t0 = performance.now();
  try {
    const res = await fetch(`${url}/functions/v1/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: args.anon, Authorization: `Bearer ${args.anon}` },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    const ok = res.ok && data?.success !== false;
    record(fn, performance.now() - t0, ok);
    return { ok, data, status: res.status };
  } catch (e) {
    record(fn, performance.now() - t0, false);
    return { ok: false, data: { error: String(e) } };
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function student(s, idx) {
  await sleep(Math.random() * 5000); // stagger logins like real students
  const login = await call('exam-login', { exam_id: args.exam, email: s.email, password: s.password });
  if (!login.ok) {
    console.warn(`[${idx}] login failed: ${login.data?.error || login.status}`);
    return;
  }
  const sessionId = login.data.session_id || login.data.session?.session_id;
  const questions = login.data.questions || login.data.session?.questions || [];
  if (!sessionId || !questions.length) {
    console.warn(`[${idx}] login response missing session/questions`);
    return;
  }
  const end = Date.now() + minutes * 60_000;
  while (Date.now() < end) {
    const q = questions[Math.floor(Math.random() * questions.length)];
    const numeric = q.question_type === 'NUMERICAL';
    await call('save-answer', {
      session_id: sessionId,
      question_id: q.id,
      selected_option: numeric ? null : 'ABCD'[Math.floor(Math.random() * 4)],
      text_answer: numeric ? String(Math.floor(Math.random() * 100)) : null,
      is_marked_for_review: false,
    });
    await sleep(interval * 1000 * (0.5 + Math.random()));
  }
  if (args.submit) await call('submit-exam', { session_id: sessionId, is_auto_submit: false });
}

const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]);
};

console.log(`Load test: ${students.length} students, ${minutes} min, answer every ~${interval}s → ${url}`);
const started = Date.now();
await Promise.all(students.map((s, i) => student(s, i)));
console.log(`\nFinished in ${Math.round((Date.now() - started) / 1000)}s\n`);
console.log('function        ok     fail   p50ms  p95ms  p99ms');
for (const [fn, s] of Object.entries(stats)) {
  console.log(`${fn.padEnd(15)} ${String(s.ok).padEnd(6)} ${String(s.fail).padEnd(6)} ${String(pct(s.times, 50)).padEnd(6)} ${String(pct(s.times, 95)).padEnd(6)} ${pct(s.times, 99)}`);
}
const failRate = Object.values(stats).reduce((a, s) => a + s.fail, 0) / Math.max(1, Object.values(stats).reduce((a, s) => a + s.ok + s.fail, 0));
console.log(`\nOverall failure rate: ${(failRate * 100).toFixed(2)}%  (aim for < 1% and save-answer p95 < 1500 ms)`);
