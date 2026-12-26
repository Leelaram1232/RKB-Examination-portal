-- Connection to the RKB app: exams created from app tests, app students, one-time Start Exam links.
-- All additive; exams made in the portal keep working exactly as before.

ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS app_test_id uuid;           -- tests.id in the RKB app
CREATE UNIQUE INDEX IF NOT EXISTS exams_app_test_id_key ON public.exams (app_test_id);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS app_student_id uuid;     -- students.id in the RKB app
CREATE UNIQUE INDEX IF NOT EXISTS profiles_app_student_id_key ON public.profiles (app_student_id);

-- Last time results were sent to the app
CREATE TABLE IF NOT EXISTS public.app_exam_sync (
  exam_id uuid PRIMARY KEY REFERENCES public.exams(id) ON DELETE CASCADE,
  ok boolean NOT NULL,
  message text,
  sent integer NOT NULL DEFAULT 0,
  absent integer NOT NULL DEFAULT 0,
  unfinished integer NOT NULL DEFAULT 0,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.app_exam_sync ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins can view app sync" ON public.app_exam_sync;
CREATE POLICY "Admins can view app sync" ON public.app_exam_sync FOR SELECT TO authenticated USING (public.is_admin());

-- One-time links made when a student taps Start Exam in the app. Only a hash is stored.
CREATE TABLE IF NOT EXISTS public.exam_launch_tokens (
  token_hash text PRIMARY KEY,
  exam_id uuid NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  registration_id uuid NOT NULL REFERENCES public.registrations(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
CREATE INDEX IF NOT EXISTS exam_launch_tokens_expires_idx ON public.exam_launch_tokens (expires_at);
ALTER TABLE public.exam_launch_tokens ENABLE ROW LEVEL SECURITY; -- no policies: service role only

GRANT ALL ON public.app_exam_sync, public.exam_launch_tokens TO service_role;
