-- Live exam: one light signal per student, stored messages, pause and allow, cancelled warnings.
-- Safe to run twice. Run it when no exam is running, before deploying the functions and the website.

-- 1) Exam setting: warnings by the computer, or only by the teacher.
-- The first run also changes the last warning to "pause until the teacher allows it", for new exams and exams still to come.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'exams' AND column_name = 'auto_warnings') THEN
    ALTER TABLE public.exams ADD COLUMN auto_warnings boolean NOT NULL DEFAULT true;
    ALTER TABLE public.exams ALTER COLUMN auto_submit_on_violations SET DEFAULT false;
    UPDATE public.exams SET auto_submit_on_violations = false WHERE exam_date >= current_date AND auto_submit_on_violations IS DISTINCT FROM false;
  END IF;
END $$;

ALTER TABLE public.exam_sessions ADD COLUMN IF NOT EXISTS block_reason text;

-- 2) What changes every half minute lives in its own small table, not in exam_sessions.
CREATE TABLE IF NOT EXISTS public.exam_live (
  session_id uuid PRIMARY KEY REFERENCES public.exam_sessions(id) ON DELETE CASCADE,
  seen_at timestamptz NOT NULL DEFAULT now(),
  camera_ok boolean,
  snapshot_at timestamptz,
  screen_at timestamptz,
  watch_until timestamptz
) WITH (fillfactor = 50);
ALTER TABLE public.exam_live ENABLE ROW LEVEL SECURITY; -- no policies: only through the functions below

CREATE TABLE IF NOT EXISTS public.exam_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.exam_sessions(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  sent_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  read_at timestamptz
);
CREATE INDEX IF NOT EXISTS exam_messages_session_idx ON public.exam_messages (session_id, created_at DESC);
ALTER TABLE public.exam_messages ENABLE ROW LEVEL SECURITY; -- no policies: only through the functions below

REVOKE ALL ON public.exam_live, public.exam_messages FROM anon, authenticated;
GRANT ALL ON public.exam_live, public.exam_messages TO service_role;

-- 3) For the student's browser, called by the proctoring-event function (service role only)

-- The state of one exam. Null when the session does not exist.
CREATE OR REPLACE FUNCTION public.exam_state(p_session uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'is_completed', coalesce(s.is_completed, false) OR coalesce(s.exam_status, '') IN ('finally_submitted', 'terminated_by_admin'),
    'exam_status', s.exam_status,
    'is_blocked', coalesce(s.is_blocked, false),
    'block_reason', s.block_reason,
    'violation_count', coalesce(s.violation_count, 0),
    'auto_warnings', e.auto_warnings,
    'max_violations', coalesce(e.max_violations, 3),
    'seconds_left', CASE WHEN s.start_time IS NULL THEN NULL
      ELSE greatest(0, extract(epoch FROM s.start_time + make_interval(mins => e.duration_minutes) - now()))::int END,
    'watch', coalesce(l.watch_until > now(), false),
    'messages', coalesce((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'body', m.body) ORDER BY m.created_at)
      FROM public.exam_messages m WHERE m.session_id = s.id AND m.read_at IS NULL), '[]'::jsonb))
  FROM public.exam_sessions s
  JOIN public.registrations r ON r.id = s.registration_id
  JOIN public.exams e ON e.id = r.exam_id
  LEFT JOIN public.exam_live l ON l.session_id = s.id
  WHERE s.id = p_session
$$;

