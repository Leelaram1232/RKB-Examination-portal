import { isNumericalCorrect } from '../../supabase/functions/_shared/scoring.ts';
import { savedLetters, sheetNumber } from '../../supabase/functions/_shared/omrSheet.ts';
import { omrPlan, optionOrder, paperSections, paperSet, printedAnswer, SETS, type PaperQuestion, type SetLetter } from './paper.ts';

/**
 * The OMR sheet in mm. The same numbers are used to print it and, later, to find the circles on a scan, so they are saved
 * with every print. A sheet that is already printed must stay readable: change `v` when anything here changes.
 */
export interface OmrPage {
  titles: { text: string; x: number; y: number; w: number }[];
  /** Question number, and the middle of its circle A. */
  choice: [no: number, x: number, y: number][];
  /** Question number, and the middle of the first circle of its first digit (the row of the minus sign and the point). */
  digits: [no: number, x: number, y: number][];
}
export interface OmrLayout {
  v: 1;
  /** Black squares in the corners (middle and size). A bar beside the first one tells which way up the page is. */
  corners: [number, number][]; corner: number; bar: [x: number, y: number, w: number, h: number];
  /** Black marks along the sides: a scanner can pull the paper a little faster or slower. */
  sides: [number, number][]; side: [w: number, h: number];
  qr: [x: number, y: number, size: number];
  /** Last digits of the hall ticket number: one row for each digit, 0 to 9 in it. */
  number: { x: number; y: number; dx: number; dy: number; count: number };
  /** Null when the exam has one paper without sets. Otherwise always A to D, whichever sets were chosen. */
  set: { x: number; y: number; dx: number } | null;
  option: { dx: number; r: number };
  digit: { dx: number; dy: number; r: number; count: number };
  pages: OmrPage[];
}

const LEFT = 19, WIDTH = 172, TOP = 76, HEIGHT = 208, NO = 10.4, OPTION = 6.3;
const DIGIT = 4.4, TITLE = 6, BLOCK_HEAD = 10.3, BLOCK = 60;
export const LONGEST = 4; // digits of the hall ticket number on the sheet
/** The part that is the same on every sheet: a scan is read with this before it is known which print it is. */
export const FRAME: Pick<OmrLayout, 'corners' | 'corner' | 'bar' | 'sides' | 'side' | 'qr'> = {
  corners: [[13, 13], [197, 13], [13, 284], [197, 284]], corner: 6, bar: [19, 10, 10, 3],
  sides: [1, 2, 3, 4, 5].flatMap((i) => [13, 197].map((x): [number, number] => [x, Math.round((13 + (271 * i) / 6) * 100) / 100])), side: [5, 2],
  qr: [168, 10, 20],
};

/** Circles for each number answer. It comes from the exam, never from the answer, which it would give away. */
export const digitsFor = (format: string | null | undefined) => (format === 'jee_main' ? 4 : 5);

type Q = PaperQuestion & { pictures?: Partial<Record<SetLetter, string>> };

