-- The second look of the AI decides, and the camera AI has a limit for each student. Safe to run more than once.

-- "phone" or "another person" was counted, and the second AI does not see it on the same picture:
-- the line stays in the record as a note for the teacher, it no longer counts, and a pause caused by it ends.
CREATE OR REPLACE FUNCTION public.exam_check(p_session uuid, p_id text, p_check text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.exam_sessions; v_line jsonb; v_max int; v_back boolean; v_count int; v_free boolean;
BEGIN
  SELECT * INTO s FROM public.exam_sessions WHERE id = p_session FOR UPDATE;
  IF NOT FOUND OR jsonb_typeof(s.proctoring_violations) IS DISTINCT FROM 'array' THEN RETURN; END IF;
  SELECT r INTO v_line FROM jsonb_array_elements(s.proctoring_violations) AS x(r) WHERE r ->> 'id' = p_id LIMIT 1;
  IF v_line IS NULL OR v_line ? 'check' THEN RETURN; END IF; -- each line is looked at once
  SELECT coalesce(e.max_violations, 3) INTO v_max FROM public.registrations r JOIN public.exams e ON e.id = r.exam_id WHERE r.id = s.registration_id;
  v_back := p_check = 'not_seen' AND v_line ->> 'type' IN ('Phone Detected', 'Multiple People Detected') AND coalesce((v_line ->> 'counted')::boolean, false) AND NOT coalesce(s.is_completed, false);
  v_count := greatest(0, coalesce(s.violation_count, 0) - CASE WHEN v_back THEN 1 ELSE 0 END);
  v_free := v_back AND coalesce(s.is_blocked, false) AND s.block_reason = 'warnings' AND v_count < v_max;
  UPDATE public.exam_sessions SET
    proctoring_violations = (SELECT jsonb_agg(CASE WHEN r ->> 'id' = p_id
        THEN r || jsonb_build_object('check', p_check) || CASE WHEN v_back THEN '{"counted": false}'::jsonb ELSE '{}'::jsonb END ELSE r END ORDER BY o)
      FROM jsonb_array_elements(s.proctoring_violations) WITH ORDINALITY AS x(r, o)),
    violation_count = v_count,
    is_blocked = CASE WHEN v_free THEN false ELSE is_blocked END,
    block_reason = CASE WHEN v_free THEN NULL ELSE block_reason END,
    start_time = CASE WHEN v_free THEN start_time + (now() - coalesce(blocked_at, now())) ELSE start_time END,
    blocked_at = CASE WHEN v_free THEN NULL ELSE blocked_at END
  WHERE id = p_session;
END $$;

-- One student may ask the camera AI at most every 8 seconds and 500 times in one exam.
ALTER TABLE public.exam_live ADD COLUMN IF NOT EXISTS ai_at timestamptz;
ALTER TABLE public.exam_live ADD COLUMN IF NOT EXISTS ai_count int NOT NULL DEFAULT 0;
CREATE OR REPLACE FUNCTION public.exam_ai_allow(p_session uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.exam_sessions WHERE id = p_session AND NOT coalesce(is_completed, false)) THEN RETURN false; END IF;
  INSERT INTO public.exam_live AS l (session_id, ai_at, ai_count) VALUES (p_session, now(), 1)
  ON CONFLICT (session_id) DO UPDATE SET ai_at = now(), ai_count = l.ai_count + 1
    WHERE l.ai_count < 500 AND (l.ai_at IS NULL OR l.ai_at < now() - interval '8 seconds');
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.exam_ai_allow(uuid), public.exam_check(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.exam_ai_allow(uuid), public.exam_check(uuid, text, text) TO service_role;
