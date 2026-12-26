import { supabase } from '@/integrations/supabase/client';
import type { ParsedQuestion } from '@/lib/questionParser';

export interface QuestionToSave extends ParsedQuestion {
  solution?: string | null;
  needsReview?: boolean;
}

/** Adds questions (and their pictures) to the end of an exam. Throws on failure. */
export async function saveQuestions(examId: string, subjectId: string | null, questions: QuestionToSave[]): Promise<number> {
  const { data: last, error: lastError } = await supabase
    .from('questions').select('question_number').eq('exam_id', examId).order('question_number', { ascending: false }).limit(1);
  if (lastError) throw lastError;
  const next = (last?.[0]?.question_number || 0) + 1;

  // Every row of one insert has the same columns.
  const withSolution = questions.some((q) => q.solution);
  const withReview = questions.some((q) => q.needsReview);
  const rows = questions.map((q, i) => {
    const hasOptions = [q.optionA, q.optionB, q.optionC, q.optionD].some((v) => String(v ?? '').trim());
    const isText = q.questionType === 'FILL_BLANK' || (!hasOptions && !!String(q.correctAnswer ?? '').trim());
    const isMulti = q.questionType === 'MULTI';
    return {
      exam_id: examId,
      subject_id: subjectId,
      question_number: next + i,
      section_name: q.sectionName || 'General',
      question_text: q.questionText,
      option_a: isText ? null : q.optionA,
      option_b: isText ? null : q.optionB,
      option_c: isText ? null : q.optionC,
      option_d: isText ? null : q.optionD,
      correct_option: isText || isMulti ? null : q.correctOption,
      correct_answer: isText || isMulti ? q.correctAnswer || null : null,
      question_type: isText ? 'NUMERICAL' : q.questionType || 'MCQ',
      marks: q.marks,
      image_url: q.imageUrl || null,
      ...(withSolution ? { explanation: q.solution || null } : {}),
      ...(withReview ? { needs_review: !!q.needsReview } : {}),
    };
  });
  const { data: saved, error } = await supabase.from('questions').insert(rows as never).select('id, question_number');
  if (error) throw error;

  const idOf = new Map((saved || []).map((s) => [s.question_number, s.id]));
  const images = questions.flatMap((q, i) => {
    const pictures: [string | null | undefined, string | null][] = [[q.imageUrl, null], [q.optionAImage, 'A'], [q.optionBImage, 'B'], [q.optionCImage, 'C'], [q.optionDImage, 'D']];
    return pictures.filter(([url]) => url).map(([url, key]) => ({
      question_id: idOf.get(next + i)!, image_url: url!, image_type: key ? 'option' : 'question', option_key: key, display_order: 1,
    }));
  });
  if (images.length) {
    const { error: imageError } = await supabase.from('question_images').insert(images);
    if (imageError) throw new Error(`Questions saved, but not their pictures: ${imageError.message}`);
  }
  return rows.length;
}
