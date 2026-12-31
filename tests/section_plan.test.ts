import { planSections, subjectIn, type PlanQuestion } from '../src/lib/sectionPlan.ts';
import { getFormat } from '../supabase/functions/_shared/examFormats.ts';

const eq = (a: unknown, b: unknown, m = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const jee = getFormat('jee_main')!;
const q = (n: number, question_text: string, x: Partial<PlanQuestion> = {}): PlanQuestion => ({ id: 'q' + n, question_number: n, question_text, question_type: 'MCQ', marks: 4, section_name: 'General', ...x });
const PAPER = [
  q(1, 'The moment of inertia of a uniform rod about its centre is'), q(2, 'Which of the following is correct?'), q(3, 'A capacitor of $2\\mu F$ is charged by a battery', { question_type: 'NUMERICAL' }), q(4, 'The de Broglie wavelength of an electron is'),
  q(5, 'The IUPAC name of the compound is'), q(6, 'The hybridisation of the central atom in $SF_4$'), q(7, 'Match the following lists'), q(8, 'The pH of 0.1 molar HCl'),
  q(9, 'The number of roots of the quadratic $x^2-3x+2=0$'), q(10, 'If $\\int_0^1 f(x)dx = 2$, find the value'), q(11, 'The eccentricity of the ellipse is'),
];

Deno.test('subjects from words and neighbours, order of the real paper', () => {
  const p = planSections(jee, PAPER, { order: true });
  const by = Object.fromEntries(p.items.map((i) => [i.id, i.subject]));
  eq(['q1', 'q2', 'q3', 'q4'].map((i) => by[i]), Array(4).fill('Physics'));
  eq(['q5', 'q6', 'q7', 'q8'].map((i) => by[i]), Array(4).fill('Chemistry'));
  eq(['q9', 'q10', 'q11'].map((i) => by[i]), Array(3).fill('Mathematics'));
  eq(p.items.find((i) => i.id === 'q2')!.how, 'near');
  eq(p.unsure, []);
  // Mathematics, Physics, Chemistry; in Physics the numerical question comes last
  eq(p.items.map((i) => i.id), ['q9', 'q10', 'q11', 'q1', 'q2', 'q4', 'q3', 'q5', 'q6', 'q7', 'q8']);
  eq(p.items.map((i) => i.number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  eq(p.rows.map((r) => r.have), [3, 0, 3, 1, 4, 0]);
});

Deno.test('what is written stays, what is unclear is asked', () => {
  const p = planSections(jee, [q(1, 'A block of mass 2 kg on a spring', { section_name: 'CHEMISTRY - Section A' }), q(2, 'Choose the right one', { section_name: 'Maths' })], { order: false });
  eq(p.items.map((i) => [i.subject, i.how, i.number]), [['Chemistry', 'said', 1], ['Mathematics', 'said', 2]]);
  eq(planSections(jee, [q(1, 'A block of mass 2 kg on a spring', { section_name: 'Chemistry' })], { order: false, again: true }).items[0].subject, 'Physics');
  const none = planSections(jee, [q(1, 'Choose the right one'), q(2, 'Which is true?')], { order: true });
  eq(none.unsure.length, 2);
  eq(planSections(jee, [q(1, 'Choose the right one')], { order: true, chosen: { q1: 'Physics' } }).items[0], { id: 'q1', from: 1, number: 1, subject: 'Physics', how: 'you', changed: true });
  eq(['Section A', 'General', '', null, 'Biology'].map((l) => subjectIn(l)), [undefined, undefined, undefined, undefined, undefined]);
});

Deno.test('a type the pattern does not have, EAPCET and Advanced', () => {
  const p = planSections(getFormat('ap_eapcet_agri')!, [q(1, 'The nephron of the kidney makes urine'), q(2, 'Stomata in the leaf help transpiration', { question_type: 'NUMERICAL' })], { order: true });
  eq(p.items.map((i) => i.subject), ['Botany', 'Zoology']);
  eq(p.misfits, [{ type: 'NUMERICAL', numbers: [1] }]);
  const adv = planSections(getFormat('jee_advanced_2')!, [q(1, 'velocity of the projectile', { question_type: 'NUMERICAL', marks: 2 }), q(2, 'torque on the pulley', { question_type: 'NUMERICAL', marks: 9 })], { order: true });
  eq(adv.items.map((i) => i.id), ['q2', 'q1']); // 4 marks first, then the 2 marks of the passage
  eq(planSections(jee, [], { order: true }).items, []);
});

Deno.test('a Biology label is Botany or Zoology, by the words', () => {
  const bio = { section_name: 'Biology' }, p = planSections(getFormat('neet')!, [
    q(1, 'Double fertilisation in flowering plants gives the endosperm', bio), q(2, 'Pressure and temperature in the xylem: which is correct?', bio), q(3, 'The nephron of the human kidney', bio), q(4, 'Insulin is a hormone of the pancreas', bio), q(5, 'A block of mass 2 kg on a spring', { section_name: 'Physics' }),
  ], { order: true });
  eq(p.items.map((i) => [i.id, i.subject]), [['q5', 'Physics'], ['q1', 'Botany'], ['q2', 'Botany'], ['q3', 'Zoology'], ['q4', 'Zoology']]);
  eq(p.rows.map((r) => [r.subject, r.have, r.need]), [['Physics', 1, 45], ['Chemistry', 0, 45], ['Botany', 2, 45], ['Zoology', 2, 45]]);
});
