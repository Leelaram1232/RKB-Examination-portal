import { assert, assertEquals } from 'jsr:@std/assert@1';
import { keyCircles, omrCircles, omrPrint } from '../src/lib/omr.ts';
import { findSheet, isBlank, qrParts, readCircles, rotated, type Grey } from '../src/lib/omrRead.ts';
import { paperSet, SETS, type PaperQuestion, type SetLetter } from '../src/lib/paper.ts';
import { getFormat } from '../supabase/functions/_shared/examFormats.ts';
import { changedSince, gatherSheets, needsConfirm, savedAnswers, type PrintRow, type SheetPage } from '../supabase/functions/_shared/omrSheet.ts';
import { answerKey, judgeAnswer, scoreExam, studentAnswer } from '../supabase/functions/_shared/scoring.ts';

const paper = (format: string): PaperQuestion[] => {
  let i = 0;
  return getFormat(format)!.subjects.flatMap((s) => s.parts.flatMap((p) => Array.from({ length: p.count }, () => {
    const k = i++, number = p.type === 'NUMERICAL';
    return {
      id: `q${i}`, question_text: `Question ${i}`, section_name: s.name, question_type: p.type, marks: p.marks, negative_marks: p.negative,
      option_a: number ? null : `a${i}`, option_b: number ? null : `b${i}`, option_c: number ? null : `c${i}`, option_d: number ? null : `d${i}`,
      correct_option: number || p.type === 'MULTI' ? null : 'ABCD'[(k * 7) % 4], correct_answer: number ? ['12.5', '-3', '7', '0.25'][k % 4] : p.type === 'MULTI' ? ['A,C', 'B', 'A,B,D', 'C,D'][k % 4] : null,
    };
  })));
};
const exam = { id: 'e', negative_marking: true, marks_per_question: 4, marks_per_wrong: 1 };
let clock = 0;
const page = (id: string, code: string, no: number, number: string | null, filled: string[], more: Partial<SheetPage> = {}): SheetPage =>
  ({ id, code, page: no, number, registration_id: null, filled, unsure: [], checked: false, saved_at: null, created_at: `2026-12-31T10:00:${String(clock++ % 60).padStart(2, '0')}Z`, ...more });
const students = [{ id: 'r1', number: 'NEET-0001' }, { id: 'r2', number: 'NEET-0002' }, { id: 'r42', number: 'NEET-0042' }, { id: 'x42', number: 'WALK-0042' }];
const onPage = (print: ReturnType<typeof omrPrint>, no: number, ids: Iterable<string>) => { const here = new Set(omrCircles(print.layout, no).map((c) => c.id)); return [...ids].filter((id) => here.has(id)); };

Deno.test('the teacher key filled in on any set gives full marks, also with mixed options and several pages', () => {
  for (const format of ['neet', 'jee_main', 'jee_advanced_1', 'jee_advanced_2']) {
    const list = paper(format), print = omrPrint({ id: 'e', exam_format: format }, list, true, true), full = scoreExam(exam, list, []).per_question.length;
    if (!format.startsWith('jee_adv')) assert(print.sets.B.some(([, order]) => order !== 'ABCD'));
    for (const set of SETS) {
      const key = keyCircles(print.layout, paperSet(list, set, true, 'e'), set);
      const sheets = gatherSheets(print.layout.pages.map((_, i) => page(`${set}${i}`, print.code, i, '0001', onPage(print, i, key))), [print as unknown as PrintRow], students);
      assertEquals([sheets.length, sheets[0].student, sheets[0].set, sheets[0].problems], [1, 'r1', set, []], `${format} ${set}`);
      const score = scoreExam(exam, list, savedAnswers(print as unknown as PrintRow, set, sheets[0].answers));
      assertEquals([score.correct_count, score.wrong_count], [full, 0], `${format} ${set}`);
    }
  }
});

const list = paper('neet'), print = omrPrint({ id: 'e', exam_format: 'neet' }, list, true, true), P = print as unknown as PrintRow;
const one = (...pages: SheetPage[]) => gatherSheets(pages, [P], students);
const kinds = (...pages: SheetPage[]) => one(...pages)[0].problems.map((p) => p.kind).join();

Deno.test('two circles are wrong, also when the marks are counted again later', () => {
  const [sheet] = one(page('a', print.code, 0, '0001', ['s:A', '1:A', '1:C', '2:B']));
  assertEquals(sheet.answers, { 1: 'AC', 2: 'B' });
  const saved = savedAnswers(P, 'A', sheet.answers), first = list.find((q) => q.id === print.sets.A[0][0])!;
  assertEquals(saved[0], { question_id: first.id, selected_option: null, text_answer: 'A,C' });
  assertEquals([studentAnswer(first, saved[0]), judgeAnswer(first, saved[0]).status], ['A, C', 'wrong']);
  assertEquals(scoreExam(exam, [first], saved).obtained_marks, 0);
  assertEquals(scoreExam(exam, [first], saved).per_question[0].marks, -1);
  // An online answer keeps its meaning, and other text on such a question is no answer.
  assertEquals(studentAnswer(first, { selected_option: 'B', text_answer: 'A,C' }), 'B');
  assertEquals(studentAnswer(first, { selected_option: null, text_answer: 'A' }), '');
});

