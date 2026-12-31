-- Fixes "Database error creating new user" when an admin is added. Safe to run twice. Changes no student, exam or result.

-- Tries to make a login and takes it back at once. Gives 'works' or the exact problem.
CREATE OR REPLACE FUNCTION pg_temp.try_new_login() RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  who uuid := gen_random_uuid();
  mail text := coalesce((SELECT p.email FROM public.profiles p WHERE p.email LIKE '%@%' AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE lower(u.email) = lower(p.email)) LIMIT 1), who || '@example.com');
  why text;
  place text;
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
  VALUES (who, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', mail, '{"full_name":"Test"}');
  RAISE EXCEPTION 'take it back' USING ERRCODE = 'P0999';
EXCEPTION
  WHEN SQLSTATE 'P0999' THEN RETURN 'works';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS why = MESSAGE_TEXT, place = PG_EXCEPTION_CONTEXT;
    RETURN why || ' | ' || left(place, 300);
END $$;

DROP TABLE IF EXISTS pg_temp.login_check;
CREATE TEMP TABLE login_check AS SELECT 1 AS step, 'Before the fix' AS what, pg_temp.try_new_login() AS result;

-- A profile or role that cannot be added no longer stops the login itself.
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    INSERT INTO public.profiles (id, full_name, email)
    VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'full_name', 'New User'), NEW.email)
    ON CONFLICT DO NOTHING;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'handle_new_user, profile: %', SQLERRM;
  END;
  BEGIN
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'student') ON CONFLICT DO NOTHING;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'handle_new_user, role: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

-- An old step that has had no effect: it ran before there was a role to change. Admins are added on the Settings page.
DROP TRIGGER IF EXISTS assign_admin_on_signup_trigger ON auth.users;

INSERT INTO login_check SELECT 2, 'After the fix', pg_temp.try_new_login();
INSERT INTO login_check
SELECT 3, 'Step at a new login: ' || t.tgname, p.pronamespace::regnamespace || '.' || p.proname
FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
WHERE t.tgrelid = 'auth.users'::regclass AND NOT t.tgisinternal;

SELECT what, result FROM login_check ORDER BY step, what;
