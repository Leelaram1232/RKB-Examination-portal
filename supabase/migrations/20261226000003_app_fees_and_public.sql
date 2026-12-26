-- Exams shared by the website and the RKB app, and what RKB app students pay. Safe to run twice.

-- An exam linked to an app test is only for the app's students, unless this is on.
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS public_registration boolean NOT NULL DEFAULT false;
-- Paid exams: the fee for RKB app students, in rupees. 0 = free for them.
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS app_student_fee numeric NOT NULL DEFAULT 0 CHECK (app_student_fee >= 0);

-- Set when someone who registered on the website is an RKB app student (students.id in the app).
ALTER TABLE public.registrations ADD COLUMN IF NOT EXISTS app_student_id uuid;
-- The student price can be used once per exam.
CREATE UNIQUE INDEX IF NOT EXISTS registrations_exam_app_student_key
  ON public.registrations (exam_id, app_student_id) WHERE app_student_id IS NOT NULL;

-- The payment functions save 'completed', which the first version of this rule did not allow.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'public.registrations'::regclass AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%payment_status%' AND pg_get_constraintdef(oid) NOT LIKE '%completed%'
  LOOP
    EXECUTE format('ALTER TABLE public.registrations DROP CONSTRAINT %I', c.conname);
    EXECUTE format('ALTER TABLE public.registrations ADD CONSTRAINT %I CHECK (payment_status IN (''not_required'', ''pending'', ''success'', ''completed'', ''failed''))', c.conname);
  END LOOP;
END $$;
