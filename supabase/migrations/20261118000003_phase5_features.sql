-- Phase 5 features. All additive; existing behaviour is unchanged until an admin turns a setting on.

-- ---------------------------------------------------------------- questions
ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS explanation text,                -- solution shown after results (if exam allows)
  ADD COLUMN IF NOT EXISTS question_text_alt text,          -- second-language version
  ADD COLUMN IF NOT EXISTS option_a_alt text,
  ADD COLUMN IF NOT EXISTS option_b_alt text,
  ADD COLUMN IF NOT EXISTS option_c_alt text,
  ADD COLUMN IF NOT EXISTS option_d_alt text;

-- ---------------------------------------------------------------- exam settings
ALTER TABLE public.exams
  ADD COLUMN IF NOT EXISTS show_answers_after_results boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS calculator_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS shuffle_questions boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS shuffle_options boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS secondary_language text,         -- e.g. 'Telugu', 'Hindi'; NULL = single language
  ADD COLUMN IF NOT EXISTS reminders_enabled boolean NOT NULL DEFAULT true;

-- ---------------------------------------------------------------- reminders (dedupe)
CREATE TABLE IF NOT EXISTS public.reminder_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id uuid NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  kind text NOT NULL,                                      -- 'exam_tomorrow' | 'results_published'
  recipients integer NOT NULL DEFAULT 0,
  failed integer NOT NULL DEFAULT 0,
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (exam_id, kind)
);
ALTER TABLE public.reminder_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins can view reminder log" ON public.reminder_log;
CREATE POLICY "Admins can view reminder log" ON public.reminder_log FOR SELECT TO authenticated USING (public.is_admin());

-- ---------------------------------------------------------------- audit log
CREATE TABLE IF NOT EXISTS public.admin_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid,                                           -- NULL = edge function / system
  actor_email text,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  exam_id uuid,
  details jsonb
);
CREATE INDEX IF NOT EXISTS admin_audit_log_created_idx ON public.admin_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_log_exam_idx ON public.admin_audit_log (exam_id, created_at DESC);
ALTER TABLE public.admin_audit_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins can view audit log" ON public.admin_audit_log;
CREATE POLICY "Admins can view audit log" ON public.admin_audit_log FOR SELECT TO authenticated USING (public.is_admin());
-- No INSERT/UPDATE/DELETE policies: rows come only from triggers / service role, and cannot be edited by clients.

