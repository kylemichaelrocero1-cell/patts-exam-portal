-- =====================================================================
-- 178 — a student is known by their own session: logging in happens in
--       the database, and the public key reads and writes only the
--       signed-in student's own rows
--
-- Run in the Supabase SQL editor (runs as postgres). Idempotent.
-- Needs 095, 103 and 115.
--
-- DEPLOY THE FRONTEND FIRST, then run this when no paper is being sat.
-- The frontend that comes with it logs in through student_login() and
-- sends the student's session token with every API request, in an
-- x-patts-session header; until this has run it falls back to the old
-- login, so it works before and after. A tab still open on an older build
-- cannot log in or save a sitting once this has run — a refresh fixes it.
--
-- Students are not Supabase Auth users: every request from a student's
-- browser arrives as the same `anon` role, and RLS could not tell one
-- student from another. Their session token (users.session_token, minted
-- at login, sql/020) already proves who they are to every gate function;
-- this file lets row policies use it too.
--
--   1. student_from_request(): the student whose current session token
--      came with this request.
--   2. student_login(email, student id): the pair is checked here, a new
--      session is started, and the student and token come back. After ten
--      wrong tries for one email in ten minutes it asks them to wait.
--   3. users: the public key reads only the signed-in student's own row
--      (id, name, sections, course) and writes nothing.
--   4. live_sessions: a student adds and changes only their own sittings,
--      and only the columns the exam screen writes. The rows stay readable
--      for the Realtime lock/unlock messages, without the answers, flags or
--      name; a student's own sitting comes back whole from my_sitting().
--   5. results, review_attempts, lesson_progress: the student's own rows.
--   6. A paper is filed only for the student whose session it is, or by
--      one of the paper's instructors (Force Submit, a Trash restore).
--   7. A paper's password: twenty wrong tries in ten minutes and it asks
--      them to wait. verify_exam_password() is no longer callable from the
--      API; unlock_assessment() still uses it inside.
--
-- The dashboard (authenticated) and the SECURITY DEFINER functions are not
-- affected by 3–5.
-- =====================================================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = 'live_session_guard') THEN
    RAISE EXCEPTION 'Run sql/103 first.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = 'filed_after_admission') THEN
    RAISE EXCEPTION 'Run sql/115 first.';
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 1. Who is asking
-- ---------------------------------------------------------------------
-- PostgREST hands every request's headers to Postgres as JSON in
-- request.headers, names lower-cased. Realtime and the SQL editor set no
-- such thing, and get NULL.
CREATE INDEX IF NOT EXISTS users_session_token_idx
  ON public.users (session_token) WHERE session_token IS NOT NULL;

CREATE OR REPLACE FUNCTION public.student_from_request()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id FROM public.users u
   WHERE u.session_token IS NOT NULL
     AND u.session_token = nullif(btrim(
           nullif(current_setting('request.headers', true), '')::json ->> 'x-patts-session'), '')
   LIMIT 1;
$$;
-- Row policies run it as the caller, so the API roles need EXECUTE. It only
-- ever answers with the caller's own id.
REVOKE ALL ON FUNCTION public.student_from_request() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.student_from_request() TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Logging in, and how many wrong tries
-- ---------------------------------------------------------------------
-- Written and read only by the functions below. No API role has any
-- privilege on it.
CREATE TABLE IF NOT EXISTS public.failed_attempts (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind        text NOT NULL CHECK (kind IN ('login', 'password')),
  attempt_key text NOT NULL,
  failed_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS failed_attempts_lookup
  ON public.failed_attempts (kind, attempt_key, failed_at);
ALTER TABLE public.failed_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.failed_attempts FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.too_many_failures(p_kind text, p_key text, p_limit integer)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT count(*) >= p_limit FROM public.failed_attempts f
   WHERE f.kind = p_kind AND f.attempt_key = p_key
     AND f.failed_at > now() - interval '10 minutes';
$$;

CREATE OR REPLACE FUNCTION public.note_failure(p_kind text, p_key text)
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.failed_attempts (kind, attempt_key) VALUES (p_kind, p_key);
  DELETE FROM public.failed_attempts WHERE failed_at < now() - interval '1 day';
$$;
REVOKE ALL ON FUNCTION public.too_many_failures(text, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.note_failure(text, text) FROM PUBLIC, anon, authenticated;

-- The same match the login screen made against the table: the email
-- lower-cased, both trimmed. A wrong pair returns NULL (and is counted —
-- which is why it returns rather than raises: a raise would undo the count).
CREATE OR REPLACE FUNCTION public.student_login(p_email text, p_code text)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(p_email, ''), E' \t\r\n'));
  v_code  text := btrim(coalesce(p_code, ''), E' \t\r\n');
  v_user  public.users%ROWTYPE;
  v_token text;
