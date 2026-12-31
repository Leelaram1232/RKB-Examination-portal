import { answerKey, type ScoringAnswer } from './scoring.ts';

/**
 * What the circles on scanned OMR sheets mean. The website (to show the marks) and save-omr-results (to save them) use the
 * same code, so the admin always sees what is saved. Nothing here looks at a picture: that is src/lib/omrRead.ts.
 */
type Letter = 'A' | 'B' | 'C' | 'D';
const LETTERS: Letter[] = ['A', 'B', 'C', 'D'];

export interface PrintRow {
  code: string;
  layout: { number: { count: number }; set: unknown; digit: { count: number }; pages: { choice: [no: number, x: number, y: number][]; digits: [no: number, x: number, y: number][] }[] };
  sets: Record<Letter, [id: string, options: string][]>;
  questions: { id: string; type: string; key: string | null; question_text?: string | null; option_a?: string | null; option_b?: string | null; option_c?: string | null; option_d?: string | null }[];
}
/** One scanned page: a row of omr_sheets. */
export interface SheetPage {
  id: string;
  code: string | null;
  page: number | null;
  /** From the QR code: "0042", or "0000" for a sheet without a name. */
  number: string | null;
  /** Only when the admin chose the student. */
  registration_id: string | null;
  filled: string[];
  /** Circles the admin has to look at. They count as filled only when they are in `filled` too. */
  unsure: string[];
  /** The admin looked at this sheet and it is right as it is. */
  checked: boolean;
  created_at: string;
  saved_at: string | null;
}
export interface SheetStudentRow { id: string; number: string }
export interface Problem {
  kind: 'print' | 'student' | 'twice' | 'set' | 'number' | 'page' | 'light' | 'gap' | 'empty';
  text: string;
  /** Can be answered with "It is right as it is". The others need a choice. */
  ok: boolean;
}
export interface Sheet {
  key: string;
  student: string | null;
  code: string | null;
  set: Letter | null;
  /** The pages that count, in order. */
  pages: SheetPage[];
  /** The same page again with the same circles. */
  copies: SheetPage[];
  /** By printed question number: "B", "AC", "12.5". Empty questions are left out. */
  answers: Record<number, string>;
  problems: Problem[];
}

/** The letter that was filled on a sheet of this set as the letter that is saved in the exam. */
export const savedLetters = (order: string, filled: string) => [...filled].map((x) => order[LETTERS.indexOf(x as Letter)]).sort().join('');

const LONGEST = 4;
/** The digits of a hall ticket number that are on the sheet: "NEET-050127-KQ-0042" gives "0042". */
export const sheetNumber = (registration: string | null | undefined) => {
  const last = /(\d+)$/.exec(registration?.trim() ?? '')?.[1];
  return last && last.length <= LONGEST ? last.padStart(LONGEST, '0') : null;
};

const list = (nos: number[]) => (nos.length > 8 ? `${nos.slice(0, 8).join(', ')} and ${nos.length - 8} more` : nos.join(', '));
const questions = (nos: number[]) => `question${nos.length === 1 ? '' : 's'} ${list(nos)}`;

/** "n:0:0", "n:1:0", "n:2:4", "n:3:2" -> "0042". Null unless every row has one circle. */
function circledNumber(filled: Set<string>, count: number): string | null {
  let out = '';
  for (let i = 0; i < count; i++) {
    const row = [...'0123456789'].filter((d) => filled.has(`n:${i}:${d}`));
    if (row.length !== 1) return null;
    out += row[0];
  }
  return out;
}

/** The columns of a number answer as text. "?" is a gap; two circles in a column give "1[23]", which is never right. */
function numberText(filled: Set<string>, no: number, count: number): string {
  let out = '';
  for (let c = 0; c < count; c++) {
    const col = [c ? '.' : '-', ...'0123456789'].filter((d) => filled.has(`${no}:${c}:${d}`));
    out += !col.length ? ' ' : col.length === 1 ? col[0] : `[${col.join('')}]`;
  }
  return out.trim().replace(/ /g, '?');
}

const same = (a: SheetPage, b: SheetPage) => a.code === b.code && a.page === b.page && [...a.filled].sort().join() === [...b.filled].sort().join() && [...a.unsure].sort().join() === [...b.unsure].sort().join();

