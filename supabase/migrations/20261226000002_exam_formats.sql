-- Exam formats (JEE Main, JEE Advanced, AP / TG EAPCET): marks and negative marks by question type.
-- Additive: exams without a format are scored exactly as before.

ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS exam_format text;   -- id from _shared/examFormats.ts
-- { "MCQ": [[3,1]], "MULTI": [[4,1]], "NUMERICAL": [[4,0],[2,0]] } = allowed [marks, negative] per type, usual one first
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS marking jsonb;
-- Marks deducted for a wrong answer to this question. NULL = the exam's own negative marking.
ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS negative_marks numeric;

CREATE OR REPLACE FUNCTION public.marking_rule(p_marking jsonb, p_type text, p_marks numeric)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  -- The allowed pair with the same marks, otherwise the usual one.
  SELECT r FROM jsonb_array_elements(COALESCE(p_marking -> COALESCE(p_type, 'MCQ'), '[]'::jsonb)) WITH ORDINALITY AS t(r, n)
  ORDER BY ((r ->> 0)::numeric IS NOT DISTINCT FROM p_marks) DESC, n LIMIT 1
$$;

-- Every way of adding questions (typed, pasted, PDF, AI, copied) gets the right marks here.
CREATE OR REPLACE FUNCTION public.apply_exam_marking()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_rule jsonb;
BEGIN
  SELECT public.marking_rule(e.marking, NEW.question_type, NEW.marks) INTO v_rule FROM public.exams e WHERE e.id = NEW.exam_id;
  IF v_rule IS NOT NULL THEN
    NEW.marks := (v_rule ->> 0)::numeric;
    NEW.negative_marks := (v_rule ->> 1)::numeric;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS questions_marking_insert ON public.questions;
CREATE TRIGGER questions_marking_insert BEFORE INSERT ON public.questions
  FOR EACH ROW EXECUTE FUNCTION public.apply_exam_marking();
DROP TRIGGER IF EXISTS questions_marking_type ON public.questions;
CREATE TRIGGER questions_marking_type BEFORE UPDATE ON public.questions
  FOR EACH ROW WHEN (OLD.question_type IS DISTINCT FROM NEW.question_type) EXECUTE FUNCTION public.apply_exam_marking();

-- Choosing another format re-marks the questions already in the exam.
CREATE OR REPLACE FUNCTION public.exam_marking_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.marking IS NULL THEN
    UPDATE public.questions SET negative_marks = NULL WHERE exam_id = NEW.id;
  ELSE
    UPDATE public.questions q
       SET marks = (public.marking_rule(NEW.marking, q.question_type, q.marks) ->> 0)::numeric,
           negative_marks = (public.marking_rule(NEW.marking, q.question_type, q.marks) ->> 1)::numeric
     WHERE q.exam_id = NEW.id AND public.marking_rule(NEW.marking, q.question_type, q.marks) IS NOT NULL;
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS exams_marking_changed ON public.exams;
CREATE TRIGGER exams_marking_changed AFTER UPDATE ON public.exams
  FOR EACH ROW WHEN (OLD.marking IS DISTINCT FROM NEW.marking) EXECUTE FUNCTION public.exam_marking_changed();