-- "I am here": one small write, and the answer has everything the page needs.
CREATE OR REPLACE FUNCTION public.exam_pulse(p_session uuid, p_camera boolean DEFAULT NULL, p_picture boolean DEFAULT false, p_screen boolean DEFAULT false, p_read uuid[] DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v jsonb;
BEGIN
  IF p_read IS NOT NULL THEN
    UPDATE public.exam_messages SET read_at = now(), delivered_at = coalesce(delivered_at, now())
      WHERE session_id = p_session AND id = ANY (p_read) AND read_at IS NULL;
  END IF;
  v := public.exam_state(p_session);
  IF v IS NULL OR (v ->> 'is_completed')::boolean THEN RETURN v; END IF;
  INSERT INTO public.exam_live AS l (session_id, camera_ok, snapshot_at, screen_at)
  VALUES (p_session, p_camera, CASE WHEN p_picture THEN now() END, CASE WHEN p_screen THEN now() END)
  ON CONFLICT (session_id) DO UPDATE SET seen_at = now(), camera_ok = coalesce(excluded.camera_ok, l.camera_ok),
    snapshot_at = coalesce(excluded.snapshot_at, l.snapshot_at), screen_at = coalesce(excluded.screen_at, l.screen_at);
  IF jsonb_array_length(v -> 'messages') > 0 THEN
    UPDATE public.exam_messages SET delivered_at = now() WHERE session_id = p_session AND delivered_at IS NULL;
  END IF;
  RETURN v;
END $$;

-- Adds a line to the student's record. Counted lines raise the count, and the last one pauses the exam.
-- The same id sent twice is stored once.
CREATE OR REPLACE FUNCTION public.exam_record(p_session uuid, p_record jsonb, p_counted boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.exam_sessions; v_list jsonb; v_max int; v_auto boolean; v_submit boolean; v_count int; v_counted boolean; v_block boolean;
BEGIN
  SELECT * INTO s FROM public.exam_sessions WHERE id = p_session FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT coalesce(e.max_violations, 3), e.auto_warnings, coalesce(e.auto_submit_on_violations, false) INTO v_max, v_auto, v_submit
    FROM public.registrations r JOIN public.exams e ON e.id = r.exam_id WHERE r.id = s.registration_id;
  v_list := CASE WHEN jsonb_typeof(s.proctoring_violations) = 'array' THEN s.proctoring_violations ELSE '[]'::jsonb END;
  v_count := coalesce(s.violation_count, 0);
  IF coalesce(s.is_completed, false) OR coalesce(s.exam_status, '') IN ('finally_submitted', 'terminated_by_admin')
     OR (p_record ? 'id' AND v_list @> jsonb_build_array(jsonb_build_object('id', p_record ->> 'id'))) THEN
    RETURN public.exam_state(p_session);
  END IF;
  -- Nothing is counted while the exam is paused, or when only the teacher gives warnings.
  v_counted := p_counted AND v_auto AND NOT coalesce(s.is_blocked, false);
  IF v_counted THEN v_count := v_count + 1; END IF;
  v_block := v_counted AND NOT v_submit AND v_count >= v_max;
  v_list := v_list || jsonb_build_array(p_record || jsonb_build_object('timestamp', now(), 'counted', v_counted));
  -- At most 200 lines. Lines that do not count go first.
  WHILE jsonb_array_length(v_list) > 200 LOOP
    v_list := v_list - coalesce((SELECT (o - 1)::int FROM jsonb_array_elements(v_list) WITH ORDINALITY AS x(r, o) WHERE r -> 'counted' = 'false'::jsonb ORDER BY o LIMIT 1), 0);
  END LOOP;
  UPDATE public.exam_sessions SET proctoring_violations = v_list, violation_count = v_count,
    is_blocked = coalesce(is_blocked, false) OR v_block,
    blocked_at = CASE WHEN v_block THEN now() ELSE blocked_at END,
    block_reason = CASE WHEN v_block THEN 'warnings' ELSE block_reason END
  WHERE id = p_session;
  RETURN public.exam_state(p_session);
END $$;

-- What the second AI said about a phone or a second person.
CREATE OR REPLACE FUNCTION public.exam_check(p_session uuid, p_id text, p_check text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.exam_sessions s SET proctoring_violations = (
    SELECT jsonb_agg(CASE WHEN r ->> 'id' = p_id THEN r || jsonb_build_object('check', p_check) ELSE r END ORDER BY o)
    FROM jsonb_array_elements(s.proctoring_violations) WITH ORDINALITY AS x(r, o))
  WHERE s.id = p_session AND s.proctoring_violations @> jsonb_build_array(jsonb_build_object('id', p_id))
$$;

-- Old rows nobody needs. Pictures are files, the exam-cleanup function removes those.
CREATE OR REPLACE FUNCTION public.exam_tidy() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  DELETE FROM public.login_attempts WHERE created_at < now() - interval '7 days';
  DELETE FROM public.exam_launch_tokens WHERE expires_at < now() - interval '1 day';
  DELETE FROM public.exam_live WHERE seen_at < now() - interval '7 days';
  DELETE FROM public.exam_messages WHERE created_at < now() - interval '180 days';
$$;

-- 4) For the teacher's pages (admins only)
CREATE OR REPLACE FUNCTION public.live_guard() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce(public.is_admin(), false) THEN RAISE EXCEPTION 'Only an admin can do this' USING ERRCODE = '42501'; END IF;
END $$;

-- Every student of one exam who started, in one small answer.
CREATE OR REPLACE FUNCTION public.live_exam(p_exam uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.live_guard();
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', s.id, 'name', coalesce(p.full_name, 'Unknown student'), 'number', r.registration_number,
      'is_completed', coalesce(s.is_completed, false), 'is_auto_submitted', coalesce(s.is_auto_submitted, false),
      'exam_status', s.exam_status, 'is_blocked', coalesce(s.is_blocked, false), 'block_reason', s.block_reason, 'blocked_at', s.blocked_at,
      'violation_count', coalesce(s.violation_count, 0),
      'ends_at', s.start_time + make_interval(mins => e.duration_minutes),
      'seen_seconds', extract(epoch FROM now() - l.seen_at)::int, 'camera_ok', l.camera_ok, 'snapshot_at', l.snapshot_at, 'screen_at', l.screen_at,
      'events', coalesce((SELECT jsonb_agg(x.r ORDER BY x.o) FROM (
          SELECT t.r, t.o FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.proctoring_violations) = 'array' THEN s.proctoring_violations ELSE '[]'::jsonb END)
            WITH ORDINALITY AS t(r, o) ORDER BY t.o DESC LIMIT 6) x), '[]'::jsonb),
      'message', (SELECT jsonb_build_object('body', m.body, 'created_at', m.created_at, 'delivered_at', m.delivered_at, 'read_at', m.read_at)
          FROM public.exam_messages m WHERE m.session_id = s.id ORDER BY m.created_at DESC LIMIT 1)
    ) ORDER BY p.full_name, s.id)
    FROM public.registrations r
    JOIN public.exam_sessions s ON s.registration_id = r.id
    JOIN public.exams e ON e.id = r.exam_id
    LEFT JOIN public.profiles p ON p.id = r.student_id
    LEFT JOIN public.exam_live l ON l.session_id = s.id
    WHERE r.exam_id = p_exam), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.live_message(p_sessions uuid[], p_body text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  PERFORM public.live_guard();
  INSERT INTO public.exam_messages (session_id, body, sent_by)
    SELECT s.id, btrim(p_body), auth.uid() FROM public.exam_sessions s WHERE s.id = ANY (p_sessions) AND NOT coalesce(s.is_completed, false);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.live_watch(p_session uuid, p_on boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.live_guard();
  INSERT INTO public.exam_live (session_id, seen_at, watch_until)
    SELECT s.id, 'epoch', now() + interval '75 seconds' FROM public.exam_sessions s WHERE p_on AND s.id = p_session AND NOT coalesce(s.is_completed, false)
    ON CONFLICT (session_id) DO UPDATE SET watch_until = excluded.watch_until;
  IF NOT p_on THEN UPDATE public.exam_live SET watch_until = NULL WHERE session_id = p_session; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.live_pause(p_session uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_exam uuid;
BEGIN
  PERFORM public.live_guard();
  UPDATE public.exam_sessions s SET is_blocked = true, blocked_at = now(), block_reason = 'teacher'
    FROM public.registrations r WHERE s.id = p_session AND r.id = s.registration_id AND NOT coalesce(s.is_completed, false) AND NOT coalesce(s.is_blocked, false)
    RETURNING r.exam_id INTO v_exam;
  IF v_exam IS NULL THEN RETURN false; END IF;
  PERFORM public.audit_write('session_paused', 'exam_session', p_session::text, v_exam, NULL);
  RETURN true;
END $$;

-- The student continues with the time that was left when the exam was paused.
CREATE OR REPLACE FUNCTION public.live_allow(p_session uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.live_guard();
  UPDATE public.exam_sessions SET is_blocked = false, block_reason = NULL, resume_allowed_at = now(),
    exam_status = CASE WHEN exam_status = 'blocked' THEN 'in_progress' ELSE exam_status END,
    start_time = start_time + (now() - coalesce(blocked_at, now())), blocked_at = NULL
  WHERE id = p_session AND coalesce(is_blocked, false) AND NOT coalesce(is_completed, false);
  RETURN FOUND;
END $$;

-- A wrong warning stays in the record, but no longer counts.
CREATE OR REPLACE FUNCTION public.live_cancel(p_session uuid, p_id text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.exam_sessions; v_exam uuid;
BEGIN
  PERFORM public.live_guard();
  SELECT * INTO s FROM public.exam_sessions WHERE id = p_session FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(s.proctoring_violations, '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('id', p_id, 'counted', true)) THEN RETURN false; END IF;
  UPDATE public.exam_sessions SET violation_count = greatest(0, coalesce(violation_count, 0) - 1), proctoring_violations = (
    SELECT jsonb_agg(CASE WHEN r ->> 'id' = p_id THEN r || '{"counted": false, "cancelled": true}'::jsonb ELSE r END ORDER BY o)
    FROM jsonb_array_elements(s.proctoring_violations) WITH ORDINALITY AS x(r, o))
  WHERE id = p_session;
  SELECT exam_id INTO v_exam FROM public.registrations WHERE id = s.registration_id;
  PERFORM public.audit_write('warning_cancelled', 'exam_session', p_session::text, v_exam, jsonb_build_object('warning', p_id));
  RETURN true;
END $$;

-- 5) Who may call what
REVOKE ALL ON FUNCTION public.exam_state(uuid), public.exam_pulse(uuid, boolean, boolean, boolean, uuid[]), public.exam_record(uuid, jsonb, boolean),
  public.exam_check(uuid, text, text), public.exam_tidy() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.exam_state(uuid), public.exam_pulse(uuid, boolean, boolean, boolean, uuid[]), public.exam_record(uuid, jsonb, boolean),
  public.exam_check(uuid, text, text), public.exam_tidy() TO service_role;
REVOKE ALL ON FUNCTION public.live_guard(), public.live_exam(uuid), public.live_message(uuid[], text), public.live_watch(uuid, boolean),
  public.live_pause(uuid), public.live_allow(uuid), public.live_cancel(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.live_guard(), public.live_exam(uuid), public.live_message(uuid[], text), public.live_watch(uuid, boolean),
  public.live_pause(uuid), public.live_allow(uuid), public.live_cancel(uuid, text) TO authenticated;

-- 6) Less work for the database
DROP INDEX IF EXISTS public.idx_exam_sessions_heartbeat; -- nothing searches by it, and every signal had to update it
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'exam_sessions') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.exam_sessions;
  END IF;
END $$;

-- 7) Camera pictures now go through the server. Before, anyone could put files in this folder.
DROP POLICY IF EXISTS "Allow uploading proctoring snapshots" ON storage.objects;
DROP POLICY IF EXISTS "Students can upload their own snapshots" ON storage.objects;

NOTIFY pgrst, 'reload schema';
