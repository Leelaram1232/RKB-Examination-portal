import { createProctorRules } from '../src/lib/proctorRules.ts';

const assert = (c: unknown, m: string) => { if (!c) throw new Error(m); };

// Feed frames every 700ms; returns all actions
function run(frames: Array<Partial<{ faces: number; yaw: number; pitch: number; persons: number; phone: boolean; gaze: number; light: number }>>, level: 'strict' | 'moderate' | 'relaxed' = 'moderate') {
  const r = createProctorRules(level);
  const acts: { t: number; kind: string; category: string; message?: string }[] = [];
  frames.forEach((f, i) => {
    const t = i * 700;
    r.update({ t, faces: 1, yaw: 0.5, pitch: 0.55, ...f }).forEach((a) => acts.push({ t, kind: a.kind, category: a.category, message: a.message }));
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

Deno.test('phone: three of the last five looks', () => {
  const single = run([...ok(20), { phone: true }, { phone: false }, ...ok(10)]);
  assert(single.acts.length === 0, 'single hit triggered');
  const two = run([...ok(20), { phone: true }, { phone: false }, { phone: true }, { phone: true }, ...ok(2)]);
  assert(run([...ok(20), { phone: true }, { phone: true }, { phone: false }, ...ok(10)]).acts.length === 0, 'two looks are not enough');
  assert(two.acts[0]?.category === 'phone' && two.acts[0].kind === 'violation', JSON.stringify(two.acts));
});

Deno.test('relaxed waits longer than strict', () => {
  const frames = [...ok(20), ...rep(8, { faces: 0 })]; // 5.6s missing
  assert(run(frames, 'strict').acts.length === 1, 'strict should nudge');
  assert(run(frames, 'relaxed').acts.length === 0, 'relaxed should not');
});

Deno.test('eyes: back on the screen is fine, the same way as the head is not', () => {
  assert(run([...ok(30), ...rep(40, { yaw: 0.72, gaze: 0.38 })]).acts.length === 0, 'eyes on the screen');
  assert(run([...ok(30), ...rep(40, { yaw: 0.72, gaze: 0.55 })]).acts[0]?.category === 'looking_away', 'head and eyes');
  assert(run([...ok(30), ...rep(40, { yaw: 0.65, gaze: 0.7 })]).acts[0]?.category === 'looking_away', 'a bit of head, a lot of eyes');
  assert(run([...ok(30), ...rep(40, { yaw: 0.65 })]).acts.length === 0, 'a bit of head only');
});

Deno.test('sat badly at the start: facing the camera later is not looking away', () => {
  assert(run([...rep(20, { yaw: 0.75 }), ...ok(100)]).acts.length === 0, 'front');
});

Deno.test('slowly sitting differently is learned, but only a little', () => {
  const slow = Array.from({ length: 1500 }, (_, i) => ({ yaw: 0.7 + Math.min(0.1, i / 10000) }));
  assert(run([...rep(30, { yaw: 0.7 }), ...slow, ...rep(100, { yaw: 0.9 })]).acts.length === 0, 'learned');
  assert(run([...rep(30, { yaw: 0.7 }), ...slow, ...rep(100, { yaw: 1.05 })]).acts[0]?.category === 'looking_away', 'still caught');
});

Deno.test('dark room: told to turn on a light, much later a warning; covered camera as before', () => {
  const dark = run([...ok(20), ...rep(50, { faces: 0, light: 30 })]).acts;
  assert(dark.length === 1 && /light/.test(dark[0].message!), JSON.stringify(dark));
  assert(run([...ok(20), ...rep(90, { faces: 0, light: 30 })]).acts.some((a) => a.kind === 'accept'), 'not for ever');
  const covered = run([...ok(20), ...rep(50, { faces: 0, light: 3 })]).acts;
  assert(/covered/.test(covered[0].message!) && covered.some((a) => a.kind === 'violation'), JSON.stringify(covered));
});

Deno.test('one wrong look at a second person is nothing', () => {
  assert(run([...ok(20), { persons: 2 }, {}, {}, { persons: 1 }, ...ok(20)]).acts.length === 0, 'one look');
});

Deno.test('looking away: says where, seen from the chair', () => {
  const say = (f: object) => run([...ok(30), ...rep(9, f)]).acts[0]?.message;
  assert(/left/.test(say({ yaw: 0.8 })!) && /right/.test(say({ yaw: 0.2 })!) && /down/.test(say({ pitch: 0.75 })!) && /up/.test(say({ pitch: 0.35 })!), 'directions');
  assert(/Lift your head/.test(run([...ok(30), { pitch: 0.75 }, ...rep(9, { faces: 0 })]).acts[0].message!), 'head too low to see');
});

Deno.test('many short looks down: reminder, warning to accept, counted; a few are fine', () => {
  const look = [...rep(3, { pitch: 0.75 }), ...ok(5)]; // 2 s down, 3.5 s up
  const looks = (n: number) => Array.from({ length: n }, () => look).flat();
  assert(run([...ok(30), ...looks(5)]).acts.length === 0, 'five are fine');
  const { acts } = run([...ok(30), ...looks(18), ...ok(12)]);
  assert(acts.filter((a) => a.kind !== 'clear').map((a) => a.kind).join() === 'nudge,accept,violation', JSON.stringify(acts));
  assert(acts.every((a) => a.category === 'looking_down_often') && /6 times/.test(acts[0].message!), acts[0].message!);
  assert(run([...ok(30), ...looks(6), ...ok(12)]).acts.map((a) => a.kind).join() === 'nudge,clear', 'obeyed');
  const slowly = [...rep(3, { pitch: 0.75 }), ...ok(40)]; // rough work every half minute
  assert(run([...ok(30), ...Array.from({ length: 20 }, () => slowly).flat()]).acts.length === 0, 'rough work now and then');
});

Deno.test('the open reminder shows how near the warning is', () => {
  const { r } = run([...ok(30), ...rep(14, { yaw: 0.8 })]);
  const { now, near, where } = r.live();
  assert(now.join() === 'looking_away' && where === 'left' && near.looking_away! > 0.5 && near.looking_away! < 1, JSON.stringify(r.live()));
});

Deno.test('the AI on the server is asked now and then, sooner with a hint, never without end', async () => {
  const { createCloudLooks } = await import('../src/lib/cloudLooks.ts');
  const count = (hint: boolean) => { const ask = createCloudLooks(0); let n = 0; for (let t = 0; t < 3 * 3600_000; t += 700) if (ask(t, hint)) n++; return n; };
  assert(count(false) === 30 && count(true) === 45, `${count(false)} ${count(true)}`);
});

Deno.test('rough work for a long time is counted once in ten minutes', () => {
  const look = [...rep(3, { pitch: 0.75 }), ...ok(5)];
  const { acts } = run([...ok(30), ...Array.from({ length: 80 }, () => look).flat()]); // 7.5 minutes
  assert(acts.filter((a) => a.kind === 'violation').length === 1, JSON.stringify(acts));
});

Deno.test('headphones are not a phone', async () => {
  const { isPhone } = await import('../supabase/functions/_shared/phone.ts');
  for (const x of ['phone', 'Mobile phone', 'smartphone', 'cellphone', 'cell phone', 'mobile', 'black phone (corner)']) assert(isPhone(['paper', x]), x);
  for (const x of ['headphones', 'Earphone', 'microphone', 'head phones', 'earbuds', 'television']) assert(!isPhone([x]), x);
  assert(!isPhone(undefined), 'nothing');
});
