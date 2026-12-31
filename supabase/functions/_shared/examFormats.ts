/**
 * Exam formats: how many questions of each type, and the marks for each. Used by the admin pages and by question
 * generation. No imports, so both the website and the Edge Functions can use it.
 *
 * Sources (checked 26 December 2026):
 *  - JEE Main: NTA Information Bulletin 2026, section 2.4 (75 questions, +4 / -1 for MCQ and numerical).
 *  - JEE Advanced: the 2026 question papers on jeeadv.ac.in. The pattern changes from year to year.
 *  - AP / TG EAPCET: 160 questions, 1 mark each, no negative marking, 180 minutes, 25% to qualify.
 *  - NEET UG 2026 (checked 31 December 2026): 180 questions, +4 / -1, 180 minutes. 213 was the general cut-off of 2026; it changes every year.
 */
export type QuestionType = 'MCQ' | 'MULTI' | 'NUMERICAL' | 'MATCH_COLUMN';
export interface FormatPart { type: QuestionType; count: number; marks: number; negative: number }
export interface ExamFormat {
  id: string;
  name: string;
  minutes: number;
  passing: number;
  subjects: { name: string; parts: FormatPart[] }[];
  note?: string;
}

export const TYPE_NAMES: Record<QuestionType, string> = {
  MCQ: 'Single correct',
  MULTI: 'One or more correct',
  NUMERICAL: 'Numerical',
  MATCH_COLUMN: 'Matching list',
};

const part = (type: QuestionType, count: number, marks: number, negative: number): FormatPart => ({ type, count, marks, negative });
const same = (names: string[], parts: FormatPart[]) => names.map((name) => ({ name, parts }));
const MPC = ['Mathematics', 'Physics', 'Chemistry'];
const eapcet = (id: string, name: string, counts: [string, number][]): ExamFormat => ({
  id, name, minutes: 180, passing: 40,
  subjects: counts.map(([subject, count]) => ({ name: subject, parts: [part('MCQ', count, 1, 0)] })),
});
const ENGINEERING: [string, number][] = [['Mathematics', 80], ['Physics', 40], ['Chemistry', 40]];
const AGRICULTURE: [string, number][] = [['Botany', 40], ['Zoology', 40], ['Physics', 40], ['Chemistry', 40]];

export const EXAM_FORMATS: ExamFormat[] = [
  { id: 'jee_main', name: 'JEE Main', minutes: 180, passing: 90, subjects: same(MPC, [part('MCQ', 20, 4, 1), part('NUMERICAL', 5, 4, 1)]) },
  {
    id: 'jee_advanced_1', name: 'JEE Advanced, Paper 1 (2026)', minutes: 180, passing: 63,
    subjects: same(MPC, [part('MCQ', 4, 3, 1), part('MULTI', 4, 4, 1), part('NUMERICAL', 4, 4, 0), part('MATCH_COLUMN', 4, 4, 1)]),
    note: 'The pattern changes every year. This is the 2026 paper.',
  },
  {
    id: 'jee_advanced_2', name: 'JEE Advanced, Paper 2 (2026)', minutes: 180, passing: 63,
    subjects: same(MPC, [part('MCQ', 4, 3, 1), part('MULTI', 5, 4, 1), part('NUMERICAL', 5, 4, 0), part('NUMERICAL', 4, 2, 0)]),
    note: 'The pattern changes every year. This is the 2026 paper. Set the four numericals of each subject that share a passage to 2 marks.',
  },
  { id: 'neet', name: 'NEET', minutes: 180, passing: 213, subjects: same(['Physics', 'Chemistry', 'Botany', 'Zoology'], [part('MCQ', 45, 4, 1)]) },
  eapcet('ap_eapcet_eng', 'AP EAPCET, Engineering', ENGINEERING),
  eapcet('tg_eapcet_eng', 'TG EAPCET, Engineering', ENGINEERING),
  eapcet('ap_eapcet_agri', 'AP EAPCET, Agriculture and Pharmacy', AGRICULTURE),
  eapcet('tg_eapcet_agri', 'TG EAPCET, Agriculture and Pharmacy', AGRICULTURE),
];

export const getFormat = (id: string | null | undefined): ExamFormat | undefined => EXAM_FORMATS.find((f) => f.id === id);

const allParts = (f: ExamFormat) => f.subjects.flatMap((s) => s.parts);
export const formatQuestions = (f: ExamFormat) => allParts(f).reduce((n, p) => n + p.count, 0);
export const formatTotal = (f: ExamFormat) => allParts(f).reduce((n, p) => n + p.count * p.marks, 0);

/** What exams.marking stores: allowed [marks, negative] pairs for each type, the usual one first. */
export function formatMarking(f: ExamFormat): Record<string, [number, number][]> {
  const out: Record<string, [number, number][]> = {};
  for (const p of allParts(f)) {
    const list = (out[p.type] ??= []);
    if (!list.some(([m, n]) => m === p.marks && n === p.negative)) list.push([p.marks, p.negative]);
  }
  return out;
}

export interface FormatRow { subject: string; type: QuestionType; marks: number; need: number; have: number }
export interface CheckedQuestion { section_name?: string | null; question_type?: string | null; marks?: number | null }

const sameSubject = (a: string, b: string) => {
  const key = (s: string) => s.trim().toLowerCase().replace(/^math(s|ematics)?\b.*/, 'mathematics');
  return key(a) === key(b);
};

/** Compares an exam's questions with its format. `other` = questions that fit no line (wrong section, type or marks). */
export function checkFormat(f: ExamFormat, questions: CheckedQuestion[]): { rows: FormatRow[]; other: number; complete: boolean } {
  const rows = f.subjects.flatMap((s) => s.parts.map((p): FormatRow => ({ subject: s.name, type: p.type, marks: p.marks, need: p.count, have: 0 })));
  let other = 0;
  for (const q of questions) {
    const row = rows.find((r) => sameSubject(r.subject, q.section_name || '') && r.type === (q.question_type || 'MCQ') && r.marks === Number(q.marks));
    if (row) row.have++;
    else other++;
  }
  return { rows, other, complete: other === 0 && rows.every((r) => r.have === r.need) };
}

/** Marking rules shown to students, taken from the questions themselves. */
export function markingLines(
  questions: { question_type?: string | null; marks: number; negative_marks?: number | null }[],
  exam: { negative_marking?: boolean | null; negative_mark_value?: number | null },
): string[] {
  const seen = new Set<string>();
  for (const q of questions) {
    const type = (q.question_type || 'MCQ') as QuestionType;
    const negative = exam.negative_marking ? Number(q.negative_marks ?? exam.negative_mark_value ?? 1) : 0;
    const minus = negative > 0 ? `-${negative} for a wrong answer` : 'no negative marks';
    const partial = type === 'MULTI' ? ' for choosing all the correct options, +1 for each correct option if you choose only some of them and none that is wrong' : '';
    seen.add(`${TYPE_NAMES[type] ?? type}: +${q.marks}${partial}, ${minus}.`);
  }
  return [...seen];
}
