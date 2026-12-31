import { answerKey, optionLetters } from '../../supabase/functions/_shared/scoring.ts';
import { splitTables, tableText } from '../../supabase/functions/_shared/tables.ts';
import { seededShuffle } from './shuffle.ts';

export type SetLetter = 'A' | 'B' | 'C' | 'D';
export const SETS: SetLetter[] = ['A', 'B', 'C', 'D'];

/** none: sheets without names. all: every approved student. app: those of the RKB app. portal: who registered on this website. */
export type SheetsFor = 'none' | 'all' | 'app' | 'portal' | 'pick' | 'names';
const WHO: SheetsFor[] = ['none', 'all', 'app', 'portal', 'pick', 'names'];

/** What the admin chooses in the popup. It is kept in the page's address; anything not there is off. */
export interface PaperOptions {
  /** In the teacher copy: a last page with all answers. */
  key: boolean;
  /** The correct option is marked in each question. */
  answers: boolean;
  /** The answer and the worked solution below each question. */
  solutions: boolean;
  columns: 1 | 2;
  /** The pages lie on their long side. */
  wide: boolean;
  large: boolean;
  /** An empty page for rough work. */
  rough: boolean;
  /** The instructions typed for this exam. */
  notes: boolean;
  /** The second language, where a question has one. */
  second: boolean;
  /** The sets to make. None: one paper without a letter. */
  sets: SetLetter[];
  /** In sets B, C and D the options change places too. */
  mix: boolean;
  /** A sheet with circles for the answers. */
  omr: boolean;
  /** Whose names are on the OMR sheets. */
  who: SheetsFor;
  /** The registrations that were chosen ("pick"). */
  picked: string[];
  /** Typed names, one on each line, with a number after a comma where there is one ("names"). */
  names: string;
  /** OMR sheets without a name. */
  spare: number;
}

export const readOptions = (p: URLSearchParams): PaperOptions => ({
  key: p.get('key') === '1',
  answers: p.get('answers') === '1',
  solutions: p.get('solutions') === '1',
  columns: p.get('columns') === '1' ? 1 : 2,
  wide: p.get('wide') === '1',
  large: p.get('large') === '1',
  rough: p.get('rough') === '1',
  notes: p.get('notes') === '1',
  second: p.get('second') === '1',
  sets: SETS.filter((s) => p.get('sets')?.includes(s)),
  mix: p.get('mix') === '1',
  omr: p.get('omr') === '1',
  who: WHO.find((w) => w === p.get('who')) ?? 'none',
  picked: p.get('picked')?.split(',').filter(Boolean) ?? [],
  names: p.get('names') ?? '',
  spare: Math.min(200, Math.max(0, Math.floor(Number(p.get('spare') ?? 1)) || 0)),
});

export const writeOptions = (o: PaperOptions) =>
  new URLSearchParams([
    ...Object.entries(o).filter(([k, v]) => (k === 'columns' ? v === 1 : v === true)).map(([k]) => [k, '1']),
    ...(o.sets.length ? [['sets', o.sets.join('')]] : []),
    ...(o.who !== 'none' ? [['who', o.who]] : []),
    ...(o.picked.length ? [['picked', o.picked.join(',')]] : []),
    ...(o.names ? [['names', o.names]] : []),
    ...(o.spare !== 1 ? [['spare', String(o.spare)]] : []),
  ]).toString();

export const forTeachers = (o: PaperOptions) => o.key || o.answers || o.solutions;

/** The files that can be made. "copy": everything that was asked for in one file. */
export type PaperFile = 'copy' | 'paper' | 'solutions' | 'key' | 'omr' | 'omrkey';

/** Every file on its own; the first one is what was asked for. */
export function paperFiles(o: PaperOptions): PaperFile[] {
  const alone: PaperFile[] = o.solutions && !o.key && !o.answers ? ['solutions', 'paper', 'key'] : ['paper', 'solutions', 'key'];
  return [...(o.key || o.answers ? ['copy' as const] : []), ...alone, ...(o.omr ? ['omr' as const, 'omrkey' as const] : [])];
}

/** What goes into one file. The students' paper never has an answer in it, whatever was chosen. */
export function fileOptions(o: PaperOptions, file: PaperFile): PaperOptions {
  if (file === 'copy') return o;
  const teacher = file === 'solutions' || file === 'key';
  return { ...o, key: file === 'key', answers: file === 'solutions', solutions: file === 'solutions', rough: o.rough && !teacher };
}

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
  explanation?: string | null;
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

type Pictures = Partial<Record<SetLetter, string>>;
const LOWER = { A: 'a', B: 'b', C: 'c', D: 'd' } as const;

/** Options such as "Both A and B" or "None of these" only make sense in their own place. */
const FIXED_OPTION = /\b(above|below|both|neither|none|all of|these)\b|\(?\b[A-D]\b\)?\s*(,|&|and|or)\s*\(?\b[A-DR]\b\)?|\b(options?|statements?|assertion|reason)\b|\bA\b.*\bR\b/i;

/** Which saved option stands at A, B, C and D. The same as saved where another order could spoil the question. */
export function optionOrder(q: PaperQuestion & { pictures?: Pictures }, seed: string): SetLetter[] {
  const type = q.question_type || 'MCQ', letters = optionLetters(type === 'NUMERICAL' ? '' : answerKey(q));
  const options = SETS.map((s) => q[`option_${LOWER[s]}`] ?? '');
  if (type === 'NUMERICAL' || options.some((x, i) => !x.trim() && !q.pictures?.[SETS[i]]) || options.some((x) => FIXED_OPTION.test(x)) || /\boptions?\b/i.test(q.question_text)) return SETS;
  if ((answerKey(q) ?? '').trim() && !letters) return SETS; // an answer that cannot be read must not be moved
  return seededShuffle(SETS, `${seed}:${q.id}`);
}

