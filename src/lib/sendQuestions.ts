import { supabase } from '@/integrations/supabase/client';
import { Refused, readRows, refuseIfStarted } from '@/lib/arrangeQuestions';
import { beforeChange, removeQuestions, renumber, takeBack, type Change } from '@/lib/changeQuestions';
import { copyRows } from '@/lib/newExam';
import { bankSections, bySection, numberJumps } from '@/lib/questionBank';
import { repeatsOf } from '@/lib/repeats';
import { chunks } from '@/lib/rows';

/* eslint-disable @typescript-eslint/no-explicit-any -- whole rows, whatever columns they have */

/** `added`: the new questions in the other exam. */
export interface Sent { change: Change; to: string; added: string[]; already: number }

const many = (n: number) => `${n} question${n === 1 ? '' : 's'}`;
const compared = (q: any) => ({ text: q.question_text, options: [q.option_a, q.option_b, q.option_c, q.option_d], type: q.question_type, picture: !!q.image_url });

const refuseIfOtherStarted = (to: string, text: string) => refuseIfStarted(to).catch((e) => { throw e instanceof Refused ? new Refused(text) : e; });
const drop = async (ids: string[]) => {
  for (const part of chunks(ids)) { const { error } = await supabase.from('questions').delete().in('id', part); if (error) throw new Error(error.message); }
};

/** Takes questions out of one exam and puts them into another. They are copied first, so nothing is lost when the connection breaks. */
export async function sendQuestions(from: string, to: string, toName: string, ids: string[]): Promise<Sent> {
  await refuseIfOtherStarted(to, `Students have already started ${toName}, so no questions can be added to it.`);
  const change = await beforeChange(from, '', ids);
  if (!change.removed.length) throw new Refused('These questions are not in this exam any more.');
  const [{ data: exam, error }, have] = await Promise.all([supabase.from('exams').select('marks_per_question, marking' as '*').eq('id', to).single(), readRows(to)]);
  if (error) throw new Error(error.message);

  const same = repeatsOf(change.removed.map(compared), have.map(compared));
  const fresh = change.removed.filter((_, i) => same[i]?.kind !== 'same');
  // The other exam's own marks: its pattern gives them in the database, otherwise its marks per question.
  const { marking, marks_per_question: each } = exam as any;
  const rows = fresh.map((r) => ({ ...r, negative_marks: null, ...(!marking && Number(each) > 0 ? { marks: Number(each) } : {}) }));
  const added = [...(await copyRows(rows, to, have.reduce((n, r) => Math.max(n, r.question_number), 0))).values()];
  try {
    await removeQuestions(from, change.removed.map((r) => r.id));
  } catch (e) {
    const left = new Set((await readRows(from)).map((r) => r.id));
    if (change.removed.every((r) => left.has(r.id))) { await drop(added); throw e; } // none went, so none stays in both
    if (change.removed.some((r) => left.has(r.id))) throw new Error(`The questions are in ${toName}, but not all could be taken out here. Remove the rest here`);
    // all are out, only the numbers are not done: Auto-Fix Numbers does them
  }
  if (added.length) await intoSections(to, have).catch(() => { /* they are at the end; Auto-Fix Numbers puts them right */ });
  const already = change.removed.length - added.length;
  change.text = `${many(change.removed.length)} sent to ${toName}${already ? `. ${already === change.removed.length ? 'Already there, so not added again' : `${already} already there, not added again`}` : ''}`;
  return { change, to, added, already };
}

/** The new ones go to the end of their own section, unless that exam mixes its sections. */
async function intoSections(examId: string, before: any[]) {
  const { data: subjects } = await supabase.from('subjects').select('id, name');
  const named = (rows: any[]) => rows.map((r) => ({ ...r, subject: subjects?.find((s) => s.id === r.subject_id)?.name ?? null }));
  if (numberJumps(named(before)).length) return;
  const bank = named(await readRows(examId));
  await renumber(examId, bySection(bank, bankSections(bank)));
}

/** Back into the first exam, and out of the other one. */
export async function takeBackSent(from: string, sent: Sent) {
  if (sent.added.length) await refuseIfOtherStarted(sent.to, 'Students have already started the other exam, so its questions cannot be taken back.');
  await takeBack(from, sent.change);
  if (sent.added.length) await removeQuestions(sent.to, sent.added);
}
