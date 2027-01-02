import { getFormat } from '../supabase/functions/_shared/examFormats.ts';
import { bankSections, bySection, compareBank, numberJumps, orderAfterMove, type BankQuestion } from '../src/lib/questionBank.ts';

const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const jee = getFormat('jee_main')!;
const make = (n: number, section: string, o: Partial<BankQuestion> = {}): BankQuestion => ({
  id: `q${n}`, question_number: n, question_text: `Item ${n}`, question_type: 'MCQ', marks: 4, section_name: section, correct_option: 'A', ...o,
});
const fill = (from: number, count: number, section: string) => Array.from({ length: count }, (_, i) => make(from + i, section));

Deno.test('a full line gives the last ones, one without an answer first', () => {
  const q = [...fill(1, 22, 'Maths'), ...fill(23, 20, 'Physics')];
  q[4].correct_option = null;
  const { extras } = compareBank(jee, q);
  eq(extras.map((e) => [e.id, e.why, e.noAnswer]), [['q5', 'many', true], ['q22', 'many', false]]);
  eq(extras[0].moves.map((m) => [m.subject, m.type]), [['Chemistry', 'MCQ']]);
});

Deno.test('no extra when nothing is too many, the subject counts when the section says nothing', () => {
  const q = [...fill(1, 20, 'PHYSICS Section A'), make(21, 'General', { subject: 'Chemistry' })];
  eq(compareBank(jee, q).extras, []);
  eq(bankSections(q, jee), [{ name: 'Mathematics', count: 0, need: 25 }, { name: 'Physics', count: 20, need: 25 }, { name: 'Chemistry', count: 1, need: 25 }]);
});

Deno.test('own section names stay, wrong section and wrong type are told apart', () => {
  const q = [make(1, 'Botany'), make(3, 'Section A'), make(4, 'General'), make(2, 'Physics', { question_type: 'MULTI', correct_option: null, correct_answer: 'A,B' })];
  eq(compareBank(jee, q).extras.map((e) => [e.why, e.moves.length, e.noAnswer]), [['section', 3, false], ['type', 0, false]]);
  eq(bankSections(q).map((s) => s.name), ['Botany', 'Section A', 'Physics', 'No section']);
});

Deno.test('a paper that has no sections yet is not extra', () => {
  const r = compareBank(jee, fill(1, 80, 'General'));
  eq([r.extras.length, r.unplaced], [0, 80]);
});

Deno.test('a moved question goes behind its line, or where its empty subject belongs', () => {
  const q = [make(1, 'Maths'), make(2, 'Maths'), make(3, 'Chemistry')];
  const line = (subject: string) => compareBank(jee, q).rows.find((r) => r.subject === subject && r.type === 'MCQ')!;
  eq(orderAfterMove(jee, q, 'q1', line('Physics')), ['q2', 'q1', 'q3']);
  eq(orderAfterMove(jee, q, 'q1', line('Chemistry')), ['q2', 'q3', 'q1']);
  eq(orderAfterMove(jee, q, 'q3', line('Mathematics')), ['q1', 'q2', 'q3']);
});

Deno.test('questions added later are numbered with their own section', () => {
  const q = [...fill(1, 22, 'Mathematics'), ...fill(23, 14, 'Physics'), ...fill(37, 14, 'Chemistry'), ...fill(51, 3, 'Maths')];
  eq(numberJumps(q), [{ name: 'Mathematics', after: 22, next: 51 }]);
  const order = bySection(q, bankSections(q, jee));
  eq([order.length, order.slice(21, 26), order.at(-1)], [53, ['q22', 'q51', 'q52', 'q53', 'q23'], 'q50']);
  eq(numberJumps(order.map((id, i) => ({ ...q.find((x) => x.id === id)!, question_number: i + 1 }))), []);
});

Deno.test('without a pattern the sections keep their order, those without a section go last', () => {
  const q = [make(2, 'Botany'), make(3, 'General'), make(5, 'Section A'), make(9, 'Botany')];
  eq(bySection(q, bankSections(q)), ['q2', 'q9', 'q5', 'q3']);
  eq(numberJumps([make(1, 'Botany'), make(4, 'Botany'), make(6, 'Physics')]), []);
});