Deno.test('number answers: blanks in front, gaps and two circles in one place', () => {
  const jee = paper('jee_main'), p = omrPrint({ id: 'e', exam_format: 'jee_main' }, jee, false, false), no = p.layout.pages[0].digits[0][0];
  const read = (...ids: string[]) => gatherSheets([page('a', p.code, 0, '0001', ids.map((x) => `${no}:${x}`))], [p as unknown as PrintRow], students)[0];
  assertEquals(read('0:1', '1:2', '2:.', '3:5').answers[no], '12.5');
  assertEquals(read('2:2', '3:5').answers[no], '25');
  assertEquals([read('0:1', '2:5').answers[no], read('0:1', '2:5').problems.map((x) => x.kind)], ['1?5', ['gap']]);
  assertEquals([read('0:1', '0:2', '1:5').answers[no], read('0:1', '0:2', '1:5').problems.length], ['[12]5', 0]);
  const q = jee.find((x) => x.id === p.sets.A[no - 1][0])!;
  assertEquals(judgeAnswer(q, savedAnswers(p as unknown as PrintRow, 'A', { [no]: '[12]5' })[0]).status, 'wrong');
  assertEquals(read('0:1').set, 'A'); // a paper without sets
});

Deno.test('what a person has to decide', () => {
  const num = (n: string) => [...n].map((d, i) => `n:${i}:${d}`), c = print.code;
  assertEquals(kinds(page('a', c, 0, '0001', ['1:A'])), 'set');
  assertEquals(kinds(page('a', c, 0, '0001', ['s:A', 's:B', '1:A'])), 'set');
  assertEquals(kinds(page('a', c, 0, '0042', ['s:A', '1:A'])), 'student', 'two students end with 0042');
  assertEquals(kinds(page('a', c, 0, '0077', ['s:A', '1:A'])), 'student');
  assertEquals(kinds(page('a', c, 0, '0000', ['s:A', '1:A'])), 'student');
  assertEquals(one(page('a', c, 0, '0000', ['s:A', '1:A', ...num('0002')]))[0].student, 'r2');
  assertEquals(kinds(page('a', c, 0, '0001', ['s:A', '1:A', ...num('0002')])), 'number');
  assertEquals(kinds(page('a', c, 0, '0001', ['s:A'])), 'empty');
  assertEquals(kinds(page('a', 'OTHER00', 0, '0001', ['s:A', '1:A'])), 'print');
  assertEquals(kinds(page('a', null as never, 0, null, [])), 'student,print');
  assertEquals(kinds(page('a', c, 0, '0042', ['s:A', '1:A'], { registration_id: 'x42' })), '');
  assertEquals(kinds(page('a', c, 0, '0001', ['s:A', '1:A'], { unsure: ['3:B'] })), 'light');
  assertEquals(kinds(page('a', c, 0, '0001', ['s:A', '1:A'], { unsure: ['3:B'], checked: true })), '');
  assertEquals(kinds(page('a', c, 0, '0001', ['1:A'], { checked: true })), 'set', 'a missing set cannot be waved through');
  assertEquals(kinds(page('a', c, 0, '0001', ['s:A', '1:A']), page('b', c, 0, '0001', ['1:A', 's:A'])), '', 'the same scan twice');
  assertEquals(kinds(page('a', c, 0, '0001', ['s:A', '1:A']), page('b', c, 0, '0001', ['1:B', 's:A'])), 'twice');
  assertEquals(one(page('a', c, 0, '0077', ['s:A', '1:A']), page('b', c, 0, '0078', ['s:A', '1:A'])).length, 2);
});

