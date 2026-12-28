import { supabase } from '@/integrations/supabase/client';
import { Refused, freeFrom, readRows, refuseIfStarted, writeRows } from '@/lib/arrangeQuestions';
import { chunks } from '@/lib/rows';

/* eslint-disable @typescript-eslint/no-explicit-any -- whole rows, whatever columns they have */

/** What is needed to take a change back. */
export interface Change { text: string; order: string[]; removed: any[]; images: any[]; moved: any[] }
export interface Place { section_name: string; subject_id: string | null; marks: number }

const check = ({ error }: { error: { message: string } | null }) => { if (error) throw new Error(error.message); };

/** Saving a whole row again gives it the marks of the exam's pattern. True when those are the marks it has. */
const keepsMarks = (row: any, marking: any) => {
  const allowed: [number, number][] | undefined = marking?.[row.question_type || 'MCQ'];
  return !allowed?.length || allowed.some(([m, n]) => m === Number(row.marks) && n === Number(row.negative_marks));
};
const markingOf = async (examId: string) => {
  const { data, error } = await supabase.from('exams').select('marking' as '*').eq('id', examId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as any)?.marking;
};

/** Numbers 1, 2, 3 … in this order, or in the order they have now. Two requests, however many questions there are. */
export async function renumber(examId: string, order?: string[]) {
  const [rows, marking] = await Promise.all([readRows(examId), markingOf(examId)]);
  const place = new Map(order?.map((id, i) => [id, i]));
  if (order) rows.sort((a, b) => (place.get(a.id) ?? 1e9) - (place.get(b.id) ?? 1e9) || a.question_number - b.question_number);
  const changed = rows.map((r, i) => ({ row: r, number: i + 1 })).filter((r) => r.row.question_number !== r.number);
  if (changed.every((c) => keepsMarks(c.row, marking))) return writeRows(changed.map((c) => ({ ...c.row, question_number: c.number })), rows);
  // Marks typed by the teacher must stay, so only the numbers are sent.
  for (const parked of [freeFrom(rows), 0]) {
    for (const c of changed) check(await supabase.from('questions').update({ question_number: c.number + parked }).eq('id', c.row.id));
  }
}

/** Reads how it is now. Refuses when students have started. */
export async function beforeChange(examId: string, text: string, remove: string[], move: string[] = []): Promise<Change> {
  await refuseIfStarted(examId);
  const rows = await readRows(examId);
  const images: any[] = [];
  for (const ids of chunks(remove)) {
    const { data, error } = await supabase.from('question_images').select('*').in('question_id', ids);
    if (error) throw new Error(error.message);
    images.push(...(data ?? []));
  }
  return { text, order: rows.map((r) => r.id), removed: rows.filter((r) => remove.includes(r.id)), images, moved: rows.filter((r) => move.includes(r.id)) };
}

export async function removeQuestions(examId: string, ids: string[]) {
  for (const part of chunks(ids)) check(await supabase.from('questions').delete().in('id', part));
  await renumber(examId);
}

export async function moveQuestion(examId: string, id: string, to: Place, order: string[]) {
  check(await supabase.from('questions').update(to).eq('id', id));
  await renumber(examId, order);
}

/** Can be tried again when the connection is lost half way. */
export async function takeBack(examId: string, change: Change) {
  await refuseIfStarted(examId);
  const rows = await readRows(examId), free = freeFrom(rows);
  const now = new Set(rows.map((r) => r.id)), removed = new Set(change.removed.map((r) => r.id));
  if ([...now].some((id) => !change.order.includes(id)) || change.order.some((id) => !now.has(id) && !removed.has(id))) {
    throw new Refused('Questions were added or deleted since then, so Undo is not possible any more.');
  }
  const back = change.removed.filter((r) => !now.has(r.id));
  if (back.length) check(await supabase.from('questions').upsert(back.map((r) => ({ ...r, question_number: r.question_number + free }))));
  if (change.images.length) check(await supabase.from('question_images').upsert(change.images));
  const marking = change.removed.length ? await markingOf(examId) : null;
  for (const r of change.removed) {
    if (!keepsMarks(r, marking)) check(await supabase.from('questions').update({ marks: r.marks, negative_marks: r.negative_marks } as never).eq('id', r.id));
  }
  for (const r of change.moved) check(await supabase.from('questions').update({ section_name: r.section_name, subject_id: r.subject_id, marks: r.marks }).eq('id', r.id));
  await renumber(examId, change.order);
}