/** All scanned pages of an exam as one sheet for each student, with everything a person has to decide. */
export function gatherSheets(pages: SheetPage[], prints: PrintRow[], students: SheetStudentRow[]): Sheet[] {
  const printOf = new Map(prints.map((p) => [p.code, p]));
  const known = new Set(students.map((s) => s.id));
  const byNumber = new Map<string, string[]>();
  for (const s of students) {
    const n = sheetNumber(s.number);
    if (n) byNumber.set(n, [...(byNumber.get(n) ?? []), s.id]);
  }

  const groups = new Map<string, { student: string | null; pages: SheetPage[]; problems: Problem[] }>();
  for (const p of [...pages].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))) {
    const print = p.code ? printOf.get(p.code) : undefined, problems: Problem[] = [];
    let student = p.registration_id && known.has(p.registration_id) ? p.registration_id : null, key = `p:${p.id}`;
    const circled = print ? circledNumber(new Set(p.filled), print.layout.number.count) : null;
    const printed = p.number && p.number !== '0000' ? p.number : null, number = printed ?? circled;
    if (!student) {
      const found = number ? byNumber.get(number) ?? [] : [];
      if (found.length === 1) student = found[0];
      else {
        if (number && print) key = `u:${number}`;
        problems.push({ kind: 'student', ok: false, text: !number ? 'The hall ticket number is not filled in clearly. Choose the student.' : found.length ? `${found.length} students have the number ${number} at the end. Choose the student.` : `No approved student has the number ${number}. Choose the student.` });
      }
      if (printed && circled && printed !== circled) problems.push({ kind: 'number', ok: true, text: `The sheet was printed for ${printed}, but the circles say ${circled}.` });
    }
    if (student) key = `r:${student}`;
    const g = groups.get(key) ?? { student, pages: [], problems: [] };
    g.pages.push(p);
    for (const x of problems) if (!g.problems.some((y) => y.text === x.text)) g.problems.push(x);
    groups.set(key, g);
  }

  return [...groups].map(([key, g]) => {
    const problems = [...g.problems], keep: SheetPage[] = [], copies: SheetPage[] = [];
    for (const p of g.pages) {
      const twin = keep.findIndex((k) => same(k, p));
      if (twin < 0) keep.push(p);
      else if (p.saved_at && !keep[twin].saved_at) copies.push(...keep.splice(twin, 1, p));
      else copies.push(p);
    }
    keep.sort((a, b) => (a.page ?? 0) - (b.page ?? 0));
    const sheet: Sheet = { key, student: g.student, code: keep[0].code, set: null, pages: keep, copies, answers: {}, problems };

    const bad = keep.find((p) => !p.code || p.page == null), other = keep.find((p) => p.code && !printOf.has(p.code));
    if (bad) problems.push({ kind: 'print', ok: false, text: 'The square code on the sheet could not be read. Choose the page, or scan the sheet again.' });
    else if (other) problems.push({ kind: 'print', ok: false, text: 'This sheet was not printed for this exam.' });
    else if (new Set(keep.map((p) => p.code)).size > 1) problems.push({ kind: 'print', ok: false, text: 'These pages are from two different prints of the paper. Remove the wrong one.' });
    if (problems.some((p) => p.kind === 'print')) return sheet;

    const print = printOf.get(sheet.code!)!, seen = keep.map((p) => p.page!);
    const twice = [...new Set(seen.filter((p, i) => seen.indexOf(p) !== i))];
    if (twice.length) {
      problems.push({ kind: 'twice', ok: false, text: `${print.layout.pages.length > 1 ? `Page ${twice.map((p) => p + 1).join(', ')} was` : 'This sheet was'} scanned more than once, with different circles. Remove the wrong one, or choose whose sheet it is.` });
      return sheet;
    }

    const letters = new Set(keep.flatMap((p) => LETTERS.filter((s) => p.filled.includes(`s:${s}`))));
    if (!print.layout.set) sheet.set = 'A';
    else if (letters.size === 1) sheet.set = [...letters][0];
    else problems.push({ kind: 'set', ok: false, text: letters.size ? `The sets ${[...letters].join(' and ')} are filled in. Choose the right one.` : 'No paper set is filled in. Choose the set.' });

    const missing = print.layout.pages.map((_, i) => i).filter((i) => !seen.includes(i));
    if (missing.length) problems.push({ kind: 'page', ok: true, text: `Page ${missing.map((i) => i + 1).join(', ')} is missing. Its questions count as not answered.` });
    const gaps: number[] = [], light = new Set<number>();
    let lightHead = false;
    for (const p of keep) {
      const filled = new Set(p.filled), at = print.layout.pages[p.page!];
      for (const [no] of at.choice) {
        const text = LETTERS.filter((s) => filled.has(`${no}:${s}`)).join('');
        if (text) sheet.answers[no] = text;
      }
      for (const [no] of at.digits) {
        const text = numberText(filled, no, print.layout.digit.count);
        if (text) sheet.answers[no] = text;
        if (text.includes('?') || text === '-' || text === '.') gaps.push(no);
      }
      if (!p.checked) for (const id of p.unsure) { const no = Number(id.split(':')[0]); if (no) light.add(no); else lightHead = true; }
    }
    if (light.size) problems.push({ kind: 'light', ok: true, text: `Not clear: ${questions([...light].sort((a, b) => a - b))}.` });
    if (lightHead) problems.push({ kind: 'light', ok: true, text: 'The circles at the top are not clear.' });
    if (gaps.length) problems.push({ kind: 'gap', ok: true, text: `The number is not complete: ${questions(gaps)}.` });
    if (!Object.keys(sheet.answers).length) problems.push({ kind: 'empty', ok: true, text: 'No answer is filled in.' });
    if (keep.every((p) => p.checked)) sheet.problems = problems.filter((p) => !p.ok);
    return sheet;
  });
}

