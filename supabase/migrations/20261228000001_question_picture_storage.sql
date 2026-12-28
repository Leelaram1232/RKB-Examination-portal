-- Pictures cut out of question papers were refused ("new row violates row-level security policy").
-- Puts back the storage rules both picture folders need. Safe to run more than once.

INSERT INTO storage.buckets (id, name, public) VALUES ('question-uploads', 'question-uploads', false) ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Admins can upload question files" ON storage.objects;
CREATE POLICY "Admins can upload question files" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'question-uploads' AND public.is_admin());

DROP POLICY IF EXISTS "Admins can view question files" ON storage.objects;
CREATE POLICY "Admins can view question files" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'question-uploads' AND public.is_admin());

DROP POLICY IF EXISTS "Admins can delete question files" ON storage.objects;
CREATE POLICY "Admins can delete question files" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'question-uploads' AND public.is_admin());

DROP POLICY IF EXISTS "Admins can upload question images" ON storage.objects;
CREATE POLICY "Admins can upload question images" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'question-images' AND public.is_admin());

-- Must show 4 or more rows: the rules above.
SELECT policyname, cmd FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname ILIKE '%question%' ORDER BY 1;