Deno.test('a missing page, pages in any order, and pages with different sets', () => {
  const adv = paper('jee_advanced_1').concat(paper('neet').map((q) => ({ ...q, id: `n${q.id}` }))), p = omrPrint({ id: 'e', exam_format: 'custom' }, adv, true, true), R = p as unknown as PrintRow;
  assert(p.layout.pages.length > 1);
  const [a, b] = p.layout.pages.map((x) => [...x.choice, ...x.digits][0][0]), at = (id: string, no: number, ids: string[], more = {}) => page(id, p.code, no, '0001', ids, more);
  const last = p.layout.pages.slice(2).map((_, i) => at(`z${i}`, i + 2, ['s:C']));
  const good = gatherSheets([...last, at('b', 1, ['s:C', `${b}:A`]), at('a', 0, ['s:C', `${a}:A`])], [R], students);
  assertEquals([good.length, good[0].problems.length, good[0].set, good[0].pages.map((x) => x.page)], [1, 0, 'C', p.layout.pages.map((_, i) => i)]);
  assertEquals(gatherSheets([...last, at('a', 0, ['s:C', `${a}:A`])], [R], students)[0].problems.map((x) => x.kind), ['page']);
  assertEquals(gatherSheets([...last, at('a', 0, ['s:C', `${a}:A`]), at('b', 1, ['s:D'])], [R], students)[0].problems.map((x) => x.kind), ['set']);
});

Deno.test('changes in the exam after printing are noticed', () => {
  const now = list.map((q) => ({ ...q }));
  assert(!needsConfirm(changedSince(P, now)));
  // Saved by the server with other spaces, lines and empty fields: still the same question.
  const odd = [{ ...list[0], id: 'o1', question_type: null as never, question_text: 'Match\r\nList-I  $$x$$ ', option_a: '', option_d: null }, { ...list[1], id: 'o2', question_type: 'MULTI', correct_option: null, correct_answer: 'c, A' }];
  assertEquals(changedSince(omrPrint({ id: 'e', exam_format: 'neet' }, odd, true, true) as unknown as PrintRow, JSON.parse(JSON.stringify(odd))), { gone: [], changed: [], key: [], added: 0 });
  now[0].correct_option = now[0].correct_option === 'A' ? 'B' : 'A';
  assertEquals([changedSince(P, now).key.length, needsConfirm(changedSince(P, now))], [1, false]);
  now[1].option_a = 'other'; now.splice(5, 1); now.push({ ...list[0], id: 'new' });
  const c = changedSince(P, now);
  assertEquals([c.changed.length, c.gone.length, c.added, needsConfirm(c)], [1, 1, 1, true]);
  const jee = paper('jee_main'), p = omrPrint({ id: 'e', exam_format: 'jee_main' }, jee, true, true), other = jee.map((q) => ({ ...q }));
  const i = other.findIndex((q) => q.correct_answer === '12.5'); other[i].correct_answer = '125';
  assertEquals(changedSince(p as unknown as PrintRow, other).key.length, 1, 'the point counts');
  assertEquals(answerKey(other[i]), '125');
});

/** A clean picture of a sheet, 150 dots per inch. */
function draw(filled: Set<string>, set: SetLetter): Grey {
  const k = 150 / 25.4, w = Math.round(210 * k), h = Math.round(297 * k), data = new Uint8Array(w * h).fill(245), l = print.layout;
  const rect = (x: number, y: number, rw: number, rh: number) => { for (let v = Math.round(y * k); v < (y + rh) * k; v++) for (let u = Math.round(x * k); u < (x + rw) * k; u++) data[v * w + u] = 10; };
  for (const [x, y] of l.corners) rect(x - 3, y - 3, 6, 6);
  for (const [x, y] of l.sides) rect(x - 2.5, y - 1, 5, 2);
  rect(...(l.bar as [number, number, number, number]));
  for (const c of omrCircles(l, 0)) for (let v = Math.floor((c.y - 3) * k); v < (c.y + 3) * k; v++) for (let u = Math.floor((c.x - 3) * k); u < (c.x + 3) * k; u++) {
    const d = Math.hypot(u / k - c.x, v / k - c.y);
    if (d < c.r && (filled.has(c.id) || c.id === `s:${set}` || d > c.r - 0.2)) data[v * w + u] = 60;
  }
  return { data, w, h };
}

Deno.test('a sheet is read in every direction, and an empty page is no sheet', () => {
  const filled = new Set(['1:A', '2:C', '45:D', '180:B', '180:C', 'n:0:0', 'n:1:0', 'n:2:4', 'n:3:2']), g = draw(filled, 'C');
  for (const q of [0, 1, 2, 3] as const) {
    const s = findSheet(q ? rotated(g, q) : g)!, m = readCircles(s.grey, s.frame, print.layout, 0);
    assertEquals([m.filled.sort(), m.unsure], [[...filled, 's:C'].sort(), []], `turned ${q}`);
  }
  const empty = { data: new Uint8Array(1240 * 1754).fill(240), w: 1240, h: 1754 };
  assert(isBlank(empty) && !isBlank(g) && !findSheet(empty));
  assertEquals([qrParts('RKB1.K7Q2MXB.2.0042'), qrParts('https://x')], [{ code: 'K7Q2MXB', page: 1, number: '0042' }, null]);
});
