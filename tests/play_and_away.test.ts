import { assert, assertEquals } from 'jsr:@std/assert@1';
import { clockText } from '../src/lib/awayClock.ts';
import { askAgainAfter, confirmed, opinion } from '../src/lib/secondLook.ts';
import { createPlayRules } from '../src/lib/playRules.ts';
import { createProctorRules, type Observation } from '../src/lib/proctorRules.ts';
import { reportOf } from '../supabase/functions/_shared/clips.ts';
import { warningReport } from '../supabase/functions/_shared/mails.ts';

const calm = { open: 0.02, kiss: 0.02, side: 0.02, smile: 0.02, closed: 0.1 };
const run = (n: number, look: (i: number) => Partial<Observation>) => {
  const rules = createPlayRules(), out: string[] = [];
  for (let i = 0; i < n; i++) out.push(...rules.update({ t: i * 700, faces: 1, pitch: 0.55, place: { x: 0.5, y: 0.5, width: 0.25 }, expression: calm, ...(i % 3 === 2 ? { hand: null } : {}), ...look(i) }).map((p) => p.type));
  return out;
};

Deno.test('writing, thinking, yawning, one smile and sitting differently are not playing', () => {
  assertEquals(run(600, () => ({})), []);
  assertEquals(run(300, (i) => (i > 100 && i < 105 ? { expression: { ...calm, open: 0.9 } } : {})), []); // a yawn
  assertEquals(run(300, (i) => (i > 100 && i < 140 ? { expression: { ...calm, smile: 0.9 } } : {})), []); // smiling
  assertEquals(run(300, (i) => ({ place: { x: i > 100 ? 0.7 : 0.4, y: 0.5, width: 0.25 } })), []); // moved the chair once
  assertEquals(run(300, (i) => (i % 3 === 2 ? { hand: 'Closed_Fist' } : {})), []); // the head rests on the hand
  assertEquals(run(300, (i) => (i === 50 ? { hand: 'Thumb_Up' } : {})), []); // seen once
  assertEquals(run(300, () => ({ pitch: 0.7, expression: { ...calm, closed: 0.8 } })), []); // looks down at the paper
  assertEquals(run(300, (i) => ({ place: { x: 0.5 + Math.sin(i) * 0.02, y: 0.5, width: 0.25 } })), []); // never quite still
});

Deno.test('playing is seen, and the same thing at most once in two minutes', () => {
  assertEquals(run(100, (i) => (i >= 50 && i < 54 ? { hand: 'Victory' } : {})), ['Hand Signs']);
  assertEquals(run(150, () => ({ hand: 'Victory' })), ['Hand Signs']);
  assertEquals(run(100, (i) => (i > 40 && i % 2 ? { expression: { ...calm, kiss: 0.95 } } : {})), ['Making Faces']);
  assertEquals(run(60, (i) => (i > 40 && i < 50 ? { expression: { ...calm, smile: 0.9, open: 0.5 } } : {})), ['Making Faces']);
  assertEquals(run(100, (i) => (i > 40 ? { place: { x: i % 2 ? 0.35 : 0.6, y: 0.5, width: 0.25 } } : {})), ['Moving Around']);
  assertEquals(run(100, (i) => (i > 40 ? { expression: { ...calm, closed: 0.8 } } : {})), ['Eyes Closed']);
});

Deno.test('a phone counts only when the second AI sees it too', () => {
  const says = (more: object) => ({ analysis: { confidence: 0.9, face_count: 1, person_count: 1, suspicious_objects: [] as string[], ...more } });
  assertEquals([opinion('phone', says({ suspicious_objects: ['phone'] })), opinion('phone', says({ suspicious_objects: ['calculator'] })), opinion('phone', says({ suspicious_objects: ['phone'], confidence: 0.4 })), opinion('phone', null)], ['yes', 'no', 'unsure', 'unsure']);
  assertEquals([opinion('multiple_people', says({ person_count: 2 })), opinion('multiple_people', says({})), opinion('multiple_people', says({ person_count: null }))], ['yes', 'no', 'unsure']);
  assertEquals([confirmed('no', 0.99), confirmed('yes', 0.36), confirmed('unsure', 0.4), confirmed('unsure', 0.8)], [false, true, false, true]);
  assertEquals([0, 2, 3].map(askAgainAfter), [30_000, 30_000, 180_000]);
});

