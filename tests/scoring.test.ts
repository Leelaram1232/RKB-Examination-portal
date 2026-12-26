import { scoreExam, isNumericalCorrect, computeRanks, parseNumber } from '../supabase/functions/_shared/scoring.ts';

const eq = (a: unknown, b: unknown, m = '') => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`);
};

Deno.test('numeric parsing', () => {
  eq(parseNumber('2.50'), 2.5); eq(parseNumber('.5'), 0.5); eq(parseNumber('1/2'), 0.5);
  eq(parseNumber('1,000'), 1000); eq(parseNumber('-3'), -3); eq(parseNumber('abc'), null); eq(parseNumber('1/0'), null);
});

Deno.test('numerical matching', () => {
  eq(isNumericalCorrect('2.50', '2.5'), true, 'trailing zero');
  eq(isNumericalCorrect('.5', '0.5'), true, 'leading dot');
  eq(isNumericalCorrect('5/2', '2.5'), true, 'fraction');
  eq(isNumericalCorrect('2.6', '2.5'), false, 'different');
  eq(isNumericalCorrect('2.55', '2.4 to 2.6'), true, 'range');
  eq(isNumericalCorrect('2.7', '2.4..2.6'), false, 'outside range');
  eq(isNumericalCorrect('3', '2 | 3'), true, 'alternative');
  eq(isNumericalCorrect('-1', '-1'), true, 'negative');
  eq(isNumericalCorrect(' Infinite ', 'infinite'), true, 'text');
  eq(isNumericalCorrect('', '0'), false, 'empty');
  eq(isNumericalCorrect('0', '0'), true, 'zero');
});

const exam = { total_marks: 16, passing_marks: 4, negative_marking: true, marks_per_question: 4, marks_per_wrong: 1 };
const qs = [
  { id: 'q1', correct_option: 'A', section_name: 'Mathematics', question_type: 'MCQ' },
  { id: 'q2', correct_option: 'B', section_name: 'Mathematics', question_type: 'MCQ' },
  { id: 'q3', correct_answer: '2.5', section_name: 'Physics', question_type: 'NUMERICAL' },
  { id: 'q4', correct_option: 'C', section_name: 'Physics', question_type: 'MCQ', marks: 4 },
];

Deno.test('score with negative marking and sections add up', () => {
  const r = scoreExam(exam, qs, [
    { question_id: 'q1', selected_option: 'a' }, // lowercase still correct
    { question_id: 'q2', selected_option: 'C' }, // wrong
    { question_id: 'q3', text_answer: '2.50' },  // correct numerically
  ]);
  eq([r.correct_count, r.wrong_count, r.unanswered_count, r.obtained_marks], [2, 1, 1, 7]);
  eq(r.section_wise_scores.Mathematics.marks, 3);
  eq(r.section_wise_scores.Physics.marks, 4);
  eq(r.is_pass, true);
});

Deno.test('no negative marking -> wrong costs 0; total floored at 0', () => {
  eq(scoreExam({ ...exam, negative_marking: false }, qs, [{ question_id: 'q2', selected_option: 'A' }]).obtained_marks, 0);
  const all = scoreExam(exam, qs, qs.map((q) => ({ question_id: q.id, selected_option: 'D', text_answer: '9' })));
  eq(all.obtained_marks, 0, 'floored');
  eq(all.section_wise_scores.Mathematics.marks, -2, 'section shows real marks');
});

Deno.test('defaults when exam values missing: +4 / -1', () => {
  const r = scoreExam({ negative_marking: true }, qs.slice(0, 2), [{ question_id: 'q1', selected_option: 'A' }, { question_id: 'q2', selected_option: 'A' }]);
  eq(r.obtained_marks, 3);
  eq(r.total_marks, 8, 'total from questions');
});

Deno.test('shared competition ranks + percentile', () => {
  const rows = [
    { id: 'a', obtained_marks: 90, wrong_count: 2 },
    { id: 'b', obtained_marks: 80, wrong_count: 1 },
    { id: 'c', obtained_marks: 80, wrong_count: 1 },
    { id: 'd', obtained_marks: 70, wrong_count: 0 },
  ];
  const r = Object.fromEntries(computeRanks(rows, 'fewer_wrong').map((x) => [x.id, x.rank]));
  eq(r, { a: 1, b: 2, c: 2, d: 4 });
  const p = Object.fromEntries(computeRanks(rows, 'none').map((x) => [x.id, x.percentile]));
  eq(p, { a: 100, b: 33.33, c: 33.33, d: 0 });
});

Deno.test('tie-break: maths then fewer wrong', () => {
  const rows = [
    { id: 'x', obtained_marks: 80, wrong_count: 0, section_wise_scores: { Mathematics: { marks: 20 } } },
    { id: 'y', obtained_marks: 80, wrong_count: 5, section_wise_scores: { mathematics: { marks: 30 } } },
    { id: 'z', obtained_marks: 80, wrong_count: 3, section_wise_scores: { Mathematics: { marks: 20 } } },
  ];
  eq(computeRanks(rows, 'maths_then_wrong').map((x) => x.id), ['y', 'x', 'z']);
  eq(computeRanks(rows, 'none').map((x) => x.rank), [1, 1, 1]);
});