export function omrLayout(questions: Q[], digits: number, sets = false): OmrLayout {
  const sections = paperSections(questions), pages: OmrPage[] = [];
  const add = () => { const p: OmrPage = { titles: [], choice: [], digits: [] }; pages.push(p); return p; };
  const round = (n: number) => Math.round(n * 100) / 100;
  let r = 2.05;

  if (!questions.some((q) => q.question_type === 'NUMERICAL')) {
    const plan = omrPlan(sections, HEIGHT, 5), w = WIDTH / plan.columns, inset = (w - 32.5) / 2;
    r = Math.min(r, plan.row / 2 - 0.35);
    for (const columns of plan.pages) {
      const page = add();
      columns.forEach((rows, c) => rows.forEach((row, i) => {
        const x = LEFT + c * w, y = round(TOP + (i + 0.5) * plan.row);
        if (row.title) page.titles.push({ text: row.title, x: round(x), y, w: round(w) });
        else page.choice.push([row.no!, round(x + inset + NO), y]);
      }));
    }
  } else {
    // Each subject has its circles A to D on the left and its number answers beside them, or below where that is shorter.
    const row = 5.6, block = digits * DIGIT + 2.9, column = WIDTH / 5;
    let page = add(), y = TOP;
    const room = (h: number) => { if (y + h > TOP + HEIGHT + 0.01 && y > TOP) { page = add(); y = TOP; } };
    const choices = (list: number[], c: number, at: number) => { const each = Math.ceil(list.length / c); list.forEach((no, i) => page.choice.push([no, round(LEFT + Math.floor(i / each) * column + NO), round(at + ((i % each) + 0.5) * row)])); };
    const numbers = (list: number[], left: number, k: number, at: number) => list.forEach((no, i) => page.digits.push([no, round(left + (i % k) * block + 2.9 / 2 + DIGIT / 2), round(at + Math.floor(i / k) * BLOCK + BLOCK_HEAD + DIGIT / 2)]));
    for (const s of sections) {
      const plain = s.questions.filter((q) => q.question_type !== 'NUMERICAL').map((q) => q.no), number = s.questions.filter((q) => q.question_type === 'NUMERICAL').map((q) => q.no);
      const many = Math.floor((WIDTH + 0.1) / block);
      let best = { c: 0, k: many, h: Math.ceil(plain.length / 5) * row + Math.ceil(number.length / many) * BLOCK };
      for (let c = 1; c <= 4 && plain.length && number.length; c++) {
        const k = Math.floor((WIDTH - c * column + 0.1) / block), h = k && Math.max(Math.ceil(plain.length / c) * row, Math.ceil(number.length / k) * BLOCK);
        if (k && h < best.h && h + TITLE <= HEIGHT) best = { c, k, h };
      }
      const title = () => { page.titles.push({ text: s.name, x: LEFT, y: y + TITLE / 2, w: WIDTH }); y += TITLE; };
      if (best.c) {
        room(best.h + TITLE);
        title();
        choices(plain, best.c, y);
        numbers(number, LEFT + best.c * column, best.k, y);
        y += best.h;
        continue;
      }
      const most = Math.floor((HEIGHT - TITLE) / row) * 5;
      let first = true;
      const strip = (h: number, put: () => void) => { room(h + (first ? TITLE : 0)); if (first) title(); first = false; put(); y += h; };
      for (let i = 0; i < plain.length; i += most) { const part = plain.slice(i, i + most); strip(Math.ceil(part.length / 5) * row, () => choices(part, 5, y)); }
      for (let i = 0; i < number.length; i += many) strip(BLOCK, () => numbers(number.slice(i, i + many), LEFT, many, y));
    }
  }
  return {
    v: 1, ...FRAME, number: { x: 130, y: 44, dx: 6.2, dy: 5, count: LONGEST }, set: sets ? { x: 136.2, y: 65.2, dx: 6.2 } : null,
    option: { dx: OPTION, r: round(r) }, digit: { dx: DIGIT, dy: DIGIT, r: 1.75, count: digits }, pages,
  };
}

/** `id` says what a circle means: "12:B", "61:0:7" (question, place, digit), "n:3:7" (hall ticket number), "s:A" (set). */
export interface Circle { id: string; text: string; x: number; y: number; r: number }

export function omrCircles(l: OmrLayout, page: number): Circle[] {
  const out: Circle[] = [], p = l.pages[page];
  for (let i = 0; i < l.number.count; i++) for (let d = 0; d < 10; d++) out.push({ id: `n:${i}:${d}`, text: `${d}`, x: l.number.x + d * l.number.dx, y: l.number.y + i * l.number.dy, r: l.option.r });
  const set = l.set;
  if (set) SETS.forEach((s, i) => out.push({ id: `s:${s}`, text: s, x: set.x + i * set.dx, y: set.y, r: l.option.r }));
  for (const [no, x, y] of p.choice) SETS.forEach((s, i) => out.push({ id: `${no}:${s}`, text: s, x: x + i * l.option.dx, y, r: l.option.r }));
  for (const [no, x, y] of p.digits) {
    for (let c = 0; c < l.digit.count; c++) {
      ['', ...'0123456789'].forEach((d, i) => { const text = d || (c ? '.' : '-'); out.push({ id: `${no}:${c}:${text}`, text, x: x + c * l.digit.dx, y: y + i * l.digit.dy, r: l.digit.r }); });
    }
  }
  return out;
}

