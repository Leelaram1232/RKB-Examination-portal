import { answerKey } from '../../supabase/functions/_shared/scoring.ts';

/** What the admin chooses in the popup. It is kept in the page's address; anything not there is off. */
export interface PaperOptions {
  /** A last page with all answers. */
  key: boolean;
  /** The correct option is marked in each question. */
  answers: boolean;
  columns: 1 | 2;
  large: boolean;
  /** An empty page for rough work. */
  rough: boolean;
  /** The instructions typed for this exam. */
  notes: boolean;
  /** The second language, where a question has one. */
  second: boolean;
}

export const readOptions = (p: URLSearchParams): PaperOptions => ({
  key: p.get('key') === '1',
  answers: p.get('answers') === '1',
  columns: p.get('columns') === '1' ? 1 : 2,
  large: p.get('large') === '1',
  rough: p.get('rough') === '1',
  notes: p.get('notes') === '1',
  second: p.get('second') === '1',
});

export const writeOptions = (o: PaperOptions) =>
  new URLSearchParams(Object.entries(o).filter(([k, v]) => (k === 'columns' ? v === 1 : v)).map(([k]) => [k, '1'])).toString();

export const forTeachers = (o: PaperOptions) => o.key || o.answers;

export interface PaperQuestion {
  id: string;
  question_text: string;
  section_name: string | null;
  question_type?: string | null;
  marks: number;
  negative_marks?: number | null;
  option_a: string | null;
  option_b: string | null;
  option_c: string | null;
  option_d: string | null;
  correct_option?: string | null;
  correct_answer?: string | null;
  image_url?: string | null;
  question_text_alt?: string | null;
  option_a_alt?: string | null;
  option_b_alt?: string | null;
  option_c_alt?: string | null;
  option_d_alt?: string | null;
}

export interface PaperSection<Q> { name: string; from: number; to: number; marks: number; questions: (Q & { no: number })[] }

/** The questions subject by subject, numbered from 1. The paper and its key use the same numbers. */
export function paperSections<Q extends { section_name: string | null; marks: number }>(questions: Q[]): PaperSection<Q>[] {
  const bySection = new Map<string, Q[]>();
  for (const q of questions) {
    const name = q.section_name?.trim() || 'Questions';
    bySection.set(name, [...(bySection.get(name) ?? []), q]);
  }
  let no = 0;
  return [...bySection].map(([name, list]) => {
    const from = no + 1, numbered = list.map((q) => ({ ...q, no: ++no }));
    return { name, from, to: no, marks: list.reduce((sum, q) => sum + Number(q.marks || 0), 0), questions: numbered };
  });
}

/** The answer as it is printed, or null when none is saved. */
export const printedAnswer = (q: PaperQuestion) => answerKey(q)?.trim() || null;

const MATH = /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$[\s\S]+?\$|\\\([\s\S]+?\\\)/g;
const NEW_LINE_BEFORE = /^(\(?([A-Za-z]|[ivxIVX]{1,4}|\d{1,2})[).:]\s|(list|column|statement|assertion|reason|note|given)\b|[-•*]\s)/i;

