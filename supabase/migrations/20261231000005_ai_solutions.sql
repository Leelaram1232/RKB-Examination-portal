-- Which solutions were written by the AI. When the answer of such a question changes later, its solution is removed, because
-- its steps end in the old answer. Solutions of teachers are never touched. Safe to run more than once.
ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS explanation_by text;

CREATE OR REPLACE FUNCTION public.drop_old_ai_solution() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.explanation_by = 'ai' AND NEW.explanation IS NOT DISTINCT FROM OLD.explanation
     AND (NEW.correct_option IS DISTINCT FROM OLD.correct_option OR NEW.correct_answer IS DISTINCT FROM OLD.correct_answer) THEN
    NEW.explanation := NULL;
    NEW.explanation_by := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS questions_old_ai_solution ON public.questions;
CREATE TRIGGER questions_old_ai_solution BEFORE UPDATE OF correct_option, correct_answer ON public.questions
  FOR EACH ROW EXECUTE FUNCTION public.drop_old_ai_solution();

NOTIFY pgrst, 'reload schema';