/** The question with its options in another order, and its answer to match. */
export function mixOptions<Q extends PaperQuestion & { pictures?: Pictures }>(q: Q, seed: string): Q {
  const from = optionOrder(q, seed), letters = optionLetters(answerKey(q)), type = q.question_type || 'MCQ', out = { ...q, pictures: {} as Pictures };
  if (from === SETS) return q;
  const put = out as unknown as Record<string, unknown>;
  SETS.forEach((to, i) => {
    put[`option_${LOWER[to]}`] = q[`option_${LOWER[from[i]]}`];
    put[`option_${LOWER[to]}_alt`] = q[`option_${LOWER[from[i]]}_alt`];
    const picture = q.pictures?.[from[i]];
    if (picture) out.pictures[to] = picture;
  });
  if (letters) {
    const now = SETS.filter((_, i) => letters.includes(from[i]));
    if (type === 'MULTI') out.correct_answer = now.join(',');
    else out.correct_option = now.join('');
  }
  return out;
}

/**
 * The questions of one set. Set A is the exam's own order. In the others a question changes places only with questions of
 * the same subject, type and marks, so number 21 is the same kind of question in every set and one OMR sheet fits all.
 * The same set comes out the same every time, as long as the exam's questions do not change.
 */
export function paperSet<Q extends PaperQuestion & { pictures?: Pictures }>(questions: Q[], set: SetLetter | null, mix: boolean, seed: string): Q[] {
  const list = paperSections(questions).flatMap((s) => s.questions.map((q) => questions.find((x) => x.id === q.id)!));
  if (!set || set === 'A') return list;
  const kinds = new Map<string, number[]>();
  list.forEach((q, i) => {
    const kind = JSON.stringify([q.section_name?.trim(), q.question_type || 'MCQ', Number(q.marks), q.negative_marks ?? null]);
    kinds.set(kind, [...(kinds.get(kind) ?? []), i]);
  });
  const out = [...list];
  for (const [kind, places] of kinds) {
    // No two sets alike, where there are enough questions for that.
    const seen = new Set([places.join()]);
    let order = places;
    for (const letter of SETS.slice(1, SETS.indexOf(set) + 1)) {
      for (let i = 0; i < 30; i++) {
        order = seededShuffle(places, `${seed}:${letter}:${kind}:${i}`);
        if (!seen.has(order.join())) break;
      }
      seen.add(order.join());
    }
    places.forEach((to, i) => { out[to] = list[order[i]]; });
  }
  return mix ? out.map((q) => mixOptions(q, `${seed}:${set}`)) : out;
}

/** Questions that seem to belong to the ones next to them: another order would part them. */
export const tiedQuestion = (q: PaperQuestion) =>
  /\b(above|previous|preceding|following|given)\s+(question|passage|paragraph|comprehension)|\b(passage|paragraph|comprehension)\b|\bquestions?\s+(nos?\.?\s*)?\d+\s*(to|and|-|–)\s*\d+/i.test(q.question_text);

export interface OmrRow { no?: number; title?: string; numerical?: boolean; answer?: string | null }
export interface OmrPlan { columns: number; row: number; pages: OmrRow[][][] }

/** Puts the circles of all questions into columns. `height` in mm. Circles are made as large as one page allows. */
export function omrPlan(sections: PaperSection<PaperQuestion>[], height: number, most = 5): OmrPlan {
  const rows: OmrRow[] = sections.flatMap((s) => [
    ...(sections.length > 1 ? [{ title: s.name }] : []),
    ...s.questions.map((q) => ({ no: q.no, numerical: q.question_type === 'NUMERICAL', answer: printedAnswer(q) })),
  ]);
  const pour = (each: number) => {
    const out: OmrRow[][] = [[]];
    for (const [i, r] of rows.entries()) {
      const full = out[out.length - 1].length;
      if (full >= each || (r.title && full === each - 1 && i)) out.push([]);
      out[out.length - 1].push(r);
    }
    return out;
  };
  for (let columns = 2; columns <= most; columns++) {
    for (let row = 7; row >= 5.2; row -= 0.1) {
      const all = pour(Math.floor(height / row));
      if (all.length <= columns) return { columns, row, pages: [all] };
    }
  }
  const row = 4.9, all = pour(Math.floor(height / row)), pages: OmrRow[][][] = [];
  for (let i = 0; i < all.length; i += most) pages.push(all.slice(i, i + most));
  return { columns: most, row, pages };
}

const MATH = /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$[\s\S]+?\$|\\\([\s\S]+?\\\)/g;
const NEW_LINE_BEFORE = /^(\(?([A-Za-z]|[ivxIVX]{1,4}|\d{1,2})[).:]\s|(list|column|statement|assertion|reason|note|given)\b|[-•*]\s)/i;

const OWN_LINE = /^(\$\$|\\\[)/;

/**
 * The lines of a question. Lists and statements keep their own lines; a line that only ended because the page it was read
 * from ended there is joined again. Very long text is cut between sentences, so it can go on in the next column.
 */
export const textLines = (text: string): string[] => splitTables(text.replace(/\r\n/g, '\n')).flatMap((p) => (p.table ? [tableText(p.table)] : plainLines(p.text)));

/** A table is one line of its own, whatever its size. */
export const isTable = (line: string) => line.startsWith('|') && line.includes('\n|');

/** A solution that names an option by its letter: wrong in a set where the options changed places. */
export const namesOption = (solution: string) => /\b(options?|choices?|answer|ans)\b[^.\n]{0,20}?\(?\b[A-D]\b\)?|\([A-D]\)/i.test(solution.replace(MATH, ' '));

function plainLines(text: string): string[] {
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
