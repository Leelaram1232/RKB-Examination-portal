import { supabase } from '@/integrations/supabase/client';
import { allRows, rowsFor } from './rows';
import type { OmrPrint } from './omr';

/* eslint-disable @typescript-eslint/no-explicit-any -- omr_prints is newer than the generated types */
const prints = () => (supabase as any).from('omr_prints');

export interface SheetStudent { name: string; number: string }

/** The approved students of an exam in the order of their hall ticket numbers. */
export async function loadSheetStudents(examId: string): Promise<SheetStudent[]> {
  const { data: regs, error } = await allRows<{ student_id: string; registration_number: string | null }>(() => supabase.from('registrations').select('student_id, registration_number').eq('exam_id', examId).eq('approval_status', 'approved').order('id'));
  if (error) throw error;
  const { data: profiles, error: failed } = await rowsFor<{ id: string; full_name: string | null }>('profiles', 'id, full_name', 'id', regs.map((r) => r.student_id));
  if (failed) throw failed;
  const names = new Map(profiles.map((p) => [p.id, p.full_name]));
  return regs.map((r) => ({ name: names.get(r.student_id)?.trim() || '', number: r.registration_number ?? '' })).sort((a, b) => a.number.localeCompare(b.number, 'en', { numeric: true }));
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
