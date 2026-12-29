import { createRoomLevel, createSpeechRules } from '../src/lib/speechRules.ts';

const assert = (c: unknown, m: string) => { if (!c) throw new Error(m); };
const times = (list: boolean[]) => { const r = createSpeechRules(); return list.map((s, i) => (r.update(i * 500, s) ? i : -1)).filter((i) => i >= 0); };
const rep = (n: number, v: boolean) => Array.from({ length: n }, () => v);

Deno.test('a cough or one word is nothing, talking is told once', () => {
  assert(!times([...rep(10, false), true, true, ...rep(30, false), true, true, true, ...rep(30, false)]).length, 'short');
  const talk = times([...rep(10, false), ...rep(30, true)]);
  assert(talk.length === 1 && talk[0] >= 14 && talk[0] <= 16, String(talk));
});
Deno.test('talking with small gaps counts too', () => {
  assert(times(Array.from({ length: 40 }, (_, i) => i % 3 !== 0)).length === 1, 'gaps');
});
Deno.test('a fan becomes normal, a voice over it is louder', () => {
  const room = createRoomLevel();
  for (let i = 0; i < 40; i++) room.louder(-38 + (i % 3));
  assert(!room.louder(-36), 'fan');
  assert(room.louder(-28), 'voice');
  assert(!createRoomLevel().louder(-60), 'silence');
});
