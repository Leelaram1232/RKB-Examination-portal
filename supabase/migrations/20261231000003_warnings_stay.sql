-- Counted warnings stay counted, and every warning says when it happened and how long it lasted.
-- Safe to run more than once.

-- 1) The second AI only writes down what it sees. It no longer takes a warning back: only the teacher does (Cancel this warning).
CREATE OR REPLACE FUNCTION public.exam_check(p_session uuid, p_id text, p_check text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.exam_sessions s SET proctoring_violations = (
    SELECT jsonb_agg(CASE WHEN r ->> 'id' = p_id AND NOT r ? 'check' THEN r || jsonb_build_object('check', p_check) ELSE r END ORDER BY o)
    FROM jsonb_array_elements(s.proctoring_violations) WITH ORDINALITY AS x(r, o))
  WHERE s.id = p_session AND s.proctoring_violations @> jsonb_build_array(jsonb_build_object('id', p_id))
$$;

-- 2) A new line also keeps the minute of the exam. 20 seconds outside the exam pause it until the teacher allows it.
CREATE OR REPLACE FUNCTION public.exam_record(p_session uuid, p_record jsonb, p_counted boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.exam_sessions; v_list jsonb; v_max int; v_auto boolean; v_submit boolean; v_count int; v_counted boolean; v_block boolean; v_late int;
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
  -- Too long outside pauses the exam, however many warnings there are. The browser submits after the last warning when the exam is set so.
  v_block := v_counted AND NOT (v_submit AND v_count >= v_max) AND (v_count >= v_max OR p_record ->> 'type' = 'Stayed Outside The Exam');
  -- "late": sent again after the internet was away, so it happened that many seconds ago.
  v_late := CASE WHEN p_record ->> 'late' ~ '^[0-9]{1,4}$' THEN (p_record ->> 'late')::int ELSE 0 END;
  v_list := v_list || jsonb_build_array((p_record - 'late') || jsonb_build_object('timestamp', now() - make_interval(secs => v_late), 'counted', v_counted,
    -- seconds of the exam that were used, without pauses
    'at', greatest(0, extract(epoch FROM now() - make_interval(secs => v_late) - coalesce(s.start_time, now())))::int));
  -- At most 200 lines. Lines that do not count go first.
  WHILE jsonb_array_length(v_list) > 200 LOOP
    v_list := v_list - coalesce((SELECT (o - 1)::int FROM jsonb_array_elements(v_list) WITH ORDINALITY AS x(r, o) WHERE r -> 'counted' = 'false'::jsonb ORDER BY o LIMIT 1), 0);
  END LOOP;
  UPDATE public.exam_sessions SET proctoring_violations = v_list, violation_count = v_count,
    is_blocked = coalesce(is_blocked, false) OR v_block,
    blocked_at = CASE WHEN v_block THEN now() ELSE blocked_at END,
    block_reason = CASE WHEN v_block THEN CASE WHEN p_record ->> 'type' = 'Stayed Outside The Exam' THEN 'outside' ELSE 'warnings' END ELSE block_reason END
  WHERE id = p_session;
  RETURN public.exam_state(p_session);
END $$;

-- 3) How long it lasted, known when it is over: [{"id": "...", "seconds": 14}, ...]. Written once for each line.
CREATE OR REPLACE FUNCTION public.exam_ended(p_session uuid, p_ends jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.exam_sessions s SET proctoring_violations = (
    SELECT jsonb_agg(CASE WHEN e.seconds IS NOT NULL AND NOT x.r ? 'seconds' THEN x.r || jsonb_build_object('seconds', e.seconds) ELSE x.r END ORDER BY x.o)
    FROM jsonb_array_elements(s.proctoring_violations) WITH ORDINALITY AS x(r, o)
    LEFT JOIN LATERAL (SELECT least(36000, greatest(1, (i ->> 'seconds')::numeric))::int AS seconds FROM jsonb_array_elements(p_ends) AS l(i)
      WHERE i ->> 'id' = x.r ->> 'id' AND i ->> 'seconds' ~ '^[0-9]{1,6}$' LIMIT 1) e ON true)
  WHERE s.id = p_session AND jsonb_typeof(p_ends) = 'array' AND jsonb_typeof(s.proctoring_violations) = 'array' AND jsonb_array_length(s.proctoring_violations) > 0
$$;

-- 4) The live page gets the last 20 counted warnings of each student and the last 6 notes, so notes no longer push warnings away.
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
          SELECT t.r, t.o, row_number() OVER (PARTITION BY coalesce(t.r -> 'counted', 'true'::jsonb) = 'true'::jsonb ORDER BY t.o DESC) AS n, coalesce(t.r -> 'counted', 'true'::jsonb) = 'true'::jsonb AS counts
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.proctoring_violations) = 'array' THEN s.proctoring_violations ELSE '[]'::jsonb END)
            WITH ORDINALITY AS t(r, o)) x WHERE x.n <= CASE WHEN x.counts THEN 20 ELSE 6 END), '[]'::jsonb),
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

REVOKE ALL ON FUNCTION public.exam_ended(uuid, jsonb), public.exam_check(uuid, text, text), public.exam_record(uuid, jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.exam_ended(uuid, jsonb), public.exam_check(uuid, text, text), public.exam_record(uuid, jsonb, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.live_exam(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.live_exam(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
