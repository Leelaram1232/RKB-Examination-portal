-- Phase 3b: make uploads private.
-- student-uploads holds student photos/signatures (personal data) and was world-readable.
-- question-uploads holds question papers, which must not be readable before the exam.
-- Reading now happens through short-lived signed URLs:
--   admins     -> src/lib/storageUrl.tsx (createSignedUrl, allowed by the admin SELECT policies below)
--   students   -> exam-login (question images) and result-login (photo/signature) sign server-side

UPDATE storage.buckets SET public = false WHERE id IN ('student-uploads', 'question-uploads');

-- student-uploads: remove "anyone can view"; registration uploads (INSERT) stay open.
DROP POLICY IF EXISTS "Anyone can view student files" ON storage.objects;
DROP POLICY IF EXISTS "Admins can view student files" ON storage.objects;
CREATE POLICY "Admins can view student files"
ON storage.objects FOR SELECT
USING (bucket_id = 'student-uploads' AND public.is_admin());

-- question-uploads already has admin-only SELECT/INSERT/DELETE policies
-- ("Admins can view question files" etc.), so only the bucket flag changes.