CREATE OR REPLACE FUNCTION public.audit_write(p_action text, p_entity text, p_entity_id text, p_exam_id uuid, p_details jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
BEGIN
  IF v_uid IS NOT NULL THEN
    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
  END IF;
  INSERT INTO public.admin_audit_log (actor_id, actor_email, action, entity, entity_id, exam_id, details)
  VALUES (v_uid, v_email, p_action, p_entity, p_entity_id, p_exam_id, p_details);
END;
$$;
REVOKE ALL ON FUNCTION public.audit_write(text, text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- Questions: answer key / marks changes and deletions
CREATE OR REPLACE FUNCTION public.audit_questions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.audit_write('question_deleted', 'question', OLD.id::text, OLD.exam_id,
      jsonb_build_object('question_number', OLD.question_number));
    RETURN OLD;
  END IF;
  IF NEW.correct_option IS DISTINCT FROM OLD.correct_option
     OR to_jsonb(NEW) -> 'correct_answer' IS DISTINCT FROM to_jsonb(OLD) -> 'correct_answer'
     OR NEW.marks IS DISTINCT FROM OLD.marks THEN
    PERFORM public.audit_write('answer_key_changed', 'question', NEW.id::text, NEW.exam_id,
      jsonb_build_object('question_number', NEW.question_number,
        'old', jsonb_build_object('correct_option', OLD.correct_option, 'correct_answer', to_jsonb(OLD) -> 'correct_answer', 'marks', OLD.marks),
        'new', jsonb_build_object('correct_option', NEW.correct_option, 'correct_answer', to_jsonb(NEW) -> 'correct_answer', 'marks', NEW.marks)));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_audit_questions ON public.questions;
CREATE TRIGGER trg_audit_questions AFTER UPDATE OR DELETE ON public.questions
  FOR EACH ROW EXECUTE FUNCTION public.audit_questions();

-- Registrations: approval, login enable/disable, password set (value never logged)
CREATE OR REPLACE FUNCTION public.audit_registrations() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.approval_status IS DISTINCT FROM OLD.approval_status THEN
    PERFORM public.audit_write('registration_' || COALESCE(NEW.approval_status::text, 'changed'), 'registration', NEW.id::text, NEW.exam_id,
      jsonb_build_object('registration_number', NEW.registration_number, 'from', OLD.approval_status, 'to', NEW.approval_status));
  END IF;
  IF NEW.exam_login_enabled IS DISTINCT FROM OLD.exam_login_enabled AND auth.uid() IS NOT NULL THEN
    PERFORM public.audit_write(CASE WHEN NEW.exam_login_enabled THEN 'exam_login_enabled' ELSE 'exam_login_disabled' END,
      'registration', NEW.id::text, NEW.exam_id, jsonb_build_object('registration_number', NEW.registration_number));
  END IF;
  IF NEW.exam_password IS DISTINCT FROM OLD.exam_password THEN
    PERFORM public.audit_write('exam_password_changed', 'registration', NEW.id::text, NEW.exam_id,
      jsonb_build_object('registration_number', NEW.registration_number));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_audit_registrations ON public.registrations;
CREATE TRIGGER trg_audit_registrations AFTER UPDATE ON public.registrations
  FOR EACH ROW EXECUTE FUNCTION public.audit_registrations();

-- Sessions: unblock / resume / terminate (student-side updates go through the service role and are skipped
-- unless they are admin-type transitions)
CREATE OR REPLACE FUNCTION public.audit_sessions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_exam uuid;
BEGIN
  IF (OLD.is_blocked AND NOT NEW.is_blocked AND NOT NEW.is_completed)
     OR (NEW.exam_status IS DISTINCT FROM OLD.exam_status AND NEW.exam_status IN ('resumed', 'terminated_by_admin')) THEN
    SELECT r.exam_id INTO v_exam FROM public.registrations r WHERE r.id = NEW.registration_id;
    PERFORM public.audit_write(
      CASE WHEN NEW.exam_status = 'terminated_by_admin' THEN 'session_terminated'
           WHEN NEW.exam_status = 'resumed' THEN 'session_resumed' ELSE 'session_unblocked' END,
      'exam_session', NEW.id::text, v_exam,
      jsonb_build_object('from', OLD.exam_status, 'to', NEW.exam_status, 'violations', NEW.violation_count));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_audit_sessions ON public.exam_sessions;
CREATE TRIGGER trg_audit_sessions AFTER UPDATE ON public.exam_sessions
  FOR EACH ROW EXECUTE FUNCTION public.audit_sessions();

-- Results: deletions and publishing
CREATE OR REPLACE FUNCTION public.audit_results() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.audit_write('result_deleted', 'result', OLD.id::text, OLD.exam_id,
    jsonb_build_object('session_id', OLD.session_id, 'obtained_marks', OLD.obtained_marks));
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS trg_audit_results ON public.results;
CREATE TRIGGER trg_audit_results AFTER DELETE ON public.results
  FOR EACH ROW EXECUTE FUNCTION public.audit_results();

CREATE OR REPLACE FUNCTION public.audit_exams() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF to_jsonb(NEW) -> 'results_published' IS DISTINCT FROM to_jsonb(OLD) -> 'results_published' THEN
    PERFORM public.audit_write(
      CASE WHEN (to_jsonb(NEW) ->> 'results_published')::boolean THEN 'results_published' ELSE 'results_unpublished' END,
      'exam', NEW.id::text, NEW.id, NULL);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_audit_exams ON public.exams;
CREATE TRIGGER trg_audit_exams AFTER UPDATE ON public.exams
  FOR EACH ROW EXECUTE FUNCTION public.audit_exams();
