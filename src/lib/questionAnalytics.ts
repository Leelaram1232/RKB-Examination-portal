/**
 * Post-exam item analysis (classical test theory), pure and unit-tested.
 *
 *  - difficulty (p): share of ALL candidates who answered correctly
 *  - discrimination (D): p(top 27%) - p(bottom 27%) by total score
 *  - option distribution: how many chose each option, overall and in the top group
 *
 * Flags (for the admin to double-check BEFORE publishing results):
 *  - key_suspect: top scorers chose a different option more often than the key, or D < 0
 *  - too_hard / too_easy / weak_discrimination
 */

import { studentAnswer } from '../../supabase/functions/_shared/scoring.ts';

export interface AQuestion {
  id: string;
  question_number: number;
  section_name?: string | null;
  question_type?: string | null;
  correct_option?: string | null;
  correct_answer?: string | null;
}
export interface AAnswer {
  session_id: string;
  question_id: string;
  selected_option?: string | null;
  text_answer?: string | null;
}
export interface AResult {
  session_id: string;
  obtained_marks: number;
}

export type Flag = 'key_suspect' | 'too_hard' | 'too_easy' | 'weak_discrimination';

export interface ItemStats {
  question_id: string;
  question_number: number;
  section_name: string;
  key: string | null;
  attempted: number;
  correct: number;
  difficulty: number; // 0..1 (share correct of all candidates)
  attempt_rate: number;
  discrimination: number; // -1..1
  options: Record<string, { all: number; top: number }>;
  top_choice: string | null;
  flags: Flag[];
}

const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

export function analyzeItems(
  questions: AQuestion[],
  answers: AAnswer[],
  results: AResult[],
  isCorrect: (q: AQuestion, a: AAnswer | undefined) => boolean,
): { items: ItemStats[]; candidates: number } {
  const n = results.length;
  const sorted = [...results].sort((a, b) => b.obtained_marks - a.obtained_marks);
  const g = Math.max(1, Math.round(n * 0.27));
  const top = new Set(sorted.slice(0, g).map((r) => r.session_id));
  const bottom = new Set(sorted.slice(-g).map((r) => r.session_id));
  const sessions = new Set(results.map((r) => r.session_id));

  const byQ = new Map<string, Map<string, AAnswer>>();
  for (const a of answers) {
    if (!sessions.has(a.session_id)) continue;
    if (!byQ.has(a.question_id)) byQ.set(a.question_id, new Map());
    byQ.get(a.question_id)!.set(a.session_id, a);
  }

  const items = questions.map((q) => {
    const qa = byQ.get(q.id) || new Map<string, AAnswer>();
    // Numerical and multiple-correct answers are saved as text and have no single "chosen option" to compare.
    const isMulti = q.question_type === 'MULTI';
    const isNum = isMulti || (q.question_type || 'MCQ') === 'NUMERICAL';
    const key = isNum ? (q.correct_answer || q.correct_option || null) : (q.correct_option || null);
    let attempted = 0, correct = 0, topCorrect = 0, bottomCorrect = 0;
    const options: Record<string, { all: number; top: number }> = {};

    for (const sid of sessions) {
      const a = qa.get(sid);
      const given = a ? studentAnswer(q, a) : '', responded = !!given;
      if (responded) {
        attempted++;
        if (!isNum && given.length === 1) { // two circles on a paper sheet are no single option
          const k = given;
          options[k] ??= { all: 0, top: 0 };
          options[k].all++;
          if (top.has(sid)) options[k].top++;
        }
      }
      const ok = responded && isCorrect(q, a);
      if (ok) {
        correct++;
        if (top.has(sid)) topCorrect++;
        if (bottom.has(sid)) bottomCorrect++;
      }
    }

    const difficulty = n ? correct / n : 0;
    const discrimination = n >= 4 ? topCorrect / top.size - bottomCorrect / bottom.size : 0;
    const topChoice = Object.entries(options).sort((a, b) => b[1].top - a[1].top || b[1].all - a[1].all)[0]?.[0] ?? null;

    const flags: Flag[] = [];
    const keyTop = key && options[key] ? options[key].top : 0;
    if (n >= 4 && !isNum && topChoice && key && topChoice !== key && (options[topChoice]?.top ?? 0) > keyTop) flags.push('key_suspect');
    else if (n >= 4 && discrimination < 0) flags.push('key_suspect');
    if (n >= 4 && difficulty < 0.15) flags.push('too_hard');
    if (n >= 4 && difficulty > 0.95) flags.push('too_easy');
    if (n >= 10 && discrimination >= 0 && discrimination < 0.15 && !flags.includes('too_easy')) flags.push('weak_discrimination');

    return {
      question_id: q.id,
      question_number: q.question_number,
      section_name: q.section_name || 'General',
      key,
      attempted,
      correct,
      difficulty: round(difficulty),
      attempt_rate: round(n ? attempted / n : 0),
      discrimination: round(discrimination),
      options,
      top_choice: topChoice,
      flags,
    } satisfies ItemStats;
  });

  return { items, candidates: n };
}

/** Score histogram with fixed-width bins (for the distribution chart). */
export function scoreHistogram(scores: number[], maxScore: number, bins = 10) {
  const width = Math.max(1, Math.ceil((maxScore || Math.max(1, ...scores)) / bins));
  const out = Array.from({ length: bins }, (_, i) => ({ range: `${i * width}-${(i + 1) * width - (i === bins - 1 ? 0 : 1)}`, count: 0 }));
  for (const s of scores) out[Math.min(bins - 1, Math.max(0, Math.floor(s / width)))].count++;
  return out;
}
