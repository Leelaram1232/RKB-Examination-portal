import { planSections, subjectIn, type PlanQuestion } from './sectionPlan';
import { repeatGroups } from './repeats';
import type { ExamFormat, FormatRow, QuestionType } from '../../supabase/functions/_shared/examFormats';

/** The question bank section by section, and what is more than the real paper has. */
export interface BankQuestion extends PlanQuestion { correct_option?: string | null; correct_answer?: string | null; image_url?: string | null }
export interface BankSection { name: string; count: number; need?: number }
/** 'many': its line is full without it. 'section' (another subject) and 'type': the pattern has no place for it. */
export interface Extra { id: string; why: 'many' | 'section' | 'type'; line?: FormatRow; looks?: string; repeats?: number; noAnswer: boolean; moves: FormatRow[] }

export const NO_SECTION = 'No section';

/** The subject when there is one, otherwise the section's own name. */
export const sectionOf = (q: Pick<BankQuestion, 'section_name' | 'subject'>) =>
  subjectIn(q.section_name) ?? subjectIn(q.subject) ?? (/^(general)?$/i.test(q.section_name?.trim() ?? '') ? NO_SECTION : q.section_name!.trim());

export function bankSections(questions: BankQuestion[], format?: ExamFormat): BankSection[] {
  const count = new Map<string, number>(format?.subjects.map((s) => [s.name, 0]));
  for (const q of questions) { const name = sectionOf(q); count.set(name, (count.get(name) ?? 0) + 1); }
  const none = count.get(NO_SECTION);
  count.delete(NO_SECTION);
  if (none) count.set(NO_SECTION, none);
  return [...count].map(([name, n]) => ({ name, count: n, need: format?.subjects.find((s) => s.name === name)?.parts.reduce((a, p) => a + p.count, 0) }));
}

export function compareBank(format: ExamFormat, questions: BankQuestion[]): { rows: FormatRow[]; extras: Extra[]; unplaced: number } {
  const rows = format.subjects.flatMap((s) => s.parts.map((p): FormatRow => ({ subject: s.name, type: p.type, marks: p.marks, need: p.count, have: 0 })));
  const inLine = new Map<FormatRow, BankQuestion[]>(rows.map((r) => [r, []]));
  let unplaced = 0; // nobody said yet what subject they are, so nobody can say that they are too many
  const misfits: { q: BankQuestion; why: 'section' | 'type' }[] = [];
  for (const q of questions) {
    const mine = rows.filter((r) => r.subject === sectionOf(q)), typed = mine.filter((r) => r.type === (q.question_type || 'MCQ'));
    const line = typed.find((r) => r.marks === Number(q.marks)) ?? typed[0];
    if (line) { line.have++; inLine.get(line)!.push(q); } else if (!mine.length && !subjectIn(sectionOf(q))) unplaced++; else misfits.push({ q, why: mine.length ? 'type' : 'section' });
  }
  const full = rows.filter((r) => r.have > r.need);
  if (!full.length && !misfits.length) return { rows, extras: [], unplaced };

  const copyOf = new Map<string, number>();
  for (const g of repeatGroups(questions.map((q) => ({ text: q.question_text, options: [q.option_a, q.option_b, q.option_c, q.option_d], type: q.question_type, picture: !!q.image_url })))) {
    for (const o of g.others) if (o.kind === 'same') copyOf.set(questions[o.at].id, questions[g.first].question_number);
  }
  const about = (q: BankQuestion) => {
    // Its own words only: its neighbours are of the section it is too many in.
    const guess = planSections(format, [{ ...q, subject: null }], { order: false, again: true }).items[0];
    return {
      looks: guess.how === 'words' && guess.subject !== sectionOf(q) ? guess.subject : undefined,
      repeats: copyOf.get(q.id),
      noAnswer: !(q.question_type === 'NUMERICAL' || q.question_type === 'MULTI' ? q.correct_answer : q.correct_option ?? q.correct_answer),
    };
  };
  const extras: Extra[] = full.flatMap((line) => inLine.get(line)!
    .map((q) => ({ q, a: about(q) }))
    // The ones that can go first: copies, of another subject, without an answer, and then the last ones.
    .sort((x, y) => Number(!!y.a.repeats) - Number(!!x.a.repeats) || Number(!!y.a.looks) - Number(!!x.a.looks) || Number(y.a.noAnswer) - Number(x.a.noAnswer) || y.q.question_number - x.q.question_number)
    .slice(0, line.have - line.need)
    .sort((x, y) => x.q.question_number - y.q.question_number)
    .map(({ q, a }) => ({ id: q.id, why: 'many' as const, line, ...a, moves: rows.filter((r) => r !== line && r.type === line.type && r.have < r.need) })));
  for (const { q, why } of misfits) {
    const type = (q.question_type || 'MCQ') as QuestionType;
    extras.push({ id: q.id, why, ...about(q), moves: why === 'section' ? rows.filter((r) => r.type === type) : [] });
  }
  return { rows, extras, unplaced };
}

/** All questions section by section, in the order of the tabs. Inside a section they stay as they are. */
export function bySection(questions: BankQuestion[], sections: BankSection[]): string[] {
  const at = new Map(sections.map((s, i) => [s.name, i]));
  return [...questions].sort((a, b) => at.get(sectionOf(a))! - at.get(sectionOf(b))! || a.question_number - b.question_number).map((q) => q.id);
}

/** Sections with questions of another section between theirs, so their numbers jump: where the first jump is. */
export function numberJumps(questions: BankQuestion[]): { name: string; after: number; next: number }[] {
  const last = new Map<string, { at: number; number: number }>(), jumps = new Map<string, { name: string; after: number; next: number }>();
  [...questions].sort((a, b) => a.question_number - b.question_number).forEach((q, at) => {
    const name = sectionOf(q), before = last.get(name);
    if (before && before.at !== at - 1 && !jumps.has(name)) jumps.set(name, { name, after: before.number, next: q.question_number });
    last.set(name, { at, number: q.question_number });
  });
  return [...jumps.values()];
}

/** The order of all questions when this one goes to the end of its new line. */
export function orderAfterMove(format: ExamFormat, questions: BankQuestion[], id: string, to: FormatRow): string[] {
  const names = format.subjects.map((s) => s.name);
  const rest = questions.filter((q) => q.id !== id).sort((a, b) => a.question_number - b.question_number);
  const last = (fits: (q: BankQuestion) => boolean) => rest.reduce((at, q, i) => (fits(q) ? i : at), -1);
  let at = last((q) => sectionOf(q) === to.subject && (q.question_type || 'MCQ') === to.type && Number(q.marks) === to.marks);
  if (at < 0) at = last((q) => sectionOf(q) === to.subject);
  if (at < 0) {
    const later = rest.findIndex((q) => names.indexOf(sectionOf(q)) > names.indexOf(to.subject));
    at = (later < 0 ? rest.length : later) - 1;
  }
  const ids = rest.map((q) => q.id);
  ids.splice(at + 1, 0, id);
  return ids;
}
