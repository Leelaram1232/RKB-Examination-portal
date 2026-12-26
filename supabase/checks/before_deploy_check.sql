-- READ ONLY. Paste into the exam portal's Supabase SQL Editor and run. Changes nothing.
-- Run each part on its own.

-- 1) Which updates are already on the live database? Every row should say true before deploying functions.
SELECT * FROM (VALUES
  ('20261117000001 storage policies',      EXISTS (SELECT 1 FROM pg_policies
     WHERE schemaname = 'storage' AND policyname = 'Admins can update student files')),
  ('20261117000002 login_attempts',        to_regclass('public.login_attempts') IS NOT NULL),
  ('20261118000001 one result per session', to_regclass('public.results_session_id_key') IS NOT NULL),
  ('20261118000001 registration counters', to_regclass('public.registration_counters') IS NOT NULL),
  ('20261118000001 exams.rank_tie_break',  EXISTS (SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'exams' AND column_name = 'rank_tie_break')),
  ('20261118000002 private uploads',       NOT EXISTS (SELECT 1 FROM storage.buckets
     WHERE id IN ('student-uploads', 'question-uploads') AND public)),
  ('20261118000003 audit log',             to_regclass('public.admin_audit_log') IS NOT NULL),
  ('20261118000003 exams.shuffle_options', EXISTS (SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'exams' AND column_name = 'shuffle_options')),
  ('20261226000001 app connection',       to_regclass('public.app_exam_sync') IS NOT NULL),
  ('20261226000002 exam formats',         EXISTS (SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'questions' AND column_name = 'negative_marks'))
) AS t(update_name, applied);

-- 2) Is email forced to be unique? This must return NO rows, or brothers and sisters cannot share one email.
SELECT indexname, indexdef FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'profiles' AND indexdef ILIKE 'CREATE UNIQUE%email%';

-- 3) Run after the updates in part 1. Exams whose questions carry different marks from the exam's own setting (the old "always 4" problem).
SELECT e.exam_name, e.exam_date, e.marks_per_question AS exam_setting, q.marks AS question_marks, count(*) AS questions
FROM public.questions q JOIN public.exams e ON e.id = q.exam_id
WHERE q.marks IS DISTINCT FROM e.marks_per_question AND q.negative_marks IS NULL -- NULL = the exam has no JEE / EAPCET format
GROUP BY 1, 2, 3, 4 ORDER BY e.exam_date DESC;

-- 4) Exams where students were told one deduction per wrong answer but another was scored
--    (the old exam form saved the typed value where scoring did not look).
SELECT exam_name, exam_date, negative_mark_value AS shown_to_students, marks_per_wrong AS really_deducted, results_published
FROM public.exams
WHERE negative_marking AND marks_per_wrong IS DISTINCT FROM negative_mark_value
ORDER BY exam_date DESC;
