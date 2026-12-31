/**
 * Single source of truth for exam scoring.
 * Used by submit-exam, recalculate-result (and anything else that scores),
 * so a recalculation can never produce a different score than the original submission.
 *
 * Defaults match the admin exam form: +4 per correct, -1 per wrong (when negative marking is on).
 */

export interface ScoringExam {
  total_marks?: number | null;
  passing_marks?: number | null;
  negative_marking?: boolean | null;
  negative_mark_value?: number | null;
  marks_per_question?: number | null;
  marks_per_wrong?: number | null;
}

export interface ScoringQuestion {
  id: string;
  correct_option?: string | null;
  correct_answer?: string | null;
  marks?: number | null;
  section_name?: string | null;
  question_type?: string | null;
  /** Set by the exam format; null = the exam's own value. Nothing is deducted when the exam's negative marking is off. */
  negative_marks?: number | null;
}

export interface ScoringAnswer {
  question_id: string;
  selected_option?: string | null;
  text_answer?: string | null;
}

export interface SectionScore {
  correct: number;
  wrong: number;
  unanswered: number;
  marks: number;
  total_marks: number;
  total_questions: number;
}

/** 'partial' = some, but not all, of the correct options and nothing wrong. It is counted with the correct answers. */
export type AnswerStatus = 'correct' | 'partial' | 'wrong' | 'unanswered';

export interface ScoreResult {
  correct_count: number;
  wrong_count: number;
  unanswered_count: number;
  obtained_marks: number;
  total_marks: number;
  is_pass: boolean;
  section_wise_scores: Record<string, SectionScore>;
  per_question: Array<{ question_id: string; status: AnswerStatus; marks: number }>;
}

