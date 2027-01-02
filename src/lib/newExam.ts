import { supabase } from '@/integrations/supabase/client';
import { allRows, chunks, rowsFor } from './rows';
import { formatMarking, formatTotal, getFormat, type ExamFormat } from '../../supabase/functions/_shared/examFormats';

/* eslint-disable @typescript-eslint/no-explicit-any -- copies rows with whatever columns they have */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const SHORT: Record<string, string> = { jee_main: 'JEEM', jee_advanced_1: 'ADV1', jee_advanced_2: 'ADV2', neet: 'NEET', ap_eapcet_eng: 'APE', tg_eapcet_eng: 'TGE', ap_eapcet_agri: 'APA', tg_eapcet_agri: 'TGA' };

/** JEEM-050127-KQ: what, when, and two letters so no two are the same. */
export function newCode(formatId: string | null | undefined, date: string, random = Math.random) {
  const [y, m, d] = date.split('-');
  const pick = () => LETTERS[Math.floor(random() * LETTERS.length)];
  return `${SHORT[formatId ?? ''] ?? 'EXAM'}-${d}${m}${y.slice(2)}-${pick()}${pick()}`;
}

const endOf = (day: string) => new Date(`${day}T23:59:59`);

/** Students register from now until the evening before, or the exam day itself when that is too soon. */
export function registrationTimes(examDate: string, now = new Date()) {
  const before = endOf(examDate);
  before.setDate(before.getDate() - 1);
  const end = before.getTime() - now.getTime() > 12 * 3600_000 ? before : endOf(examDate);
  return { registration_start: now.toISOString(), registration_end: end.toISOString() };
}

/** What the official pattern decides. */
export function formatFields(format: ExamFormat) {
  const negative = Math.max(...format.subjects.flatMap((s) => s.parts.map((p) => p.negative)));
  return {
    exam_format: format.id, marking: formatMarking(format), duration_minutes: format.minutes, total_marks: formatTotal(format), passing_marks: format.passing,
    marks_per_question: format.subjects[0].parts[0].marks, marks_per_wrong: negative, negative_marking: negative > 0, negative_mark_value: negative,
  };
}

export interface NewExam { name: string; date: string; time: string; fee: number; format: string; camera: boolean }

export async function createExam(n: NewExam, userId?: string): Promise<string> {
  const format = getFormat(n.format);
  if (!format) throw new Error('Choose what kind of exam it is');
  const row = {
    ...formatFields(format), exam_name: n.name.trim(), exam_code: newCode(n.format, n.date), exam_date: n.date, exam_time: n.time, ...registrationTimes(n.date),
    status: 'draft', is_active: true, registration_type: n.fee > 0 ? 'paid' : 'free', registration_amount: n.fee, approval_required: true, notify_on_approval: true,
    proctoring_enabled: n.camera, voice_monitoring_enabled: n.camera, max_violations: 3, auto_submit_on_violations: false, liberty_level: 'moderate', created_by: userId,
  };
  const { data, error } = await supabase.from('exams').insert([row as never]).select('id').single();
  if (error) throw new Error(error.message);
  const id = (data as { id: string }).id;
  const { data: subjects } = await supabase.from('subjects').select('id, name').eq('is_active', true);
  const inExam = format.subjects.map((s, i) => ({ exam_id: id, subject_id: subjects?.find((x) => x.name.trim().toLowerCase() === s.name.toLowerCase())?.id, display_order: i })).filter((s) => s.subject_id);
  if (inExam.length) await supabase.from('exam_subjects').insert(inExam as never);
  return id;
}

const without = (row: any, ...names: string[]) => Object.fromEntries(Object.entries(row).filter(([k]) => !names.includes(k)));

/** All questions of one exam into another, with pictures, translations and solutions. */
export async function copyQuestions(from: string, to: string, change: { marks?: number; after?: number } = {}): Promise<number> {
  const { data: questions, error } = await allRows(() => supabase.from('questions').select('*').eq('exam_id', from).order('question_number').order('id'));
  if (error) throw new Error(error.message);
  return (await copyRows(change.marks ? questions.map((q) => ({ ...q, marks: change.marks })) : questions, to, change.after)).size;
}

/** These questions into an exam, numbered after `start`. All or none. Gives the new id of each old one. */
export async function copyRows(questions: any[], to: string, start = 0): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  try {
    await copyInto(questions, to, start, ids);
  } catch (e) {
    for (const part of chunks([...ids.values()])) await supabase.from('questions').delete().in('id', part);
    throw e;
  }
  return ids;
}

async function copyInto(questions: any[], to: string, start: number, ids: Map<string, string>) {
  const rows = questions.map((q, i) => ({ ...without(q, 'id', 'exam_id', 'created_at', 'updated_at'), exam_id: to, question_number: start + i + 1 }));
  for (const part of chunks(rows)) {
    const { data, error: failed } = await supabase.from('questions').insert(part as never).select('id, question_number');
    if (failed) throw new Error(failed.message);
    for (const r of data as { id: string; question_number: number }[]) ids.set(questions[r.question_number - start - 1].id, r.id);
  }
  const { data: pictures, error: noPictures } = await rowsFor('question_images', '*', 'question_id', questions.map((q) => q.id));
  if (noPictures) throw new Error(noPictures.message);
  const copies = pictures.map((p) => ({ ...without(p, 'id', 'created_at'), question_id: ids.get(p.question_id) }));
  if (copies.length) {
    const { error: failed } = await supabase.from('question_images').insert(copies as never);
    if (failed) throw new Error(`The pictures of the options were not copied. ${failed.message}`);
  }
}

/** A new draft with the settings, subjects and questions of another exam. Its students and results stay behind. */
export async function copyExam(source: string, n: Omit<NewExam, 'format' | 'camera'>, userId?: string): Promise<{ id: string; questions: number }> {
  const { data: exam, error } = await supabase.from('exams').select('*').eq('id', source).single();
  if (error || !exam) throw new Error('The exam could not be read');
  const old = exam as any;
  const row = {
    ...without(old, 'id', 'created_at', 'updated_at', 'app_test_id', 'public_registration', 'app_student_fee', 'results_published', 'results_published_at'),
    exam_name: n.name.trim(), exam_code: newCode(old.exam_format, n.date), exam_date: n.date, exam_time: n.time, ...registrationTimes(n.date),
    status: 'draft', is_active: true, registration_type: n.fee > 0 ? 'paid' : 'free', registration_amount: n.fee, created_by: userId,
    ...(old.app_student_fee ? { app_student_fee: Math.min(old.app_student_fee, n.fee) } : {}),
  };
  const { data, error: failed } = await supabase.from('exams').insert([row as never]).select('id').single();
  if (failed) throw new Error(failed.message);
  const id = (data as { id: string }).id;
  try {
    const { data: subjects } = await supabase.from('exam_subjects').select('subject_id, display_order').eq('exam_id', source);
    if (subjects?.length) await supabase.from('exam_subjects').insert(subjects.map((s) => ({ ...s, exam_id: id })) as never);
    return { id, questions: await copyQuestions(source, id) };
  } catch (e) {
    await supabase.from('exams').delete().eq('id', id); // no half copy stays behind
    throw e;
  }
}