Deno.test('the clock', () => {
  assertEquals([7_000, 125_000, -5].map(clockText), ['0:07', '2:05', '0:00']);
});

Deno.test('how long it lasted is told from the beginning, also after an accepted warning', () => {
  const r = createProctorRules('moderate'), out: { kind: string; lastedMs?: number }[] = [];
  for (let i = 0; i < 100; i++) out.push(...r.update({ t: i * 700, faces: i >= 30 && i < 60 ? 0 : 1, yaw: 0.5, pitch: 0.55, persons: i >= 70 && i < 80 ? 2 : 1 }));
  const over = out.filter((a) => a.kind === 'clear').map((a) => a.lastedMs!);
  assertEquals(over.length, 2);
  assertEquals(over[0], 21_000);
  assert(over[1] > 4000 && over[1] < 9000, String(over));
});

const line = (id: string, sec: number, type: string, more: object = {}) => ({ id, type, timestamp: new Date(Date.parse('2027-01-01T05:00:00Z') + sec * 1000).toISOString(), counted: true, ...more });
const session = {
  id: 's', is_completed: true, violation_count: 3, registrations: { exams: { max_violations: 5 } },
  proctoring_violations: [
    line('a', 0, 'Phone Detected', { at: 600, seconds: 14, place: 'Question 5, Physics', check: 'not_seen', picture: 'v_1.jpg' }), line('b', 5, 'Voice/Sound Detected'),
    line('c', 100, 'Fullscreen Exited', { seconds: 95 }), line('d', 200, 'Hand Signs', { counted: false, details: 'Two fingers up' }), line('e', 300, 'Page Opened Again', { counted: false }), line('f', 400, 'Phone Detected', { counted: false, cancelled: true }),
  ],
};
const clip = (record_id: string, kind: 'camera' | 'screen' = 'camera') => ({ id: record_id + kind, session_id: 's', exam_id: 'e', record_id, type: 'x', kind, path: `s/${record_id}_${kind}.mp4`, created_at: '2027-01-01T05:00:00Z', attempts: 0 });
const time = (at: string) => at.slice(11, 19);

Deno.test('the report has every warning, also without a video', () => {
  const got = [clip('a'), clip('a', 'screen'), clip('d')], there = [...got, clip('c')];
  const r = reportOf(session, got, there, there.map((c) => ({ record_id: c.record_id, mailed_at: null })), time);
  assertEquals(r.cards.map((c) => [c.title, c.files.length]), [['Warning 1', 2], ['Warning 2', 0], ['Warning 3', 0], ['Note', 1]]);
  assert(/video of Warning 1/.test(r.cards[1].video) && /next mail/.test(r.cards[2].video));
  assertEquals([r.notes.map((n) => n.line.id).join(), r.outside, r.first, r.counted, r.max], ['e,f', 95, true, 3, 5]);
  assertEquals(new Set(r.names.values()).size, 3);
  const html = warningReport({ ...r, student: '<b>Ravi', number: 'RKB1', exam: { id: 'e', exam_name: 'Mock' }, more: true }).html;
  for (const s of ['Lasted 14 seconds', 'Minute 11 of the exam', 'Question 5, Physics', 'mobile phone was seen', 'second AI does not see it', 'Two fingers up', '1 min 35 s', 'Cancelled by a teacher', '&lt;b&gt;Ravi', 'Noted, not counted']) assert(html.includes(s), s);
  // A long time outside: several videos, one warning
  const parts = [clip('c'), clip('c_2'), clip('c_2', 'screen')], long = reportOf(session, parts, parts, [], time).cards.find((c) => c.title === 'Warning 3')!;
  assertEquals(long.files.map((f) => f.split(' - ').pop()), ['camera.mp4', 'camera part 2.mp4', 'screen part 2.mp4']);
  // The mail after it has only its own videos.
  const next = reportOf(session, [clip('c')], [clip('c')], [{ record_id: 'a', mailed_at: 'x' }, { record_id: 'c', mailed_at: null }], time);
  assertEquals([next.first, next.cards.length, next.cards[0].title, next.notes.length], [false, 1, 'Warning 3', 0]);
});
