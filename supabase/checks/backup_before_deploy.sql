-- Copies the important tables into a private schema inside the same database (not reachable from the website).
-- Run once in the exam portal's SQL Editor before applying migrations. It stops if the backup already exists.
-- It uses extra database space; after everything works, remove it with:  DROP SCHEMA backup_20261226 CASCADE;
CREATE SCHEMA backup_20261226;
REVOKE ALL ON SCHEMA backup_20261226 FROM PUBLIC, anon, authenticated;
CREATE TABLE backup_20261226.exams           AS TABLE public.exams;
CREATE TABLE backup_20261226.questions       AS TABLE public.questions;
CREATE TABLE backup_20261226.question_images AS TABLE public.question_images;
CREATE TABLE backup_20261226.profiles        AS TABLE public.profiles;
CREATE TABLE backup_20261226.registrations   AS TABLE public.registrations;
CREATE TABLE backup_20261226.exam_sessions   AS TABLE public.exam_sessions;
CREATE TABLE backup_20261226.student_answers AS TABLE public.student_answers;
CREATE TABLE backup_20261226.results         AS TABLE public.results;
SELECT (SELECT count(*) FROM backup_20261226.results) AS results_saved,
       (SELECT count(*) FROM public.results)          AS results_now;
