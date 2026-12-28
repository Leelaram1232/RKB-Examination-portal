import { createProctorRules } from '../src/lib/proctorRules.ts';

const assert = (c: unknown, m: string) => { if (!c) throw new Error(m); };

// Feed frames every 700ms; returns all actions
function run(frames: Array<Partial<{ faces: number; yaw: number; pitch: number; persons: number; phone: boolean }>>, level: 'strict' | 'moderate' | 'relaxed' = 'moderate') {
  const r = createProctorRules(level);
  const acts: { t: number; kind: string; category: string }[] = [];
  frames.forEach((f, i) => {
    const t = i * 700;
    r.update({ t, faces: 1, yaw: 0.5, pitch: 0.55, ...f }).forEach((a) => acts.push({ t, kind: a.kind, category: a.category }));
  });
  return { acts, r };
}
const rep = <T,>(n: number, v: T) => Array.from({ length: n }, () => v);
const ok = (n: number) => rep(n, {});

Deno.test('normal student: no actions, calibrates', () => {
  const { acts, r } = run(ok(200));
  assert(acts.length === 0, JSON.stringify(acts));
  assert(r.isCalibrated(), 'not calibrated');
});

Deno.test('brief glance away (2s) does nothing', () => {
  const { acts } = run([...ok(30), ...rep(3, { yaw: 0.8 }), ...ok(30)]);
  assert(acts.length === 0, JSON.stringify(acts));
});

Deno.test('no grace-period triggers in first 8s', () => {
  const { acts } = run(rep(11, { faces: 0 }));
  assert(acts.length === 0, JSON.stringify(acts));
});

Deno.test('face missing: reminder at ~5s, then a warning to accept, then counted', () => {
  const { acts } = run([...ok(20), ...rep(50, { faces: 0 }), ...ok(5)]);
  const kinds = acts.map((a) => a.kind);
  assert(kinds[0] === 'nudge' && acts[0].category === 'no_face', JSON.stringify(acts));
  assert(kinds.join() === 'nudge,accept,violation,clear', kinds.join());
  assert(run([...ok(20), ...rep(24, { faces: 0 }), ...ok(5)]).acts.map((a) => a.kind).join() === 'nudge,accept,clear', 'back after accepting: not counted');
  const nudgeT = acts[0].t - 20 * 700;
  assert(nudgeT >= 5000 && nudgeT < 5800, 'nudge timing ' + nudgeT);
});

Deno.test('nudge obeyed -> clear and no violation', () => {
  const { acts } = run([...ok(20), ...rep(9, { faces: 0 }), ...ok(10)]);
  assert(acts.map((a) => a.kind).join() === 'nudge,clear', JSON.stringify(acts));
});

Deno.test('looking away calibrated against student baseline (offset camera)', () => {
  // camera at the side: student's normal yaw is 0.7 -> must NOT trigger
  const { acts } = run(rep(100, { yaw: 0.7 }));
  assert(acts.length === 0, 'offset camera triggered: ' + JSON.stringify(acts));
  const r2 = run([...rep(30, { yaw: 0.7 }), ...rep(12, { yaw: 0.35 })]);
  assert(r2.acts[0]?.category === 'looking_away' && r2.acts[0].kind === 'nudge', JSON.stringify(r2.acts));
});

Deno.test('repeat offender: third time to accept, sixth time counted', () => {
  const ep = [...rep(9, { faces: 0 }), ...ok(5)];
  const { acts } = run([...ok(20), ...ep, ...ep, ...ep, ...ep, ...ep, ...ep]);
  const k = acts.filter((a) => a.kind !== 'clear').map((a) => a.kind).join();
  assert(k === 'nudge,nudge,accept,nudge,nudge,violation', k);
});

Deno.test('multiple people is critical: violation without nudge, then cooldown', () => {
  const { acts } = run([...ok(20), ...rep(40, { faces: 2 })]);
  assert(acts[0].kind === 'violation' && acts[0].category === 'multiple_people', JSON.stringify(acts));
  assert(acts.filter((a) => a.kind === 'violation').length === 1, 'one violation per episode');
});

Deno.test('phone needs consecutive hits', () => {
  const single = run([...ok(20), { phone: true }, { phone: false }, ...ok(10)]);
  assert(single.acts.length === 0, 'single hit triggered');
  const two = run([...ok(20), { phone: true }, { phone: true }, ...ok(2)]);
  assert(two.acts[0]?.category === 'phone' && two.acts[0].kind === 'violation', JSON.stringify(two.acts));
});

Deno.test('relaxed waits longer than strict', () => {
  const frames = [...ok(20), ...rep(8, { faces: 0 })]; // 5.6s missing
  assert(run(frames, 'strict').acts.length === 1, 'strict should nudge');
  assert(run(frames, 'relaxed').acts.length === 0, 'relaxed should not');
});