/** The answers as they are saved for an online exam. Two circles on a question with one answer are kept as "A,C": wrong. */
export function savedAnswers(print: PrintRow, set: Letter, answers: Record<number, string>): (Required<ScoringAnswer> & { question_id: string })[] {
  const type = new Map(print.questions.map((q) => [q.id, q.type]));
  return print.sets[set].flatMap(([id, order], i) => {
    const text = answers[i + 1];
    if (!text) return [];
    if (type.get(id) === 'NUMERICAL') return [{ question_id: id, selected_option: null, text_answer: text }];
    const letters = savedLetters(order, text);
    return [letters.length === 1 && type.get(id) !== 'MULTI'
      ? { question_id: id, selected_option: letters, text_answer: null }
      : { question_id: id, selected_option: null, text_answer: [...letters].join(',') }];
  });
}

type Live = { id: string; question_type?: string | null; question_text?: string | null; option_a?: string | null; option_b?: string | null; option_c?: string | null; option_d?: string | null; correct_option?: string | null; correct_answer?: string | null };

/**
 * What changed in the exam after the paper was printed. Marks are always counted with the exam as it is now, like
 * everywhere else, so a corrected answer (`key`) is fine. The rest has to be confirmed. Numbers are those of Set A.
 */
export function changedSince(print: PrintRow, live: Live[]): { gone: number[]; changed: number[]; key: number[]; added: number } {
  const now = new Map(live.map((q) => [q.id, q])), was = new Map(print.questions.map((q) => [q.id, q]));
  const out = { gone: [] as number[], changed: [] as number[], key: [] as number[], added: live.filter((q) => !was.has(q.id)).length };
  const text = (x: unknown) => String(x ?? '').replace(/\s+/g, ' ').trim();
  print.sets.A.forEach(([id], i) => {
    const a = was.get(id)!, b = now.get(id);
    if (!b) out.gone.push(i + 1);
    else if (a.type !== (b.question_type || 'MCQ') || (['question_text', 'option_a', 'option_b', 'option_c', 'option_d'] as const).some((k) => text(a[k]) !== text(b[k]))) out.changed.push(i + 1);
    else if (text(a.key) !== text(answerKey(b))) out.key.push(i + 1);
  });
  return out;
}
export const needsConfirm = (c: ReturnType<typeof changedSince>) => c.gone.length + c.changed.length + c.added > 0;
