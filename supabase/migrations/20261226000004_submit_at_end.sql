-- Exam setting: students cannot submit before their time is over. Safe to run twice.
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS submit_only_at_end boolean NOT NULL DEFAULT false;
