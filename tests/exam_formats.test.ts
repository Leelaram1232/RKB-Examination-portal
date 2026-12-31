import { checkFormat, EXAM_FORMATS, formatMarking, formatQuestions, formatTotal, getFormat, markingLines } from '../supabase/functions/_shared/examFormats.ts';
import { answerKey, scoreExam } from '../supabase/functions/_shared/scoring.ts';
import { buildReview } from '../supabase/functions/_shared/review.ts';

const eq = (a: unknown, b: unknown, m = '') => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`);
};

Deno.test('formats add up to the official totals', () => {
  eq(EXAM_FORMATS.map((f) => [f.id, formatQuestions(f), formatTotal(f), f.minutes]), [
    ['jee_main', 75, 300, 180], ['jee_advanced_1', 48, 180, 180], ['jee_advanced_2', 54, 180, 180], ['neet', 180, 720, 180],
    ['ap_eapcet_eng', 160, 160, 180], ['tg_eapcet_eng', 160, 160, 180], ['ap_eapcet_agri', 160, 160, 180], ['tg_eapcet_agri', 160, 160, 180],
  ]);
  eq(formatMarking(getFormat('jee_advanced_2')!), { MCQ: [[3, 1]], MULTI: [[4, 1]], NUMERICAL: [[4, 0], [2, 0]] });
});

Deno.test('format check counts by subject, type and marks', () => {
  const f = getFormat('jee_main')!;
  const full = f.subjects.flatMap((s) => s.parts.flatMap((p) => Array.from({ length: p.count }, () => ({ section_name: s.name, question_type: p.type, marks: p.marks }))));
  eq(checkFormat(f, full).complete, true);
  const c = checkFormat(f, [{ section_name: 'Maths', question_type: null, marks: 4 }, { section_name: 'Physics', question_type: 'MCQ', marks: 1 }]);
  eq([c.rows[0].have, c.other, c.complete], [1, 1, false]);
});

const multi = (id: string, key: string, negative_marks: number | null = 1) => ({ id, correct_option: null, correct_answer: key, marks: 4, section_name: 'Physics', question_type: 'MULTI', negative_marks });
const score = (q: ReturnType<typeof multi>, text: string | null) => {
  const r = scoreExam({ negative_marking: true, marks_per_wrong: 2 }, [q], [{ question_id: q.id, selected_option: null, text_answer: text }]);
  return [r.per_question[0].status, r.per_question[0].marks];
};

Deno.test('one or more correct: the rules printed on the JEE Advanced 2026 paper', () => {
  const q = multi('q', 'A,B,D');
  eq(score(q, 'A,B,D'), ['correct', 4]); eq(score(q, 'DBA'), ['correct', 4]);
  eq(score(q, 'AB'), ['partial', 2]); eq(score(q, 'A'), ['partial', 1]);
  eq(score(multi('q', 'A,B,C,D'), 'A,B,C'), ['partial', 3]);
  eq(score(q, 'A,B,C'), ['wrong', -1]); eq(score(q, 'C'), ['wrong', -1]);
  eq(score(q, ''), ['unanswered', 0]); eq(score(q, null), ['unanswered', 0]);
  eq(score(multi('q', 'A,B', null), 'C'), ['wrong', -2], 'no value of its own: the exam setting');
  eq(answerKey(q), 'A, B, D');
  eq(score(multi('q', 'A,C'), '(C) and (A)'), ['correct', 4], 'the word and is not an option');
});

Deno.test('each question can have its own negative marks', () => {
  const base = { marks: 4, section_name: 'Maths', correct_answer: null };
  const r = scoreExam({ negative_marking: true, marks_per_wrong: 0.5 }, [
    { ...base, id: '1', question_type: 'MCQ', correct_option: 'A', negative_marks: 1 },
    { ...base, id: '2', question_type: 'NUMERICAL', correct_option: null, correct_answer: '5', negative_marks: 0 },
    { ...base, id: '3', question_type: 'MCQ', correct_option: 'A', negative_marks: null },
    { ...base, id: '4', question_type: 'MCQ', correct_option: 'A', negative_marks: 1 },
  ], [
    { question_id: '1', selected_option: 'B', text_answer: null }, { question_id: '2', selected_option: null, text_answer: '6' },
    { question_id: '3', selected_option: 'B', text_answer: null }, { question_id: '4', selected_option: 'A', text_answer: null },
  ]);
  eq(r.per_question.map((x) => x.marks), [-1, 0, -0.5, 4]);
});

Deno.test('switching negative marking off wins over the format', () => {
  const r = scoreExam({ negative_marking: false }, [multi('q', 'A')], [{ question_id: 'q', selected_option: null, text_answer: 'B' }]);
  eq(r.per_question[0].marks, 0);
  eq(/no negative marks/.test(markingLines([{ question_type: 'MCQ', marks: 4, negative_marks: 1 }], { negative_marking: false })[0]), true);
});

Deno.test('part of the answer never earns full marks', () => {
  const one = { ...multi('q', 'A,B'), marks: 1 };
  const r = scoreExam({ negative_marking: true }, [one], [{ question_id: 'q', selected_option: null, text_answer: 'A' }]);
  eq([r.per_question[0].status, r.per_question[0].marks], ['partial', 0]);
});

Deno.test('student review shows all correct options and the partial mark', async () => {
  const rows: Record<string, unknown[]> = { questions: [multi('q', 'A,C')], student_answers: [{ question_id: 'q', selected_option: null, text_answer: 'A' }] };
  const table = (t: string) => { const q = { select: () => q, eq: () => q, order: () => q, then: (ok: (v: unknown) => void) => ok({ data: rows[t] }) }; return q; };
  const [r] = await buildReview({ from: table }, { id: 'e', negative_marking: true }, 's');
  eq([r.your_answer, r.correct_answer, r.status, r.marks], ['A', 'A, C', 'partial', 1]);
});

Deno.test('instructions list every kind of marking once', () => {
  const l = markingLines([{ question_type: 'MULTI', marks: 4, negative_marks: 1 }, { question_type: 'NUMERICAL', marks: 4, negative_marks: 0 }, { question_type: 'NUMERICAL', marks: 4, negative_marks: 0 }], { negative_marking: true });
  eq(l.length, 2); eq(/no negative marks\.$/.test(l[1]), true);
});
