-- Scanned OMR sheets: every page that was read is kept, also the ones a person has to look at, so nothing is lost when
-- the website is closed. The marks go to the same tables as those of an online exam. Only admins can see the scans.
-- Safe to run more than once.

-- 1) An attempt that came from paper. An online attempt is never replaced without asking.
ALTER TABLE public.exam_sessions ADD COLUMN IF NOT EXISTS on_paper boolean NOT NULL DEFAULT false;

-- 2) One line for each scanned page.
CREATE TABLE IF NOT EXISTS public.omr_sheets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id uuid NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  code text,
  page int,
  number text,
  registration_id uuid REFERENCES public.registrations(id) ON DELETE SET NULL,
  filled text[] NOT NULL DEFAULT '{}',
  unsure text[] NOT NULL DEFAULT '{}',
  checked boolean NOT NULL DEFAULT false,
  frame jsonb NOT NULL,
  stats jsonb,
  picture text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  saved_at timestamptz
);
CREATE INDEX IF NOT EXISTS omr_sheets_exam_idx ON public.omr_sheets (exam_id);
ALTER TABLE public.omr_sheets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.omr_sheets FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.omr_sheets TO authenticated;
GRANT ALL ON public.omr_sheets TO service_role;
DROP POLICY IF EXISTS "Admins can manage scanned sheets" ON public.omr_sheets;
CREATE POLICY "Admins can manage scanned sheets" ON public.omr_sheets FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 3) Small pictures of the pages. exam-cleanup deletes them after 60 days.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('omr-scans', 'omr-scans', false, 2097152, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
DROP POLICY IF EXISTS "Admins can see scans" ON storage.objects;
CREATE POLICY "Admins can see scans" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'omr-scans' AND public.is_admin());
DROP POLICY IF EXISTS "Admins can add scans" ON storage.objects;
CREATE POLICY "Admins can add scans" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'omr-scans' AND public.is_admin());
DROP POLICY IF EXISTS "Admins can delete scans" ON storage.objects;
CREATE POLICY "Admins can delete scans" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'omr-scans' AND public.is_admin());

-- 4) Saves one student's sheet: the attempt, the answers and the result together, or nothing at all. Only the server calls it.
CREATE OR REPLACE FUNCTION public.save_omr_result(
  p_registration uuid, p_exam uuid, p_start timestamptz, p_end timestamptz, p_answers jsonb, p_result jsonb, p_sheets uuid[], p_replace boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  reg public.registrations%ROWTYPE;
  ses public.exam_sessions%ROWTYPE;
  sid uuid;
BEGIN
  SELECT * INTO reg FROM public.registrations WHERE id = p_registration AND exam_id = p_exam FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'student'); END IF;
  SELECT * INTO ses FROM public.exam_sessions WHERE registration_id = p_registration FOR UPDATE;
  IF FOUND THEN
    IF NOT ses.on_paper AND NOT p_replace THEN RETURN jsonb_build_object('ok', false, 'reason', 'online'); END IF;
    sid := ses.id;
    UPDATE public.exam_sessions SET on_paper = true, start_time = p_start, end_time = p_end, submitted_at = now(), is_completed = true,
      is_auto_submitted = false, is_blocked = false, exam_status = 'finally_submitted' WHERE id = sid;
  ELSE
    INSERT INTO public.exam_sessions (registration_id, on_paper, start_time, end_time, submitted_at, is_completed, exam_status)
    VALUES (p_registration, true, p_start, p_end, now(), true, 'finally_submitted') RETURNING id INTO sid;
  END IF;

  DELETE FROM public.student_answers WHERE session_id = sid;
  INSERT INTO public.student_answers (session_id, question_id, selected_option, text_answer, is_marked_for_review)
  SELECT sid, a.question_id, a.selected_option, a.text_answer, false
  FROM jsonb_to_recordset(p_answers) AS a(question_id uuid, selected_option text, text_answer text);

  INSERT INTO public.results (exam_id, student_id, session_id, total_marks, obtained_marks, correct_count, wrong_count, unanswered_count, is_pass, section_wise_scores, calculated_at)
  VALUES (p_exam, reg.student_id, sid, (p_result->>'total_marks')::numeric::int, (p_result->>'obtained_marks')::numeric, (p_result->>'correct_count')::int,
    (p_result->>'wrong_count')::int, (p_result->>'unanswered_count')::int, (p_result->>'is_pass')::boolean, p_result->'section_wise_scores', now())
  ON CONFLICT (session_id) DO UPDATE SET total_marks = excluded.total_marks, obtained_marks = excluded.obtained_marks, correct_count = excluded.correct_count,
    wrong_count = excluded.wrong_count, unanswered_count = excluded.unanswered_count, is_pass = excluded.is_pass, section_wise_scores = excluded.section_wise_scores, calculated_at = now();

  -- The paper was the exam: it cannot be started online any more.
  UPDATE public.registrations SET exam_login_enabled = false WHERE id = p_registration;
  UPDATE public.omr_sheets SET saved_at = now() WHERE id = ANY (p_sheets) AND exam_id = p_exam;
  RETURN jsonb_build_object('ok', true, 'session_id', sid);
END $$;
REVOKE ALL ON FUNCTION public.save_omr_result(uuid, uuid, timestamptz, timestamptz, jsonb, jsonb, uuid[], boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_omr_result(uuid, uuid, timestamptz, timestamptz, jsonb, jsonb, uuid[], boolean) TO service_role;

NOTIFY pgrst, 'reload schema';
