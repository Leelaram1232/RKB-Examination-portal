import { optionLetters, parseNumber } from '../../supabase/functions/_shared/scoring';

interface Checked {
  type?: string | null;
  text?: string | null;
  options: (string | null | undefined)[];
  /** Letters (A to D) of the options that are pictures. */
  pictures?: string[];
  /** "B", "A,C" or a number. */
  key?: string | null;
}

/** Mistakes that need no AI to find: missing text, options or answer, and options that are the same. */
export function questionProblems(q: Checked): string[] {
  const out: string[] = [];
  const key = String(q.key ?? '').trim();
  if (!String(q.text ?? '').trim()) out.push('No question text');
  if ([q.text, ...q.options].some((t) => t?.includes('[?]'))) out.push('A part marked [?] could not be read');
  if (q.type === 'NUMERICAL' || q.type === 'FILL_BLANK') {
    if (!key) out.push('No answer');
    else if (q.type === 'NUMERICAL' && !/\||\bto\b/i.test(key) && parseNumber(key) === null) out.push(`The answer "${key}" is not a number`);
    return out;
  }
  const filled = 'ABCD'.split('').map((l, i) => String(q.options[i] ?? '').trim() || (q.pictures?.includes(l) ? `picture ${l}` : ''));
  const empty = 'ABCD'.split('').filter((_, i) => !filled[i]);
  if (empty.length) out.push(`Option ${empty.join(', ')} is empty`);
  const same = filled.map((o) => o.replace(/\s+/g, '')).filter(Boolean);
  if (new Set(same).size !== same.length) out.push('Two options are the same');
  const letters = optionLetters(key);
  if (!letters) out.push('No correct option chosen');
  else if (q.type !== 'MULTI' && letters.length > 1) out.push('More than one correct option in a single correct question');
  return out;
}
