import { supabase } from '@/integrations/supabase/client';
import { allRows, rowsFor } from './rows';
import { typedNames, type OmrPrint } from './omr';
import type { PaperOptions } from './paper';

/* eslint-disable @typescript-eslint/no-explicit-any -- omr_prints is newer than the generated types */
const prints = () => (supabase as any).from('omr_prints');

export interface SheetStudent { /** The registration. */ id: string; name: string; number: string; /** From the RKB app, else registered on this website. */ app: boolean }

/** The approved students of an exam in the order of their hall ticket numbers. */
export async function loadSheetStudents(examId: string): Promise<SheetStudent[]> {
  const { data: regs, error } = await allRows<{ id: string; student_id: string; registration_number: string | null; app_student_id: string | null }>(() => (supabase as any).from('registrations').select('id, student_id, registration_number, app_student_id').eq('exam_id', examId).eq('approval_status', 'approved').order('id'));
  if (error) throw error;
  const { data: profiles, error: failed } = await rowsFor<{ id: string; full_name: string | null; app_student_id: string | null }>('profiles', 'id, full_name, app_student_id', 'id', regs.map((r) => r.student_id));
  if (failed) throw failed;
  const of = new Map(profiles.map((p) => [p.id, p]));
  return regs.map((r) => ({ id: r.id, name: of.get(r.student_id)?.full_name?.trim() || '', number: r.registration_number ?? '', app: !!(r.app_student_id || of.get(r.student_id)?.app_student_id) })).sort((a, b) => a.number.localeCompare(b.number, 'en', { numeric: true }));
}

/** Kept once: printing the same paper again changes nothing. */
export async function saveOmrPrint(examId: string, p: OmrPrint) {
  const { error } = await prints().upsert({ exam_id: examId, code: p.code, mixed: p.mixed, layout: p.layout, sets: p.sets, questions: p.questions }, { onConflict: 'exam_id,code', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

export async function earlierPrints(examId: string): Promise<{ code: string; created_at: string }[]> {
  const { data, error } = await prints().select('code, created_at').eq('exam_id', examId).order('created_at');
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** The students whose names are printed. */
export function chosenStudents(o: Pick<PaperOptions, 'who' | 'picked' | 'names'>, all: SheetStudent[]): Pick<SheetStudent, 'name' | 'number'>[] {
  const ids = new Set(o.picked);
  return o.who === 'names' ? typedNames(o.names) : o.who === 'none' ? [] : all.filter((s) => o.who === 'all' || (o.who === 'pick' ? ids.has(s.id) : s.app === (o.who === 'app')));
}

/** Exams with printed OMR sheets, the last printed one first. */
export async function examsWithSheets(): Promise<{ id: string; exam_name: string; exam_date: string }[]> {
  const made = await prints().select('exam_id, created_at').order('created_at', { ascending: false }).limit(300);
  if (made.error) throw made.error;
  const ids = [...new Set<string>((made.data ?? []).map((p: { exam_id: string }) => p.exam_id))].slice(0, 40);
  if (!ids.length) return [];
  const { data, error } = await supabase.from('exams').select('id, exam_name, exam_date').in('id', ids);
  if (error) throw error;
  return (data ?? []).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

// A file that was shared with the Android app, on its way to the scan page of its exam.
let passed: { exam: string; file: File } | null = null;
export const passScan = (exam: string, file: File) => { passed = { exam, file }; };
export const takePassedScan = (exam: string) => {
  const file = passed?.exam === exam ? passed.file : null;
  passed = null;
  return file;
};
