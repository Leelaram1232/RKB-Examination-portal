import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

/** Used until the exam's own setting is loaded. */
export const FALLBACK_MARKS = 4;

/** The exam's "marks per question" setting (EAPCET 1, JEE 4, ...): the default for every new question. */
export function useExamMarks(examId: string | undefined): number {
  const [marks, setMarks] = useState(FALLBACK_MARKS);

  useEffect(() => {
    if (!examId) return;
    let stale = false;
    supabase
      .from('exams')
      .select('marks_per_question')
      .eq('id', examId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (stale) return;
        if (error) toast.error(`Could not read this exam's marks per question. Check the marks before saving questions.`);
        const value = Number(data?.marks_per_question);
        setMarks(value > 0 ? value : FALLBACK_MARKS);
      });
    return () => { stale = true; };
  }, [examId]);

  return marks;
}
