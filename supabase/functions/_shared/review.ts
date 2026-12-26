// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON from Supabase / AI providers */
import { answerKey, scoreExam, studentAnswer } from './scoring.ts';
import { signStorageUrl } from './studentAuth.ts';

/**
 * Question-by-question review for a student's scorecard (after results are published,
 * only when the exam allows it). Uses the shared scorer so statuses match the result.
 */
export async function buildReview(supabase: any, exam: any, sessionId: string) {
  const [{ data: questions }, { data: answers }] = await Promise.all([
    supabase
      .from('questions')
      .select('*')
      .eq('exam_id', exam.id)
      .order('question_number'),
    supabase.from('student_answers').select('question_id, selected_option, text_answer').eq('session_id', sessionId),
  ]);
  const qs = questions || [];
  const scored = scoreExam(exam, qs, answers || []);
  const status = new Map(scored.per_question.map((p) => [p.question_id, p]));
  const ans = new Map((answers || []).map((a: any) => [a.question_id, a]));

  const sign = (u: string | null) => (u && u.includes('/question-uploads/') ? signStorageUrl(supabase, u, 'question-uploads') : Promise.resolve(u));

  return Promise.all(qs.map(async (q: any) => {
    const a: any = ans.get(q.id) || {};
    const s: any = status.get(q.id) || { status: 'unanswered', marks: 0 };
    return {
      question_number: q.question_number,
      section_name: q.section_name || 'General',
      question_type: q.question_type || 'MCQ',
      question_text: q.question_text,
      question_text_alt: q.question_text_alt ?? null,
      options: { A: q.option_a, B: q.option_b, C: q.option_c, D: q.option_d },
      image_url: await sign(q.image_url ?? null),
      your_answer: studentAnswer(q, a) || null,
      correct_answer: answerKey(q),
      status: s.status,
      marks: s.marks,
      explanation: q.explanation ?? null,
    };
  }));
}
