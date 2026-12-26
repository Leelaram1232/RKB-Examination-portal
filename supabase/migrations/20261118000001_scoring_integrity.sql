-- Phase 3: scoring & integrity
-- 1) One result per exam session (enables idempotent upserts from submit-exam / recalculate-result)
-- 2) Configurable rank tie-break per exam
-- 3) Atomic, never-reused registration numbers

-- 1) Remove duplicate results (keep the most recently calculated one per session), then enforce uniqueness.
DELETE FROM public.results r
USING public.results newer
WHERE r.session_id = newer.session_id
  AND (COALESCE(r.calculated_at, 'epoch'::timestamptz), r.id::text)
    < (COALESCE(newer.calculated_at, 'epoch'::timestamptz), newer.id::text);

CREATE UNIQUE INDEX IF NOT EXISTS results_session_id_key ON public.results (session_id);

-- 2) Tie-break used by calculate-rankings when total marks are equal.
--    maths_then_wrong = Mathematics section marks, then fewer wrong answers (previous behaviour)
--    fewer_wrong      = fewer wrong answers
--    none             = equal marks share the same rank
ALTER TABLE public.exams
  ADD COLUMN IF NOT EXISTS rank_tie_break text NOT NULL DEFAULT 'maths_then_wrong';

DO $$ BEGIN
  ALTER TABLE public.exams
    ADD CONSTRAINT exams_rank_tie_break_check CHECK (rank_tie_break IN ('maths_then_wrong', 'fewer_wrong', 'none'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 3) Per-exam registration counter
CREATE TABLE IF NOT EXISTS public.registration_counters (
  exam_id uuid PRIMARY KEY REFERENCES public.exams(id) ON DELETE CASCADE,
  last_value integer NOT NULL DEFAULT 0
);
ALTER TABLE public.registration_counters ENABLE ROW LEVEL SECURITY; -- no policies: service role only

-- Seed counters above every number already issued (and above the row count, matching the old scheme)
INSERT INTO public.registration_counters (exam_id, last_value)
SELECT exam_id,
       GREATEST(
         COUNT(*),
         COALESCE(MAX(NULLIF(substring(registration_number FROM '-(\d+)$'), '')::int), 0)
       )
FROM public.registrations
GROUP BY exam_id
ON CONFLICT (exam_id) DO UPDATE SET last_value = GREATEST(public.registration_counters.last_value, EXCLUDED.last_value);

CREATE OR REPLACE FUNCTION public.next_registration_number(p_exam_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code text;
  v_next integer;
BEGIN
  SELECT exam_code INTO v_code FROM public.exams WHERE id = p_exam_id;
  IF v_code IS NULL THEN
    RAISE EXCEPTION 'Exam % not found', p_exam_id;
  END IF;

  INSERT INTO public.registration_counters AS c (exam_id, last_value)
  VALUES (p_exam_id, 1)
  ON CONFLICT (exam_id) DO UPDATE SET last_value = c.last_value + 1
  RETURNING last_value INTO v_next;

  RETURN v_code || '-' || lpad(v_next::text, 4, '0');
END;
$$;

REVOKE ALL ON FUNCTION public.next_registration_number(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_registration_number(uuid) TO service_role;

-- Unique registration numbers (only if existing data is clean; otherwise report and skip)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.registrations
    WHERE registration_number IS NOT NULL
    GROUP BY registration_number HAVING COUNT(*) > 1
  ) THEN
    RAISE NOTICE 'Duplicate registration numbers exist; unique index NOT created. Resolve duplicates and create registrations_registration_number_key manually.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS registrations_registration_number_key
      ON public.registrations (registration_number) WHERE registration_number IS NOT NULL;
  END IF;
END $$;
