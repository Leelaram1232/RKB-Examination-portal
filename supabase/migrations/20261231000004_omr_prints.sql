-- What was printed for an exam on paper: the order of the questions and options in every set, the key and the places of the
-- circles. The OMR sheets are checked with this, whatever is changed in the exam later. Only teachers can see it.
-- Safe to run more than once.
CREATE TABLE IF NOT EXISTS public.omr_prints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id uuid NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  code text NOT NULL,
  mixed boolean NOT NULL DEFAULT false,
  layout jsonb NOT NULL,
  sets jsonb NOT NULL,
  questions jsonb NOT NULL,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (exam_id, code)
);
ALTER TABLE public.omr_prints ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.omr_prints FROM anon, authenticated;
GRANT SELECT, INSERT ON public.omr_prints TO authenticated;
DROP POLICY IF EXISTS "Admins can see prints" ON public.omr_prints;
CREATE POLICY "Admins can see prints" ON public.omr_prints FOR SELECT TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS "Admins can save prints" ON public.omr_prints;
CREATE POLICY "Admins can save prints" ON public.omr_prints FOR INSERT TO authenticated WITH CHECK (public.is_admin());

-- The subjects of NEET, where they are missing.
INSERT INTO public.subjects (name)
SELECT s.name FROM (VALUES ('Physics'), ('Chemistry'), ('Botany'), ('Zoology')) AS s(name)
WHERE NOT EXISTS (SELECT 1 FROM public.subjects x WHERE lower(trim(x.name)) = lower(s.name));

NOTIFY pgrst, 'reload schema';
