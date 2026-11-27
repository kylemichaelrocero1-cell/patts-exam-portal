-- =====================================================================
-- 173 — an instructor chooses how many violations lock a paper
--
-- Run in the Supabase SQL editor (runs as postgres). Idempotent. Needs 145.
-- Run it BEFORE the frontend that comes with it: the student and instructor
-- screens select violation_limit, and PostgREST refuses a select that names
-- a missing column — the exam list would fail.
--
-- Every paper locked at 4 violations (and again at 8, 12, ...). Now each
-- paper says its own number, 1 to 20, or 0: violations are still recorded
-- but the paper never locks itself. Every existing paper starts at 4, so
-- nothing changes until its instructor changes it. Practice papers
-- (unlimited retakes) still never lock.
--
--   1. assessments.violation_limit (students read it, instructors set it).
--   2. A copy of a paper keeps it: duplicate_paper() and
--      duplicate_assessment() list the columns they copy.
-- =====================================================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                   AND table_name = 'assessments' AND column_name = 'grade_base_ae') THEN
    RAISE EXCEPTION 'Run sql/145 first. Nothing was changed.';
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 1. The setting
-- ---------------------------------------------------------------------
ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS violation_limit smallint NOT NULL DEFAULT 4
    CONSTRAINT assessments_violation_limit_chk CHECK (violation_limit BETWEEN 0 AND 20);
COMMENT ON COLUMN public.assessments.violation_limit IS
  'How many violations lock a sitting, again at each multiple. 0: recorded, never locked. Practice papers never lock.';

GRANT SELECT (violation_limit) ON public.assessments TO anon, authenticated;
GRANT INSERT (violation_limit), UPDATE (violation_limit) ON public.assessments TO authenticated;

-- ---------------------------------------------------------------------
-- 2. A copy keeps it (the rest of each function is as in 145)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.duplicate_paper(
  p_source_id            uuid,
  p_new_title            text,
  p_target_section       text,
  p_target_instructor_id uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me    uuid := auth.uid();
  v_owner uuid := coalesce(p_target_instructor_id, auth.uid());
  v_new   uuid;
BEGIN
  IF v_me IS NULL OR NOT EXISTS (SELECT 1 FROM public.instructors i WHERE i.id = v_me) THEN
    RAISE EXCEPTION 'Only a signed-in instructor can duplicate a paper.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.assessments a
     WHERE a.id = p_source_id
       AND (a.instructor_id = v_me
            OR EXISTS (SELECT 1 FROM public.exam_shares s
                        WHERE s.exam_id = a.id AND s.shared_with = v_me))
  ) THEN
    RAISE EXCEPTION 'You can duplicate only a paper you own or one shared with you.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.instructors i WHERE i.id = v_owner) THEN
    RAISE EXCEPTION 'The instructor to give the copy to was not found.' USING ERRCODE = '22023';
  END IF;
  IF btrim(coalesce(p_new_title, '')) = '' OR btrim(coalesce(p_target_section, '')) = '' THEN
    RAISE EXCEPTION 'The copy needs a title and a section.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.assessments
    (kind, title, description, target_section, instructor_id, is_open,
     opens_at, closes_at, duration_minutes, exam_password, has_password,
     allow_retakes, show_answers, score_policy, review_shows_key,
     shuffle_choices, shuffle_questions, uses_sets, grade_base, grade_base_ae, violation_limit)
  SELECT a.kind, btrim(p_new_title), a.description, btrim(p_target_section), v_owner, false,
         NULL, NULL, a.duration_minutes, a.exam_password, a.has_password,
         a.allow_retakes, a.show_answers, a.score_policy, a.review_shows_key,
         a.shuffle_choices, a.shuffle_questions, a.uses_sets, a.grade_base, a.grade_base_ae, a.violation_limit
    FROM public.assessments a
   WHERE a.id = p_source_id
  RETURNING id INTO v_new;

  INSERT INTO public.questions
    (exam_id, assessment_id, question_number, question_text, question_type,
     category, choices, correct_answer, correct_answers, image_url,
     marks, work_given, work_variable, work_rubric, set_label, accepted_answers)
  SELECT v_new, v_new, q.question_number, q.question_text, q.question_type,
         q.category, q.choices, q.correct_answer, q.correct_answers, q.image_url,
         q.marks, q.work_given, q.work_variable, q.work_rubric, q.set_label, q.accepted_answers
    FROM public.questions q
   WHERE q.exam_id = p_source_id OR q.assessment_id = p_source_id;

  RETURN v_new;
END $$;

CREATE OR REPLACE FUNCTION public.duplicate_assessment(
  p_source_id      uuid,
  p_new_title      text,
  p_target_section text,
  p_allow_retakes  boolean DEFAULT true,
  p_show_answers   boolean DEFAULT true,
  p_score_policy   text    DEFAULT 'latest'
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.assessments a
    WHERE a.id = p_source_id
      AND (a.instructor_id = auth.uid()
           OR EXISTS (SELECT 1 FROM public.exam_shares s
                      WHERE s.exam_id = a.id AND s.shared_with = auth.uid()))
  ) THEN
    RAISE EXCEPTION 'You do not have access to this assessment';
  END IF;

  INSERT INTO public.assessments
    (kind, title, description, target_section, instructor_id, is_open,
     duration_minutes, exam_password, has_password,
     allow_retakes, show_answers, score_policy, shuffle_choices, shuffle_questions, grade_base, grade_base_ae, violation_limit)
  SELECT a.kind, p_new_title, a.description, p_target_section, auth.uid(), false,
         a.duration_minutes, a.exam_password, a.has_password,
         p_allow_retakes, p_show_answers, p_score_policy,
         a.shuffle_choices, a.shuffle_questions, a.grade_base, a.grade_base_ae, a.violation_limit
  FROM public.assessments a WHERE a.id = p_source_id
  RETURNING id INTO new_id;

  INSERT INTO public.questions
    (exam_id, assessment_id, question_number, question_text, question_type,
     category, choices, correct_answer, correct_answers, image_url,
     marks, work_given, work_variable, work_rubric)
  SELECT new_id, new_id, q.question_number, q.question_text, q.question_type,
         q.category, q.choices, q.correct_answer, q.correct_answers, q.image_url,
         coalesce(q.marks, 1), q.work_given, q.work_variable, q.work_rubric
  FROM public.questions q WHERE q.exam_id = p_source_id;

  RETURN new_id;
END $$;

COMMIT;

-- =====================================================================
-- VERIFY — every column should read true
-- =====================================================================
SELECT
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
            AND table_name = 'assessments' AND column_name = 'violation_limit')       AS column_exists,
  has_column_privilege('anon', 'public.assessments', 'violation_limit', 'SELECT')    AS students_read_it,
  NOT has_column_privilege('anon', 'public.assessments', 'violation_limit', 'UPDATE') AS students_cannot_change_it,
  has_column_privilege('authenticated', 'public.assessments', 'violation_limit', 'UPDATE') AS instructors_set_it,
  pg_get_functiondef('public.duplicate_paper(uuid,text,text,uuid)'::regprocedure) LIKE '%a.violation_limit%' AS duplicate_paper_keeps_it,
  pg_get_functiondef('public.duplicate_assessment(uuid,text,text,boolean,boolean,text)'::regprocedure) LIKE '%a.violation_limit%' AS duplicate_assessment_keeps_it;
