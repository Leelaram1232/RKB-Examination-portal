import { supabase } from '@/integrations/supabase/client';
import { allRows, chunks, examSessions } from '@/lib/rows';
import type { PlanItem } from '@/lib/sectionPlan';
import { formatMarking, type ExamFormat } from '../../supabase/functions/_shared/examFormats';

/* eslint-disable @typescript-eslint/no-explicit-any -- whole rows, whatever columns they have */
export const PARKED = 100_000; // no two questions of an exam may have the same number, not even for a moment
const EXAM_FIELDS = 'exam_format, marking, negative_marking, negative_mark_value';

const ARRANGED = ['question_number', 'section_name', 'subject_id', 'marks', 'negative_marks'];

/** All questions and marking rules as they were. */
export interface Before { exam: Record<string, unknown>; rows: any[] }

/** It cannot be done, and trying again does not help. Nothing was changed. */
export class Refused extends Error {}

/** Stopped after the first change was made. `before` is still how it was at the start: give it to the next try. */
export class Interrupted extends Error {
  constructor(message: string, public before: Before | null) { super(message); }
}

export const refuseIfStarted = async (examId: string) => {
  if ((await examSessions(examId, 'id, registration_id')).length) throw new Refused('Students have already started this exam, so its marks and order cannot change any more.');
};

export const readRows = async (examId: string) => {
  const { data, error } = await allRows(() => supabase.from('questions').select('*').eq('exam_id', examId).order('question_number'));
  if (error) throw new Error(error.message);
  return data;
};

/** Numbers above this are free, also when an interrupted try left some questions parked. */
export const freeFrom = (now: any[]) => now.reduce((n, r) => Math.max(n, r.question_number), PARKED);

/**
 * Whole rows, so many change in one step that works completely or not at all. First all move to free numbers in the
 * new order: if the connection is lost after that, the order is right and doing it again finishes the job.
 */
export async function writeRows(rows: any[], now: any[]) {
  const free = freeFrom(now);
  for (const parked of [free, 0]) {
    for (const part of chunks(rows, 200)) {
      const { error } = await supabase.from('questions').upsert(part.map((r) => ({ ...r, question_number: r.question_number + parked })));
      if (error) throw new Error(error.message);
    }
  }
}

async function setExam(examId: string, values: Record<string, unknown>) {
  const { error } = await supabase.from('exams').update(values as never).eq('id', examId);
  if (error) throw new Error(error.message);
}

/** The exam gets the marks of this pattern. The database gives them to every question in it, also to later ones. */
export async function setPattern(examId: string, format: ExamFormat) {
  const negative = Math.max(...format.subjects.flatMap((s) => s.parts.map((p) => p.negative)));
  await setExam(examId, { exam_format: format.id, marking: formatMarking(format), negative_marking: negative > 0, negative_mark_value: negative });
}

export async function arrange(examId: string, format: ExamFormat, items: PlanItem[], subjects: { id: string; name: string }[], subjectOf: (name: string) => string | undefined, first: Before | null): Promise<Before | null> {
  await refuseIfStarted(examId);
  const { data: exam, error } = await supabase.from('exams').select(EXAM_FIELDS as '*').eq('id', examId).single();
  if (error) throw new Error(error.message);
  const rowsNow = await readRows(examId);
  if (rowsNow.length !== items.length) throw new Error('The questions changed in the meantime. Look at the plan again.');

  // After an interrupted try the rows are half done, and no longer what Undo should bring back.
  const before: Before | null = first ?? (rowsNow.some((r) => r.question_number >= PARKED) ? null : { exam: exam as unknown as Record<string, unknown>, rows: rowsNow });
  try {
    await setPattern(examId, format);
    const now = await readRows(examId);
    const plan = new Map(items.map((i) => [i.id, i]));
    const rows = now.map((r) => {
      const item = plan.get(r.id);
      if (!item) throw new Error('The questions changed in the meantime. Look at the plan again.');
      const subject = subjects.find((s) => subjectOf(s.name) === item.subject);
      return { ...r, question_number: item.number, section_name: subject?.name ?? item.subject, subject_id: subject?.id ?? null };
    });
    await writeRows(rows, now);
  } catch (e) {
    throw new Interrupted((e as Error).message, before);
  }
  return before;
}

export async function putBack(examId: string, before: Before) {
  await refuseIfStarted(examId);
  const old = new Map(before.rows.map((r) => [r.id, r]));
  const same = (rows: any[]) => rows.length === old.size && rows.every((r) => old.has(r.id));
  if (!same(await readRows(examId))) throw new Refused('Questions were added or deleted since then, so Undo is not possible any more.');
  await setExam(examId, before.exam);
  // Only what arranging changed goes back. Texts and answers edited since then stay.
  const now = await readRows(examId);
  if (!same(now)) throw new Error('The questions changed in the meantime.');
  await writeRows(now.map((r) => {
    const was = old.get(r.id);
    return { ...r, ...Object.fromEntries(ARRANGED.filter((k) => k in was).map((k) => [k, was[k]])) };
  }), now);
}