const OWN_LINE = /^(\$\$|\\\[)/;

/**
 * The lines of a question. Lists and statements keep their own lines; a line that only ended because the page it was read
 * from ended there is joined again. Very long text is cut between sentences, so it can go on in the next column.
 */
export function textLines(text: string): string[] {
  // Only \r\n is a line end here: a lone \r is what is left of a formula such as \right.
  const raw = text.replace(/\r\n/g, '\n').replace(MATH, (m) => {
    const one = m.replace(/\n/g, ' ');
    return /^(\$\$|\\\[)/.test(m) ? `\n${one}\n` : one; // a formula that has its own line anyway
  }).split('\n').map((l) => l.trim()).filter(Boolean);
  const lines: string[] = [];
  for (const line of raw) {
    const before = lines[lines.length - 1];
    if (before === undefined || OWN_LINE.test(line) || OWN_LINE.test(before) || NEW_LINE_BEFORE.test(line) || /[.:;?]$/.test(before) || before.length < 50) lines.push(line);
    else lines[lines.length - 1] = `${before} ${line}`;
  }
  return lines.flatMap((line) => {
    if (line.length < 1000) return [line];
    const kept: string[] = [], hidden = line.replace(MATH, (m) => `\u0000${kept.push(m) - 1}\u0000`), out = [''];
    for (const sentence of hidden.split(/(?<=[.?!])\s+/)) {
      if (out[out.length - 1].length + sentence.length > 800 && out[out.length - 1]) out.push(sentence);
      else out[out.length - 1] = `${out[out.length - 1]} ${sentence}`.trim();
    }
    // eslint-disable-next-line no-control-regex -- the marks put in just above
    return out.map((l) => l.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[+i]));
  });
}

/** "List-I ... List-II ..." as two lists that can stand side by side. Null when the text is not like that. */
export function twoLists(lines: string[]): { before: string[]; left: string[]; right: string[]; after: string[] } | null {
  const one = lines.findIndex((l) => /^(list|column)\s*[-–—]?\s*(I|1|A)\b/i.test(l) && l.length < 80);
  const two = lines.findIndex((l, i) => i > one && /^(list|column)\s*[-–—]?\s*(II|2|B)\b/i.test(l) && l.length < 80);
  if (one < 0 || two < one + 3) return null;
  const entry = /^\(?([A-Za-z]|[ivx]{1,4}|\d)[).:]\s/i;
  let end = two + 1;
  while (end < lines.length && entry.test(lines[end])) end++;
  if (end < two + 3 || !lines.slice(one + 1, two).every((l) => entry.test(l))) return null;
  return { before: lines.slice(0, one), left: lines.slice(one, two), right: lines.slice(two, end), after: lines.slice(end) };
}

export interface Block { id: string; h: number; /** Blocks of one group stay together. */ group?: string; /** Never the last thing in a column. */ withNext?: boolean }

/** Puts the blocks into columns. `heights` tells how much fits into column 0, 1, 2... */
function fill(blocks: Block[], heights: (column: number) => number): { columns: string[][]; cut: number } {
  // Things that must stay together: the parts of a question, and a heading with what follows it.
  const units: Block[][] = [];
  blocks.forEach((b, i) => {
    const before = blocks[i - 1];
    if (before && (before.withNext || (b.group && b.group === before.group))) units[units.length - 1].push(b);
    else units.push([b]);
  });
  const columns: string[][] = [[]];
  let left = heights(0), cut = 0;
  const next = () => { columns.push([]); left = heights(columns.length - 1); };
  const put = (list: Block[]) => { for (const b of list) { columns[columns.length - 1].push(b.id); left -= b.h; } };
  const size = (list: Block[]) => list.reduce((sum, b) => sum + b.h, 0);
  for (const unit of units) {
    const need = size(unit);
    if (need > left && need <= Math.max(heights(columns.length), heights(columns.length + 1))) {
      next();
      if (need > left) next(); // the rest of the first page can be shorter than the unit
      put(unit);
    } else if (need <= left) put(unit);
    else {
      // Longer than a whole column: it goes on in the next one, part by part.
      cut++;
      for (let i = 0; i < unit.length; i++) {
        const part = [unit[i]];
        while (part[part.length - 1].withNext && i + 1 < unit.length) part.push(unit[++i]);
        if (size(part) > left && columns[columns.length - 1].length) next();
        put(part);
      }
    }
  }
  return { columns, cut };
}

/** Pages of columns with the ids of their blocks. `first` is the height that is left on the first page. The last page is evened out. */
export function paginate(blocks: Block[], { columns, height, first = height }: { columns: number; height: number; first?: number }): string[][][] {
  if (!blocks.length) return [];
  const all = fill(blocks, (c) => (c < columns ? first : height)).columns;
  const pages: string[][][] = [];
  for (let i = 0; i < all.length; i += columns) pages.push(all.slice(i, i + columns));
  const last = pages.length - 1, room = last === 0 ? first : height;
  if (columns > 1) {
    const ids = new Set(pages[last].flat()), rest = blocks.filter((b) => ids.has(b.id)), { cut } = fill(rest, () => room);
    let low = rest.reduce((sum, b) => sum + b.h, 0) / columns, high = room;
    for (let i = 0; i < 12 && low < high; i++) {
      const middle = (low + high) / 2, tried = fill(rest, () => middle);
      const tall = tried.columns.some((c) => c.reduce((sum, id) => sum + rest.find((b) => b.id === id)!.h, 0) > middle + 0.5);
      if (tried.columns.length <= columns && tried.cut <= cut && !tall) { pages[last] = tried.columns; high = middle; } else low = middle;
    }
    while (pages[last].length < columns) pages[last].push([]);
  }
  return pages;
}