const DEFAULT_MARKS = 4;
const DEFAULT_NEGATIVE = 1;
const EPS = 1e-6;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Parses "2.5", ".5", "1,000", "-3", "+4", "1/2", "2.50" → number; otherwise null. */
export function parseNumber(raw: string): number | null {
  const s = raw.trim().replace(/\s+/g, '').replace(/,(?=\d{3}(\D|$))/g, '');
  if (!s) return null;
  const frac = s.match(/^([+-]?\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/);
  if (frac) {
    const d = Number(frac[2]);
    return d === 0 ? null : Number(frac[1]) / d;
  }
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const normText = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Numerical answer check. The admin's correct answer may contain:
 *   - a number:              "2.5"      (matches 2.5, 2.50, 5/2, .25e1)
 *   - a range (inclusive):   "2.4 to 2.6"  or  "2.4..2.6"
 *   - alternatives:          "2 | 3"   or  "2 or 3"
 *   - non-numeric text:      compared case/space-insensitively
 */
export function isNumericalCorrect(student: string | null | undefined, correctSpec: string | null | undefined): boolean {
  if (student == null || correctSpec == null) return false;
  const st = String(student);
  if (!st.trim()) return false;
  const sn = parseNumber(st);

  const alternatives = String(correctSpec).split(/\s*\|\s*|\s+or\s+/i).filter((a) => a.trim());
  for (const alt of alternatives) {
    const range = alt.match(/^\s*(.+?)\s*(?:\.\.|\bto\b)\s*(.+?)\s*$/i);
    if (range) {
      const lo = parseNumber(range[1]);
      const hi = parseNumber(range[2]);
      if (lo != null && hi != null && sn != null) {
        if (sn >= Math.min(lo, hi) - EPS && sn <= Math.max(lo, hi) + EPS) return true;
        continue;
      }
    }
    const cn = parseNumber(alt);
    if (cn != null && sn != null) {
      if (Math.abs(cn - sn) <= EPS * Math.max(1, Math.abs(cn))) return true;
      continue;
    }
    if (normText(alt) === normText(st)) return true;
  }
  return false;
}

/** "A,C", "ac", "(A) (C)" -> "AC". Used for questions with more than one correct option. */
export function optionLetters(v: string | null | undefined): string {
  // Whole words made of A to D only, so the "and" in "A and C" does not count as A and D.
  const words = String(v ?? '').toUpperCase().match(/\b[A-D]{1,4}\b/g) || [];
  return [...new Set(words.join(''))].sort().join('');
}

/** The answer key as text, for any question type. */
export function answerKey(q: Omit<ScoringQuestion, 'id'>): string | null {
  const type = q.question_type || 'MCQ';
  if (type === 'NUMERICAL') return q.correct_answer || q.correct_option || null;
  if (type === 'MULTI') return optionLetters(q.correct_answer || q.correct_option).split('').join(', ') || null;
  return q.correct_option || null;
}

/** What the student answered, as text. Multiple-correct answers are stored in text_answer, like numerical ones. */
export function studentAnswer(q: { question_type?: string | null }, a: Omit<ScoringAnswer, 'question_id'> | undefined): string {
  const type = q.question_type || 'MCQ';
  if (type === 'NUMERICAL') return String(a?.text_answer ?? '').trim();
  if (type === 'MULTI') return optionLetters(a?.text_answer).split('').join(', ');
  const one = String(a?.selected_option ?? '').trim().toUpperCase();
  if (one) return one;
  // Two circles filled on an OMR sheet, saved as "A,C": answered, and wrong.
  const two = String(a?.text_answer ?? '').trim();
  return /^[A-D](,[A-D])+$/.test(two) ? two.split(',').join(', ') : '';
}

/**
 * Judges one answer. `chosen` is only for 'partial': how many correct options were chosen, which is also the marks
 * earned (JEE Advanced: +3 for three of four, +2 for two, +1 for one).
 */
export function judgeAnswer(q: Omit<ScoringQuestion, 'id'>, a: Omit<ScoringAnswer, 'question_id'> | undefined): { status: AnswerStatus; chosen: number } {
  const given = studentAnswer(q, a);
  if (!given) return { status: 'unanswered', chosen: 0 };
  const type = q.question_type || 'MCQ';
  if (type === 'NUMERICAL') return { status: isNumericalCorrect(given, answerKey(q)) ? 'correct' : 'wrong', chosen: 0 };
  if (type === 'MULTI') {
    const key = optionLetters(answerKey(q));
    const picked = optionLetters(given);
    if (picked === key) return { status: 'correct', chosen: picked.length };
    return [...picked].every((l) => key.includes(l)) ? { status: 'partial', chosen: picked.length } : { status: 'wrong', chosen: 0 };
  }
  return { status: given === (q.correct_option ?? '').toString().trim().toUpperCase() ? 'correct' : 'wrong', chosen: 0 };
}

export function scoreExam(exam: ScoringExam, questions: ScoringQuestion[], answers: ScoringAnswer[]): ScoreResult {
  const defaultMarks = Number(exam.marks_per_question) > 0 ? Number(exam.marks_per_question) : DEFAULT_MARKS;
  const negativeOn = !!exam.negative_marking;
  const wrongValue = exam.marks_per_wrong ?? exam.negative_mark_value;
  const negative = negativeOn ? (Number(wrongValue) >= 0 && wrongValue != null ? Number(wrongValue) : DEFAULT_NEGATIVE) : 0;

  const byQ = new Map(answers.map((a) => [a.question_id, a]));
  const sections: Record<string, SectionScore> = {};
  const per_question: ScoreResult['per_question'] = [];
  let correct = 0, wrong = 0, unanswered = 0, obtained = 0, totalPossible = 0;

  for (const q of questions) {
    const section = q.section_name || 'General';
    const marks = Number(q.marks) > 0 ? Number(q.marks) : defaultMarks;
    const s = (sections[section] ??= { correct: 0, wrong: 0, unanswered: 0, marks: 0, total_marks: 0, total_questions: 0 });
    s.total_marks += marks;
    s.total_questions += 1;
    totalPossible += marks;

    const { status, chosen } = judgeAnswer(q, byQ.get(q.id));
    const minus = negativeOn && q.negative_marks != null ? Math.max(0, Number(q.negative_marks) || 0) : negative;

    if (status === 'unanswered') {
      unanswered++; s.unanswered++;
      per_question.push({ question_id: q.id, status: 'unanswered', marks: 0 });
    } else if (status !== 'wrong') {
      const earned = status === 'partial' ? Math.min(chosen, Math.max(0, marks - 1)) : marks;
      correct++; s.correct++; s.marks += earned; obtained += earned;
      per_question.push({ question_id: q.id, status, marks: earned });
    } else {
      wrong++; s.wrong++; s.marks -= minus; obtained -= minus;
      per_question.push({ question_id: q.id, status: 'wrong', marks: minus ? -minus : 0 });
    }
  }

  // Section marks are reported as earned (may be negative) so they always add up to the raw total.
  // The overall total is floored at 0 (existing portal behaviour).
  for (const k of Object.keys(sections)) sections[k].marks = round2(sections[k].marks);
  const obtained_marks = Math.max(0, round2(obtained));
  const total_marks = Number(exam.total_marks) > 0 ? Number(exam.total_marks) : totalPossible;

  return {
    correct_count: correct,
    wrong_count: wrong,
    unanswered_count: unanswered,
    obtained_marks,
    total_marks,
    is_pass: obtained_marks >= (Number(exam.passing_marks) || 0),
    section_wise_scores: sections,
    per_question,
  };
}

// ---------------------------------------------------------------- ranking

export type TieBreak = 'maths_then_wrong' | 'fewer_wrong' | 'none';

export interface RankInput {
  id: string;
  obtained_marks: number | null;
  wrong_count: number | null;
  section_wise_scores?: unknown;
}

function sectionMarks(scores: unknown, name: string): number {
  if (!scores || typeof scores !== 'object') return 0;
  const key = Object.keys(scores as object).find((k) => k.trim().toLowerCase() === name);
  const v = key ? (scores as Record<string, { marks?: number }>)[key]?.marks : 0;
  return Number(v) || 0;
}

/**
 * Standard competition ranking ("1, 2, 2, 4"). Students who are equal on marks
 * AND every configured tie-breaker share a rank. Submission time is never used.
 */
export function computeRanks(rows: RankInput[], tieBreak: TieBreak = 'maths_then_wrong') {
  const keyOf = (r: RankInput): number[] => {
    const k = [Number(r.obtained_marks) || 0];
    if (tieBreak === 'maths_then_wrong') k.push(sectionMarks(r.section_wise_scores, 'mathematics'), -(Number(r.wrong_count) || 0));
    if (tieBreak === 'fewer_wrong') k.push(-(Number(r.wrong_count) || 0));
    return k;
  };
  const keyed = rows.map((r) => ({ r, k: keyOf(r) }));
  keyed.sort((a, b) => {
    for (let i = 0; i < a.k.length; i++) if (a.k[i] !== b.k[i]) return b.k[i] - a.k[i];
    return 0;
  });
  const out: Array<{ id: string; rank: number; percentile: number }> = [];
  const n = keyed.length;
  let rank = 0;
  keyed.forEach((item, i) => {
    const same = i > 0 && item.k.every((v, j) => v === keyed[i - 1].k[j]);
    if (!same) rank = i + 1;
    // percentile: share of candidates strictly below this one
    out.push({ id: item.r.id, rank, percentile: 0 });
  });
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && out[j + 1].rank === out[i].rank) j++;
    const below = n - (j + 1);
    for (let k = i; k <= j; k++) out[k].percentile = n > 1 ? round2((below / (n - 1)) * 100) : 100;
    i = j + 1;
  }
  return out;
}

export function normalizeTieBreak(v: unknown): TieBreak {
  return v === 'fewer_wrong' || v === 'none' ? v : 'maths_then_wrong';
}
