-- Short videos of warnings (mailed to the admins, then deleted) and admins added on the Settings page.
-- Safe to run twice. Run it before deploying the functions and the website.

-- 1) Videos of warnings. Off for every exam until the admin turns it on.
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS record_clips boolean NOT NULL DEFAULT false;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('warning-clips', 'warning-clips', false, 5242880, ARRAY['video/mp4', 'video/webm'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- One line for each file. The line stays when the file was mailed and deleted.
CREATE TABLE IF NOT EXISTS public.warning_clips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.exam_sessions(id) ON DELETE CASCADE,
  exam_id uuid NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  record_id text NOT NULL,
  type text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('camera', 'screen')),
  path text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  attempts int NOT NULL DEFAULT 0,
  mailed_at timestamptz,
  UNIQUE (session_id, record_id, kind)
);
CREATE INDEX IF NOT EXISTS warning_clips_waiting_idx ON public.warning_clips (created_at) WHERE mailed_at IS NULL;
CREATE INDEX IF NOT EXISTS warning_clips_exam_idx ON public.warning_clips (exam_id);
ALTER TABLE public.warning_clips ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.warning_clips FROM anon, authenticated;
GRANT SELECT ON public.warning_clips TO authenticated;
GRANT ALL ON public.warning_clips TO service_role;
DROP POLICY IF EXISTS "Admins can see warning clips" ON public.warning_clips;
CREATE POLICY "Admins can see warning clips" ON public.warning_clips FOR SELECT TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS "Admins can watch warning clips" ON storage.objects;
CREATE POLICY "Admins can watch warning clips" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'warning-clips' AND public.is_admin());

-- 2) Admins. A new admin stays without any access (is_pending) until the first password is replaced.
CREATE TABLE IF NOT EXISTS public.admin_members (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  is_owner boolean NOT NULL DEFAULT false,
  is_pending boolean NOT NULL DEFAULT false,
  invited_at timestamptz NOT NULL DEFAULT now(),
  gets_clips boolean NOT NULL DEFAULT true
);
ALTER TABLE public.admin_members ENABLE ROW LEVEL SECURITY; -- no policies: only through the manage-admins function
REVOKE ALL ON public.admin_members FROM anon, authenticated;
GRANT ALL ON public.admin_members TO service_role;

-- Everybody who is an admin the first time this runs is a main admin: only they add and remove others.
INSERT INTO public.admin_members (user_id, email, is_owner)
SELECT u.id, lower(u.email), true FROM public.user_roles r JOIN auth.users u ON u.id = r.user_id
WHERE r.role = 'admin' AND u.email IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.admin_members)
ON CONFLICT (user_id) DO NOTHING;

-- Roles are changed only by the server, so an added admin cannot make or remove admins past the Settings page.
DROP POLICY IF EXISTS "Admins can manage all roles" ON public.user_roles;
DROP POLICY IF EXISTS "Admins can view all roles" ON public.user_roles;
CREATE POLICY "Admins can view all roles" ON public.user_roles FOR SELECT TO authenticated USING (public.is_admin());

NOTIFY pgrst, 'reload schema';