/** How a right number answer can be written with these circles, or null when it cannot. */
export function numberEntry(answer: string | null, digits: number): string | null {
  if (!answer) return null;
  const numbers = (answer.replace(/\$/g, '').match(/-?\d*\.?\d+/g) ?? []).map(Number);
  for (let d = 0; d <= 3; d++) {
    for (const n of numbers) {
      for (const v of [Math.round(n * 10 ** d), Math.ceil(n * 10 ** d), Math.floor(n * 10 ** d)]) {
        const text = (v / 10 ** d).toFixed(d);
        for (const t of [text, text.replace('-0.', '-.')]) // the first digit has no circle for the point
          if (t.length <= digits && isNumericalCorrect(t, answer.replace(/\$/g, ''))) return t;
      }
    }
  }
  return null;
}

/** The circles of a number answer, written from the left. */
export const numberCircles = (no: number | 'n', text: string) => [...text].map((ch, i) => `${no}:${i}:${ch}`);

/** The circles of the right answers of one set, for the teacher's key. */
export function keyCircles(l: OmrLayout, questions: Q[], set: SetLetter | null): Set<string> {
  const out = new Set<string>(set ? [`s:${set}`] : []);
  for (const q of paperSections(questions).flatMap((s) => s.questions)) {
    const answer = printedAnswer(q);
    if (q.question_type === 'NUMERICAL') numberCircles(q.no, numberEntry(answer, l.digit.count) ?? '').forEach((c) => out.add(c));
    else SETS.filter((s) => answer?.toUpperCase().includes(s)).forEach((s) => out.add(`${q.no}:${s}`));
  }
  return out;
}

const safe = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (x: number) => String(Math.round(x * 100) / 100);

/**
 * The printed sheet as a picture of lines (SVG). All sheets of an exam share it; the name, number and QR code of the
 * student lie over it. `full` and `texts` are only for the teacher's key.
 */
