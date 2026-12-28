import type { QuestionType } from '../../supabase/functions/_shared/examFormats';

/** Finds questions that are in an exam more than once: exactly the same one, or one very much like it. */
export interface Compared { text: string; options: (string | null | undefined)[]; type?: QuestionType | string | null; picture?: boolean }
export type Repeat = 'same' | 'near';

const clean = (s: string | null | undefined) => String(s ?? '')
  .replace(/\\(?:text|mathrm|mathbf)\s*\{([^{}]*)\}/g, '$1')
  .replace(/\\[,;:! ]|\\(?:left|right|displaystyle|quad|qquad)(?![a-z])/gi, ' ').replace(/\$/g, '')
  .replace(/([\^_])\s*\{\s*(\\[a-z]+|[^\s{}\\])\s*\}/gi, '$1$2').trim();
/** Everything that can change the meaning stays: order, signs, capitals (M and m) and numbers. */
const strict = (s: string | null | undefined) => clean(s).replace(/\s+/g, '').replace(/[.:]+$/, '');
const wordsOf = (s: string) => new Set(s.toLowerCase().match(/\p{L}+/gu) ?? []);

interface Read { text: string; words: Set<string>; options: string[]; picture: boolean }
const read = (q: Compared): Read => {
  const options = q.options.map(strict).filter(Boolean).sort();
  // A choice question without written options has them as pictures.
  const choice = !!q.type && q.type !== 'NUMERICAL' && q.type !== 'FILL_BLANK';
  return { text: strict(q.text), words: wordsOf(clean(q.text)), options, picture: !!q.picture || (choice && options.length < 2) };
};

const alike = (a: Set<string>, b: Set<string>) => {
  if (!a.size || !b.size) return 0;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both / (a.size + b.size - both);
};

function compare(a: Read, b: Read): Repeat | null {
  const picture = a.picture || b.picture; // the difference may be in the picture
  const hasOptions = a.options.length > 1 && b.options.length > 1;
  const shared = a.options.filter((o) => b.options.includes(o)).length;
  if (a.text === b.text && a.options.join('|') === b.options.join('|')) return !picture ? 'same' : hasOptions ? 'near' : null;
  const likeness = alike(a.words, b.words);
  if (hasOptions && shared >= Math.min(3, a.options.length, b.options.length) && likeness >= 0.85) return 'near';
  // "Which of the following is correct?" says nothing by itself.
  return !picture && likeness >= 0.92 && Math.min(a.words.size, b.words.size) >= 9 ? 'near' : null;
}

/** For each new question: the place in `have` of the one it repeats. */
export function repeatsOf(made: Compared[], have: Compared[]): ({ at: number; kind: Repeat } | null)[] {
  const known = have.map(read);
  return made.map((q) => {
    const r = read(q);
    let close: { at: number; kind: Repeat } | null = null;
    for (let at = 0; at < known.length; at++) {
      const kind = compare(r, known[at]);
      if (kind === 'same') return { at, kind };
      if (kind && !close) close = { at, kind };
    }
    return close;
  });
}

/** Groups of questions that repeat each other, the first one of each group in front. */
export function repeatGroups(list: Compared[]): { first: number; others: { at: number; kind: Repeat }[] }[] {
  const all = list.map(read);
  const used = new Set<number>();
  return all.flatMap((q, first) => {
    if (used.has(first)) return [];
    const others: { at: number; kind: Repeat }[] = [];
    for (let at = first + 1; at < all.length; at++) {
      const kind = used.has(at) ? null : compare(q, all[at]);
      if (kind) { others.push({ at, kind }); used.add(at); }
    }
    return others.length ? [{ first, others }] : [];
  });
}
