import type { Candidate } from '@/lib/aiQuestions';
import { numbersNamed } from '../../supabase/functions/_shared/chat';

/** Is a question from the AI a changed one from the list, or a new one? The AI does not always say so itself. */

type Text = Pick<Candidate, 'questionText' | 'optionA' | 'optionB' | 'optionC' | 'optionD'>;
const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}]+|\d+(?:\.\d+)?/gu) ?? []);
const plain = (s?: string | null) => String(s ?? '').toLowerCase().replace(/[\s$\\{}().,]/g, '');
const options = (q: Text) => [q.optionA, q.optionB, q.optionC, q.optionD].map(plain).filter(Boolean);

/** 0 = nothing in common, 1 = the same words and numbers. */
export function likeness(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  const both = [...x].filter((w) => y.has(w)).length;
  return both / (x.size + y.size - both);
}

const NEW = /\b(write|create|generate|add|new|more|another|similar|extra|prepare|set)\b|\b(give|make|need|want)\b[^.]{0,20}\b\d+\s+(?:\w+\s+){0,3}(?:questions?|mcqs?|problems?)\b/i;
const EDIT = /\b(change|edit|correct|fix|replace|rewrite|update|modify|improve|solve|answer|harder|easier|simpler|tougher|translate|shorten|reword|options?|make (?:it|this|that|them))\b/i;

/** Numbers of the list the teacher names: "question 5", "Q12", "5th question". */
export const listNumbers = (text: string) => [...new Set([...numbersNamed(text), ...[...text.matchAll(/\b(\d{1,3})(?:st|nd|rd|th)\s+(?:question|q)\b/gi)].map((m) => Number(m[1]))])];

/** The message is about questions that are already in the list, so nothing may be added. */
export function isEdit(message: string): boolean {
  if (NEW.test(message)) return false;
  return listNumbers(message).length > 0 || (message.length < 200 && EDIT.test(message));
}

/**
 * For each question of the AI: the place (from 0) of the list question it changes, 'new', or 'unclear' when the teacher
 * asked for a change but it fits none. `said` is what the AI itself wrote (from 1).
 */
export function placesFor(made: (Text & { said: number | null })[], list: Text[], message: string): (number | 'new' | 'unclear')[] {
  const edit = list.length > 0 && isEdit(message);
  const taken = new Set(made.flatMap((q) => (q.said ? [q.said - 1] : [])));
  const named = listNumbers(message).map((n) => n - 1).filter((i) => i < list.length);
  return made.map((q) => {
    if (q.said) return q.said - 1;
    let best = -1, high = 0;
    list.forEach((old, i) => {
      const l = taken.has(i) ? 0 : likeness(q.questionText, old.questionText) + (named.includes(i) ? 0.3 : 0);
      if (l > high) { high = l; best = i; }
    });
    // "Write 5 similar ones" gives questions that look alike, so only a real copy is taken for the same question.
    if (high < (edit ? 0.5 : 0.95) || (!edit && !sameQuestion(q, list[best]))) best = edit ? named.find((i) => !taken.has(i)) ?? -1 : -1;
    if (best < 0) return edit ? 'unclear' : 'new';
    taken.add(best);
    return best;
  });
}

function sameQuestion(a: Text, b: Text): boolean {
  if (likeness(a.questionText, b.questionText) < 0.85) return false;
  const x = options(a), y = options(b);
  return !x.length || !y.length || x.filter((o) => y.includes(o)).length >= Math.min(3, x.length, y.length);
}

const LETTERS = ['A', 'B', 'C', 'D'] as const;
/** The changed question in the place of the old one: pictures, file name and the order of the options stay. */
export function changed(old: Candidate, made: Candidate): Candidate {
  const next: Candidate = {
    ...made, from: old.from, questionNumber: old.questionNumber,
    imageUrl: old.imageUrl ?? made.imageUrl, figureFailed: made.figureFailed && !old.imageUrl,
    optionAImage: old.optionAImage, optionBImage: old.optionBImage, optionCImage: old.optionCImage, optionDImage: old.optionDImage,
  };
  const before = LETTERS.map((l) => plain(old[`option${l}`])), after = LETTERS.map((l) => plain(made[`option${l}`]));
  if (before.every(Boolean) && new Set(before).size === 4 && before.every((o) => after.includes(o))) {
    const to = (l: string) => LETTERS[before.indexOf(after[LETTERS.indexOf(l as 'A')])] ?? l;
    LETTERS.forEach((l) => { next[`option${l}`] = old[`option${l}`]; });
    next.correctOption = made.correctOption ? to(made.correctOption) : made.correctOption;
    if (made.questionType === 'MULTI' && made.correctAnswer) next.correctAnswer = made.correctAnswer.replace(/[A-D]/g, to).split(/[^A-D]*/).filter(Boolean).sort().join(',');
  }
  return next;
}

/** Copies of the same question: the place of the first one, and of its newest copy. */
export function copies(list: Candidate[]): { keep: number; copy: number; all: number[] }[] {
  const used = new Set<number>();
  return list.flatMap((q, i) => {
    if (used.has(i)) return [];
    const same = list.map((_, j) => j).filter((j) => j > i && !used.has(j) && sameQuestion(q, list[j]));
    same.forEach((j) => used.add(j));
    if (!same.length) return [];
    // The newest complete one is the edited one. But an answer printed in the paper is better than one an AI filled in.
    const complete = [i, ...same].reverse().filter((j) => list[j].isValid), printed = complete.find((j) => list[j].from && !list[j].writer);
    const newest = complete[0] ?? same[same.length - 1];
    return [{ keep: i, copy: list[newest].from && list[newest].writer && printed !== undefined ? printed : newest, all: same }];
  });
}
