import { supabase } from '@/integrations/supabase/client';
import { allRows, rowsFor } from './rows';
import { resolveStorageUrl } from './storageUrl';
import type { PaperQuestion } from './paper';

export interface PaperExam {
  id: string;
  exam_name: string;
  exam_code: string;
  exam_date: string;
  exam_time: string;
  duration_minutes: number;
  total_marks: number;
  instructions: string | null;
  negative_marking: boolean | null;
  negative_mark_value: number | null;
  exam_format?: string | null;
}
export type Letter = 'A' | 'B' | 'C' | 'D';
export type FullQuestion = PaperQuestion & { pictures: Partial<Record<Letter, string>> };
export interface Paper { exam: PaperExam; questions: FullQuestion[] }

/** The exam with its saved questions and their pictures. */
export async function loadPaper(examId: string): Promise<Paper> {
  const [exam, questions] = await Promise.all([
    supabase.from('exams').select('*').eq('id', examId).single(),
    allRows<PaperQuestion>(() => supabase.from('questions').select('*').eq('exam_id', examId).order('question_number').order('id')),
  ]);
  if (exam.error || questions.error) throw exam.error || questions.error;
  const { data: pictures, error } = await rowsFor('question_images', 'question_id, option_key, image_url', 'question_id', questions.data.map((q) => q.id));
  if (error) throw error;
  const list = questions.data.map((q): FullQuestion => ({ ...q, pictures: {} })), byId = new Map(list.map((q) => [q.id, q]));
  for (const p of pictures) if (p.option_key) byId.get(p.question_id)!.pictures[p.option_key.toUpperCase() as Letter] = p.image_url;
  return { exam: exam.data as unknown as PaperExam, questions: list };
}

/** Saved address -> address that can be shown, or null for a picture that does not load. */
export async function loadPictures(urls: string[]): Promise<Map<string, string | null>> {
  const found = new Map<string, string | null>(), waiting = [...new Set(urls)];
  const one = async () => {
    for (let url = waiting.pop(); url; url = waiting.pop()) {
      const src = await resolveStorageUrl(url);
      found.set(url, src && await new Promise<string | null>((done) => {
        const img = new Image();
        img.onload = () => done(src);
        img.onerror = () => done(null);
        img.src = src;
      }));
    }
  };
  await Promise.all([one(), one(), one(), one(), one(), one()]);
  return found;
}