export function omrSvg(l: OmrLayout, page: number, full?: Set<string>, texts?: Map<number, string>): string {
  const p = l.pages[page], out: string[] = [], circles = omrCircles(l, page), ink = '#1b1b19', digit = l.digit, D = digit.dx;
  const text = (x: number, y: number, s: string, size: number, more = '') => out.push(`<text x="${n(x)}" y="${n(y)}" font-size="${size}" ${more}>${safe(s)}</text>`);
  const line = (x1: number, y1: number, x2: number, y2: number, w = 0.2, color = '#8d8a80') => out.push(`<path d="M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}" stroke="${color}" stroke-width="${w}"/>`);
  const box = (x: number, y: number, w: number, h: number, wide = 0.25) => out.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="none" stroke="${ink}" stroke-width="${wide}"/>`);
  const c = l.corner / 2, [sw, sh] = l.side;
  out.push(`<path fill="#000" d="${[...l.corners.map(([x, y]) => [x - c, y - c, l.corner, l.corner]), l.bar, ...l.sides.map(([x, y]) => [x - sw / 2, y - sh / 2, sw, sh])].map(([x, y, w, h]) => `M${n(x)} ${n(y)}h${w}v${h}h${-w}z`).join('')}"/>`);

  // Who writes the exam
  box(LEFT, 36, WIDTH, 33);
  line(113, 36, 113, 69); line(LEFT, 47, 113, 47); line(LEFT, 58, 113, 58); line(66, 58, 66, 69);
  text(21, 39.2, 'Name of the student', 2.6, 'fill="#5d5b54"'); text(21, 50.2, 'Hall ticket number', 2.6, 'fill="#5d5b54"');
  text(21, 61.2, 'Signature of the student', 2.6, 'fill="#5d5b54"'); text(68, 61.2, 'Signature of the invigilator', 2.6, 'fill="#5d5b54"');
  text(115, 39.6, `Last ${l.number.count} digits of the hall ticket number`, 2.6, 'fill="#5d5b54"');
  for (let i = 0; i < l.number.count; i++) box(117, l.number.y + i * l.number.dy - 2.3, 7, 4.6, 0.2);
  if (l.set) { line(113, 62, 191, 62); text(115, l.set.y + 1, 'Paper set', 3, 'font-weight="bold"'); }
  if (full) text(105, 73.4, 'Lay this beside a filled sheet of the same set to check it.', 2.9, 'text-anchor="middle"');
  else {
    text(21, 73.4, 'Use a blue or black ball pen. Fill the whole circle:', 2.9);
    out.push(`<circle cx="90.5" cy="72.4" r="1.75" fill="${ink}"/>`);
    text(95, 73.4, 'Not like this:', 2.9);
    out.push(`<g fill="none" stroke="${ink}" stroke-width=".25"><circle cx="115" cy="72.4" r="1.75"/><circle cx="120" cy="72.4" r="1.75"/><circle cx="125" cy="72.4" r="1.75"/><path stroke-width=".4" d="M114 72.4l.8 1 1.4-2M119 71.4l2 2m0-2l-2 2"/></g><circle cx="125" cy="72.4" r=".6" fill="${ink}"/>`);
    text(131, 73.4, p.digits.length ? 'Write number answers from the left.' : 'Do not write on the black marks.', 2.9);
  }

  for (const t of p.titles) {
    out.push(`<rect x="${n(t.x + 0.4)}" y="${n(t.y - 2.3)}" width="${n(t.w - 0.8)}" height="4.6" fill="#ecebe6"/>`);
    text(t.x + t.w / 2, t.y + 1.15, t.text.length * 1.9 > t.w ? `${t.text.slice(0, Math.floor(t.w / 1.9) - 1)}.` : t.text, 3.1, 'font-weight="bold" text-anchor="middle"');
  }
  for (const [no, x, y] of p.choice) text(x - 3.6, y + 1.1, String(no), 3.1, 'font-weight="bold" text-anchor="end"');
  for (const [no, x, y] of p.digits) {
    const left = x - D / 2, top = y - D / 2 - BLOCK_HEAD, w = D * digit.count, answer = texts?.get(no);
    text(left + w / 2, top + 4, String(no), 3.1, 'font-weight="bold" text-anchor="middle"');
    box(left, top + 4.8, w, 4.9, 0.2);
    if (answer) text(left + w / 2, top + 8.2, answer, Math.min(3, (w * 1.7) / answer.length), 'text-anchor="middle"');
    else for (let i = 1; i < digit.count; i++) line(left + i * D, top + 4.8, left + i * D, top + 9.7);
  }
  out.push(`<g fill="none" stroke="#3d3b36" stroke-width=".2">${circles.filter((o) => !full?.has(o.id)).map((o) => `<circle cx="${n(o.x)}" cy="${n(o.y)}" r="${o.r}"/>`).join('')}</g>`);
  out.push(`<g fill="${ink}">${circles.filter((o) => full?.has(o.id)).map((o) => `<circle cx="${n(o.x)}" cy="${n(o.y)}" r="${o.r}"/>`).join('')}</g>`);
  out.push(`<g fill="#8a877e" font-size="2.3" text-anchor="middle">${circles.filter((o) => !full?.has(o.id)).map((o) => `<text x="${n(o.x)}" y="${n(o.y + (o.text === '.' ? 0.3 : 0.82))}">${o.text === '-' ? '\u2212' : o.text}</text>`).join('')}</g>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" width="210mm" height="297mm" font-family="Arial, Helvetica, sans-serif" fill="${ink}">${out.join('')}</svg>`;
}

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Seven letters made from the text: the same text always gives the same letters. */
function shortCode(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    a = Math.imul(a ^ ch, 2654435761);
    b = Math.imul(b ^ ch, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  let v = 4294967296 * (2097151 & b) + (a >>> 0), out = '';
  for (let i = 0; i < 7; i++) { out += ALPHABET[v % 32]; v = Math.floor(v / 32); }
  return out;
}

/** What is saved when papers with an OMR sheet are printed: checking uses this, whatever is changed in the exam later. */
export interface OmrPrint {
  code: string;
  mixed: boolean;
  layout: OmrLayout;
  /** For each set, question 1, 2, 3...: its id, and which saved option stands at A, B, C and D ("CADB"). */
  sets: Record<SetLetter, [id: string, options: string][]>;
  questions: (Pick<PaperQuestion, 'id' | 'section_name' | 'marks' | 'negative_marks' | 'question_text' | 'option_a' | 'option_b' | 'option_c' | 'option_d'> & { type: string; key: string | null })[];
}

export function omrPrint(exam: { id: string; exam_format?: string | null }, questions: Q[], mix: boolean, withSets: boolean): OmrPrint {
  const layout = omrLayout(paperSet(questions, null, false, exam.id), digitsFor(exam.exam_format), withSets), byId = new Map(questions.map((q) => [q.id, q]));
  const sets = Object.fromEntries(SETS.map((s) => [s, paperSet(questions, s, false, exam.id).map((q) => [q.id, mix && s !== 'A' ? optionOrder(byId.get(q.id)!, `${exam.id}:${s}`).join('') : 'ABCD'])])) as OmrPrint['sets'];
  const saved = questions.map((q) => ({
    id: q.id, section_name: q.section_name, type: q.question_type || 'MCQ', marks: Number(q.marks), negative_marks: q.negative_marks ?? null,
    question_text: q.question_text, option_a: q.option_a, option_b: q.option_b, option_c: q.option_c, option_d: q.option_d, key: printedAnswer(q),
  }));
  // Without the key: correcting an answer does not make it another paper.
  const code = shortCode(JSON.stringify([layout, sets, saved.map(({ key: _, ...q }) => q), questions.map((q) => [q.image_url ?? null, SETS.map((s) => q.pictures?.[s] ?? null)])]));
  return { code, mixed: mix, layout, sets, questions: saved };
}

export { savedLetters, sheetNumber };

/** "RKB1.K7Q2MXB.1.0042": the print, the page, and the student's number. 0000: a spare sheet, its circles tell who it is. */
export const qrText = (code: string, page: number, number: string | null) => `RKB1.${code}.${page + 1}.${number ?? '0000'}`;

/** "12, 15-20" as a test for the number of a student. Empty: everyone. Null: it cannot be read. */
export function numbersIn(text: string): ((no: number) => boolean) | null {
  const parts = text.replace(/\s*[-–]\s*/g, '-').split(/[,;\s]+/).filter(Boolean).map((x) => /^(\d+)(?:-(\d+))?$/.exec(x));
  if (parts.some((x) => !x)) return null;
  return (no) => !parts.length || parts.some((x) => no >= +x![1] && no <= +(x![2] ?? x![1]));
}

/** Names typed by the teacher, one on each line: "Ravi Teja, 0042". The number can be left out. */
export const typedNames = (text: string) =>
  text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 300).map((l) => {
    const m = /^(.*?)[,;\t]\s*(\S*\d)$/.exec(l);
    return m?.[1].trim() ? { name: m[1].trim().slice(0, 80), number: m[2] } : { name: l.replace(/[,;]\s*$/, '').slice(0, 80), number: '' };
  });