BEGIN
  IF v_email = '' OR v_code = '' THEN
    RETURN NULL;
  END IF;
  IF public.too_many_failures('login', v_email, 10) THEN
    RAISE EXCEPTION 'Too many attempts. Wait ten minutes and try again.'
      USING ERRCODE = 'P0001', HINT = 'too_many_attempts';
  END IF;

  SELECT * INTO v_user FROM public.users u
   WHERE u.student_email = v_email AND u.student_code = v_code
   LIMIT 1;
  IF NOT FOUND THEN
    PERFORM public.note_failure('login', v_email);
    RETURN NULL;
  END IF;

  -- One session per student: this replaces the token any other device holds.
  v_token := gen_random_uuid()::text;
  UPDATE public.users SET session_token = v_token WHERE id = v_user.id;
  DELETE FROM public.failed_attempts WHERE kind = 'login' AND attempt_key = v_email;

  RETURN jsonb_build_object(
    'id',            v_user.id,
    'full_name',     v_user.full_name,
    'section',       v_user.section,
    'student_email', v_user.student_email,
    'course',        v_user.course,
    'session_token', v_token);
END $$;
REVOKE ALL ON FUNCTION public.student_login(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.student_login(text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. users: the student's own row, read only
-- ---------------------------------------------------------------------
REVOKE ALL ON public.users FROM anon;
GRANT SELECT (id, full_name, section, course) ON public.users TO anon;

DROP POLICY IF EXISTS users_anon_update ON public.users;
DROP POLICY IF EXISTS users_anon_select ON public.users;
CREATE POLICY users_anon_select ON public.users
  FOR SELECT TO anon
  USING (id = (SELECT public.student_from_request()));

-- ---------------------------------------------------------------------
-- 4. live_sessions
-- ---------------------------------------------------------------------
-- Readable: every column but these five, built from the live column list so
-- a column added later stays readable unless it is named here (as in 103).
-- Writable: exactly what the exam screen sends (ExamBoard.jsx,
-- retakes.js restartPatch). A new column the exam screen writes must be
-- added to the grant below, or the write is refused.
DO $$
DECLARE cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO cols
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'live_sessions'
     AND column_name NOT IN ('answers_json', 'essay_answers_json', 'work_answers_json',
                             'violation_log', 'student_name');
  EXECUTE 'REVOKE ALL ON public.live_sessions FROM anon';
  EXECUTE format('GRANT SELECT (%s) ON public.live_sessions TO anon', cols);
END $$;
GRANT INSERT (student_id, exam_id, student_name, status, violation_count, answers_count)
  ON public.live_sessions TO anon;
GRANT UPDATE (status, answers_count, violation_count, violation_log, answers_json,
              essay_answers_json, work_answers_json, exam_set, created_at, updated_at)
  ON public.live_sessions TO anon;

-- Realtime delivers a row only to a role whose SELECT policy lets it see the
-- row, and it carries no request headers — so the read policy stays open
-- to every row, and what is private is kept out by the column grant above.
DROP POLICY IF EXISTS live_sessions_anon_insert ON public.live_sessions;
DROP POLICY IF EXISTS live_sessions_anon_update ON public.live_sessions;
CREATE POLICY live_sessions_anon_insert ON public.live_sessions
  FOR INSERT TO anon
  WITH CHECK (student_id = (SELECT public.student_from_request()));
CREATE POLICY live_sessions_anon_update ON public.live_sessions
  FOR UPDATE TO anon
  USING (student_id = (SELECT public.student_from_request()))
  WITH CHECK (student_id = (SELECT public.student_from_request()));

-- The whole sitting, for the student it belongs to: the exam screen resumes
-- from it on another device.
CREATE OR REPLACE FUNCTION public.my_sitting(p_paper_id uuid, p_student_id uuid, p_session_token text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_student uuid;
  v_row     jsonb;
BEGIN
  v_student := public.student_from_token(p_student_id, p_session_token);
  IF v_student IS NULL THEN
    RAISE EXCEPTION 'Your session has expired. Please log in again.' USING ERRCODE = '28000';
  END IF;
  SELECT to_jsonb(ls) INTO v_row
    FROM public.live_sessions ls
   WHERE ls.student_id = v_student AND ls.exam_id = p_paper_id
   ORDER BY ls.updated_at DESC NULLS LAST
   LIMIT 1;
  RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION public.my_sitting(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_sitting(uuid, uuid, text) TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. results, review_attempts, lesson_progress: the student's own rows
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS results_anon_select ON public.results;
CREATE POLICY results_anon_select ON public.results
  FOR SELECT TO anon
  USING (student_id = (SELECT public.student_from_request()));

DROP POLICY IF EXISTS review_attempts_anon_select ON public.review_attempts;
CREATE POLICY review_attempts_anon_select ON public.review_attempts
  FOR SELECT TO anon
  USING (student_id = (SELECT public.student_from_request()));

DROP POLICY IF EXISTS lesson_progress_anon_select ON public.lesson_progress;
DROP POLICY IF EXISTS lesson_progress_anon_insert ON public.lesson_progress;
DROP POLICY IF EXISTS lesson_progress_anon_update ON public.lesson_progress;
CREATE POLICY lesson_progress_anon_select ON public.lesson_progress
  FOR SELECT TO anon
  USING (student_id = (SELECT public.student_from_request()));
CREATE POLICY lesson_progress_anon_insert ON public.lesson_progress
  FOR INSERT TO anon
  WITH CHECK (student_id = (SELECT public.student_from_request()));
CREATE POLICY lesson_progress_anon_update ON public.lesson_progress
  FOR UPDATE TO anon
  USING (student_id = (SELECT public.student_from_request()))
  WITH CHECK (student_id = (SELECT public.student_from_request()));
REVOKE DELETE ON public.lesson_progress FROM anon;

-- ---------------------------------------------------------------------
-- 6. A paper is filed for the student whose session it is
-- ---------------------------------------------------------------------
-- submit_assessment() is SECURITY DEFINER and takes the student's id as a
-- parameter. This holds every paper it files to the caller: the API role
-- the request came in as is still `role` inside a definer function. The
-- SQL editor, content loaders and the service role are not held to it.
CREATE OR REPLACE FUNCTION public.filed_by_the_student()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role  text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
                           current_setting('role', true));
  -- Through jsonb: review_attempts has no exam_id column (sql/118).
  v_paper uuid := coalesce((to_jsonb(NEW) ->> 'assessment_id')::uuid, (to_jsonb(NEW) ->> 'exam_id')::uuid);
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;
  -- The paper's instructors: Force Submit, a scored upload, a Trash restore.
  IF auth.uid() IS NOT NULL AND public.can_manage_paper(v_paper) THEN
    RETURN NEW;
  END IF;
  IF NEW.student_id IS NOT NULL AND NEW.student_id = public.student_from_request() THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Your session has expired. Please log in again.' USING ERRCODE = '28000';
END $$;
REVOKE ALL ON FUNCTION public.filed_by_the_student() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS results_filed_by_the_student ON public.results;
CREATE TRIGGER results_filed_by_the_student
  BEFORE INSERT ON public.results
  FOR EACH ROW EXECUTE FUNCTION public.filed_by_the_student();
DROP TRIGGER IF EXISTS review_attempts_filed_by_the_student ON public.review_attempts;
CREATE TRIGGER review_attempts_filed_by_the_student
  BEFORE INSERT ON public.review_attempts
  FOR EACH ROW EXECUTE FUNCTION public.filed_by_the_student();

-- ---------------------------------------------------------------------
-- 7. A paper's password
-- ---------------------------------------------------------------------
-- As in sql/020, with wrong tries counted per student per paper.
CREATE OR REPLACE FUNCTION public.unlock_assessment(
  p_assessment_id uuid,
  p_password      text,
  p_student_id    uuid,
  p_session_token text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_student uuid;
  v_key     text;
BEGIN
  v_student := public.student_from_token(p_student_id, p_session_token);
  IF v_student IS NULL THEN
    RAISE EXCEPTION 'Your session has expired. Please log in again.'
      USING ERRCODE = '28000';
  END IF;

  v_key := p_assessment_id::text || ':' || v_student::text;
  IF public.too_many_failures('password', v_key, 20) THEN
    RAISE EXCEPTION 'Too many attempts. Wait ten minutes and try again.'
      USING ERRCODE = 'P0001', HINT = 'too_many_attempts';
  END IF;

  IF NOT public.verify_exam_password(p_assessment_id, p_password) THEN
    PERFORM public.note_failure('password', v_key);
    RETURN false;
  END IF;

  INSERT INTO public.exam_unlocks (assessment_id, student_id)
  VALUES (p_assessment_id, v_student)
  ON CONFLICT (assessment_id, student_id)
  DO UPDATE SET unlocked_at = now();
  DELETE FROM public.failed_attempts WHERE kind = 'password' AND attempt_key = v_key;

  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.unlock_assessment(uuid, text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unlock_assessment(uuid, text, uuid, text) TO anon, authenticated;

-- Every overload, by name.
DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname = 'verify_exam_password'
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;

COMMIT;

-- =====================================================================
-- VERIFY — one row, every column true.
-- =====================================================================
SELECT
  NOT has_column_privilege('anon', 'public.users', 'student_email', 'SELECT')
  AND NOT has_column_privilege('anon', 'public.users', 'student_code', 'SELECT')
  AND NOT has_column_privilege('anon', 'public.users', 'session_token', 'UPDATE')      AS logins_not_readable,
  has_function_privilege('anon', 'public.student_login(text, text)', 'EXECUTE')
  AND has_function_privilege('anon', 'public.my_sitting(uuid, uuid, text)', 'EXECUTE') AS students_can_log_in,
  NOT has_column_privilege('anon', 'public.live_sessions', 'answers_json', 'SELECT')
  AND NOT has_column_privilege('anon', 'public.live_sessions', 'work_answers_json', 'SELECT')
  AND has_column_privilege('anon', 'public.live_sessions', 'status', 'SELECT')
  AND has_column_privilege('anon', 'public.live_sessions', 'answers_json', 'UPDATE')
  AND NOT has_column_privilege('anon', 'public.live_sessions', 'student_id', 'UPDATE') AS sittings_private,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND 'anon' = ANY (roles)
      AND tablename IN ('users', 'live_sessions', 'results', 'review_attempts', 'lesson_progress')
      AND coalesce(qual, with_check) LIKE '%student_from_request%') = 8          AS own_rows_only,
  (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal
      AND tgname IN ('results_filed_by_the_student', 'review_attempts_filed_by_the_student')) = 2
                                                                                AS filed_by_the_student_on,
  NOT has_table_privilege('anon', 'public.failed_attempts', 'SELECT')
  AND NOT has_function_privilege('anon', 'public.verify_exam_password(uuid, text)', 'EXECUTE')
                                                                                AS passwords_not_guessable;
