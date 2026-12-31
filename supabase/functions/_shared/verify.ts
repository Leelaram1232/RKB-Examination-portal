import { calculate } from './calc.ts';
import { answerKey, judgeAnswer, optionLetters, parseNumber } from './scoring.ts';

/** How the answers of several AIs become one result. No AI and no database here, so it can be tested. */
export interface Vote { by: string; answer: string | null; confidence: number; note: string }
export interface Verdict { ai_answer: string | null; agrees: boolean | null; confidence: number; note: string; votes: number; same: number; sure: boolean }
type Question = { question_type?: string | null; correct_option?: string | null; correct_answer?: string | null };

const inText = (q: Question) => q.question_type === 'NUMERICAL' || q.question_type === 'MULTI';
const asAnswer = (q: Question, a: string) => (inText(q) ? { text_answer: a } : { selected_option: a });

/** One line of an AI's answer. Its working is calculated again: a wrong sum makes the answer doubtful. */
export function readVote(q: Question, raw: { answer?: unknown; calc?: unknown; confidence?: unknown; note?: unknown } | null | undefined, by: string): Vote {
  let answer = raw?.answer == null ? null : String(raw.answer).replace(/\$/g, '').trim();
  if (answer && q.question_type === 'MULTI') answer = optionLetters(answer).split('').join(',') || null;
  else if (answer && q.question_type !== 'NUMERICAL') answer = answer.toUpperCase().match(/\b[A-D]\b/)?.[0] ?? null;
  let confidence = Math.max(0, Math.min(1, Number(raw?.confidence) || 0)), note = String(raw?.note ?? '').slice(0, 300);
  if (answer && q.question_type === 'NUMERICAL') {
    const said = parseNumber(answer), sum = calculate(raw?.calc);
    if (said !== null && sum !== null && Math.abs(said - sum) > Math.max(0.011, Math.abs(sum) * 0.01)) {
      confidence = Math.min(confidence, 0.4);
      note = `Its working gives ${Number(sum.toPrecision(5))}, not ${answer}. ${note}`.slice(0, 300);
    }
  }
  return { by, answer, confidence: answer ? confidence : 0, note };
}

export const sameAnswer = (q: Question, a: string, b: string) =>
  judgeAnswer({ question_type: q.question_type, correct_option: inText(q) ? null : a, correct_answer: inText(q) ? a : null } as never, asAnswer(q, b) as never).status === 'correct'
  && (q.question_type !== 'NUMERICAL' || parseNumber(a) === null || parseNumber(b) === null || Math.abs(parseNumber(a)! - parseNumber(b)!) <= Math.max(0.011, Math.abs(parseNumber(a)!) * 0.01));

export const agreesWithKey = (q: Question, a: string) => (answerKey(q as never) == null ? null : judgeAnswer(q as never, asAnswer(q, a) as never).status === 'correct');

/** The key and one sure AI are two sources already. Everything else is asked again. */
export const settled = (q: Question, votes: Vote[]) => {
  const good = votes.filter((v) => v.answer);
  if (good.length === 1) return agreesWithKey(q, good[0].answer!) === true && good[0].confidence >= 0.75;
  return good.length > 1 && good.some((a, i) => good.some((b, k) => k !== i && sameAnswer(q, a.answer!, b.answer!)));
};

export function verdict(q: Question, votes: Vote[]): Verdict {
  const good = votes.filter((v) => v.answer);
  if (!good.length) return { ai_answer: null, agrees: null, confidence: 0, note: votes[0]?.note || 'The AI could not solve it', votes: 0, same: 0, sure: false };
  const groups: Vote[][] = [];
  for (const v of good) { const g = groups.find((x) => sameAnswer(q, x[0].answer!, v.answer!)); if (g) g.push(v); else groups.push([v]); }
  const weight = (g: Vote[]) => g.length * 10 + Math.max(...g.map((v) => v.confidence));
  const best = groups.sort((a, b) => weight(b) - weight(a))[0], same = best.length;
  const top = [...best].sort((a, b) => b.confidence - a.confidence)[0];
  const others = groups.slice(1).map((g) => g[0].answer).join(' and ');
  const together = new Set(best.map((v) => v.by)).size > 1 ? Math.max(0.8, top.confidence) : good.length > 1 ? Math.min(0.5, top.confidence) : top.confidence;
  return {
    ai_answer: top.answer, agrees: agreesWithKey(q, top.answer!), confidence: Math.round(together * 100) / 100,
    note: [others && `Another AI got ${others}.`, top.note].filter(Boolean).join(' '), votes: good.length, same,
    // The same AI twice makes the same mistake twice, so two different ones have to agree.
    sure: new Set(best.map((v) => v.by)).size > 1 && best.every((v) => v.confidence >= 0.5) && !/no correct option|ambiguous|missing/i.test(top.note),
  };
}
