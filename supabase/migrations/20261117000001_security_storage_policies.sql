-- Phase 1 security fixes: storage policies
-- Review before applying:  supabase db push   (or paste into the SQL editor)

-- 1) proctoring-snapshots: the "admins can view" policy had NO admin check,
--    so anyone with the public anon key could read student face snapshots.
--    The correct admin-only policy "Admins can view all snapshots" already exists.
DROP POLICY IF EXISTS "Allow admins to view proctoring snapshots" ON storage.objects;
DROP POLICY IF EXISTS "Admins can view all snapshots" ON storage.objects;
CREATE POLICY "Admins can view all snapshots"
ON storage.objects FOR SELECT
USING (bucket_id = 'proctoring-snapshots' AND public.is_admin());
-- Uploads stay open: students take the exam without a Supabase login.

-- 2) question-images: upload / update / delete were open to anyone.
--    Public read is kept (exam pages render these images).
--    Edge functions use the service role and are unaffected.
DROP POLICY IF EXISTS "Admins can upload question images" ON storage.objects;
DROP POLICY IF EXISTS "Admins can manage question images" ON storage.objects;
DROP POLICY IF EXISTS "Admins can delete question images" ON storage.objects;

CREATE POLICY "Admins can upload question images"
ON storage.objects FOR INSERT
WITH CHECK (bucket_id = 'question-images' AND public.is_admin());

CREATE POLICY "Admins can manage question images"
ON storage.objects FOR UPDATE
USING (bucket_id = 'question-images' AND public.is_admin());

CREATE POLICY "Admins can delete question images"
ON storage.objects FOR DELETE
USING (bucket_id = 'question-images' AND public.is_admin());

-- 3) student-uploads: anyone could overwrite any student's photo/signature.
--    Registration only ever does plain uploads (no overwrite), so UPDATE is removed.
--    Public read + insert are kept for now (registration is anonymous and the
--    admin/scorecard pages use public URLs). Making this bucket private is Phase 2.
DROP POLICY IF EXISTS "Anyone can update their uploaded files" ON storage.objects;
CREATE POLICY "Admins can update student files"
ON storage.objects FOR UPDATE
USING (bucket_id = 'student-uploads' AND public.is_admin());
