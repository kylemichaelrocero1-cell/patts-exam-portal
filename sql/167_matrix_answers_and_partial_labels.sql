-- =====================================================================
-- 167 — a matrix is marked entry by entry, and a ∂ label is a label
--
-- Run in the Supabase SQL editor (runs as postgres). Safe to run twice.
-- Needs 105, 116 and 123 (all live); checks and refuses without them.
-- Run it BEFORE the frontend that comes with it: that frontend puts ∂ and
-- matrices on the maths keyboard, and the database must already read both.
-- Nothing on a paper that exists changes mark: no paper has a matrix item,
-- and no student could type ∂ before the keyboard had it.
--
-- 1. A MATRIX ANSWER. A worked_solution item may now have
--
--      work_rubric: {"mode":"matrix",
--                    "steps":[{"latex":"\begin{bmatrix}-6&15\\7&22\end{bmatrix}","marks":2}],
--                    "accept":[…], "partial":true}
--
--    The student builds the matrix with the keyboard's matrix keys and
--    types each entry. mark_matrix() reads the last line written:
--
--      * the answer is what follows the last "=", so "A + B =" in front of
--        it is not marked, and must then be ONE matrix — bmatrix, pmatrix,
--        matrix (in \left[ \right] or not), Bmatrix, smallmatrix or array.
--        2[…] or […] + […] is the question, not an answer;
--      * it must be the key's size: as many rows, each as long;
--      * each entry is compared by VALUE when both are numbers — 1/2,
--        \frac{1}{2} and 0.5 are one entry, (-6) is -6 — and otherwise as
--        the marker compares any typed answer (normalize_math, brackets
--        that change nothing);
--      * every entry right earns the item's points. With "partial", some
--        right earn their share of them, rounded DOWN to the half point —
--        3 of 4 right on a 2-point item is 1.5 — so a matrix with an entry
--        wrong never earns full marks. Without it the item is all or
--        nothing. Nothing is ever taken away.
--
--    The reason says how many entries were right, never which or what.
--    The exam screen learns only the mode (get_exam_questions, 042), and
--    draws one maths box as it does for any typed answer.
--
-- 2. A ∂ LABEL. "∂z/∂x = 2xy" is set aside like "dz/dx = 2xy" always was,
--    so a key with no label marks the value: ∂z/∂x, ∂²f/∂x², ∂²f/∂y∂x,
--    (∂/∂x)f and ∂z/∂x written with a slash. Only the set-aside pattern
--    (math_label_lhs_pattern, 032) changes; the label rule (math_label)
--    does not judge a ∂ label, so a key that has one still judges none.
--
-- JS twins: src/lib/matrixAnswer.js and LABEL_LHS in
-- src/lib/mathNormalize.js; sql/test/matrix_answers.test.mjs runs both.
-- =====================================================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = 'mark_quantities'
                   AND p.prosrc LIKE '%quantity_value_near%') THEN
    RAISE EXCEPTION 'Run sql/105 and sql/123 first. Nothing was changed.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = 'question_in_set') THEN
    RAISE EXCEPTION 'Run sql/116 first. Nothing was changed.';
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 1. A ∂ label is set aside as a d label is (032's pattern, three more
--    shapes). Read on lower-cased text with its spaces gone, so
--    \frac{\partial z}{\partial x} arrives as \frac{\partialz}{\partialx}.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.math_label_lhs_pattern()
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT '^('
    || '[a-z]''*(\(([a-z]|-?[0-9]+(\.[0-9]+)?)\))?'
    || '|[a-z]\^\{?\([0-9]+\)\}?(\(([a-z]|-?[0-9]+(\.[0-9]+)?)\))?'
    || '|\\frac\{d\^?[0-9]*[a-z]\}\{d[a-z]\^?[0-9]*\}'
    || '|d(\^[0-9]+)?[a-z]/\(?d[a-z](\^[0-9]+)?\)?'
    || '|\\frac\{d(\^[0-9]+)?\}\{d[a-z](\^[0-9]+)?\}[a-z](\([a-z]\))?'
    -- 167: ∂z/∂x, ∂²f/∂x², ∂²f/∂y∂x; (∂/∂x)f(x,y); ∂z/∂x with a slash.
    || '|\\frac\{\\partial(\^[0-9]+)?[a-z]\}\{(\\partial[a-z](\^[0-9]+)?)+\}'
    || '|\\frac\{\\partial(\^[0-9]+)?\}\{(\\partial[a-z](\^[0-9]+)?)+\}[a-z](\([a-z](,[a-z])*\))?'
    || '|\\partial(\^[0-9]+)?[a-z]/\(?(\\partial[a-z](\^[0-9]+)?)+\)?'
    || ')=';
$$;

-- ---------------------------------------------------------------------
-- 2. Reading a matrix
-- ---------------------------------------------------------------------
-- The rows of the matrix a line ends with, each a list of its entries as
-- typed (spaces gone), or NULL when the answer is not one matrix.
CREATE OR REPLACE FUNCTION public.matrix_cells(p_text text)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  t    text := replace(coalesce(p_text, ''), '−', '-');
  m    text[];
  rows text[];
  r    text;
  out  jsonb := '[]'::jsonb;
BEGIN
  -- What follows the last "=": a label in front is not marked.
  t := regexp_replace(t, '^.*=', '');
  -- An empty cell, as the keyboard leaves it.
  t := replace(t, '\placeholder{}', '');
  -- Rows break at \\ (or \cr). Taken out first: the space the keyboard
  -- writes after \\ would otherwise read as the LaTeX space "\ ".
  t := replace(t, '\\', chr(1));
  t := regexp_replace(t, '\\cr(?![a-zA-Z])', chr(1), 'g');
  t := regexp_replace(t, '\\(left|right)(?![a-zA-Z])', '', 'g');
  t := regexp_replace(t, '\\[,;:!> ]|\\q?quad(?![a-zA-Z])|\s+', '', 'g');
  m := regexp_match(t, '^(?:\[|\(|\\lbrack)?\\begin\{(matrix|pmatrix|bmatrix|Bmatrix|smallmatrix)\}(.*)\\end\{\1\}(?:\]|\)|\\rbrack)?$');
  IF m IS NULL THEN
    m := regexp_match(t, '^(?:\[|\(|\\lbrack)?\\begin\{(array)\}\{[^{}]*\}(.*)\\end\{array\}(?:\]|\)|\\rbrack)?$');
  END IF;
  IF m IS NULL OR position('\begin' in m[2]) > 0 THEN RETURN NULL; END IF;
  rows := string_to_array(m[2], chr(1));
  -- A \\ at the very end starts no row.
  WHILE cardinality(rows) > 0 AND rows[cardinality(rows)] = '' LOOP
    rows := rows[1:cardinality(rows) - 1];
  END LOOP;
  IF cardinality(rows) = 0 THEN RETURN NULL; END IF;
  FOREACH r IN ARRAY rows LOOP
    -- An empty row is one empty entry, not none.
    out := out || jsonb_build_array(CASE WHEN r = '' THEN '[""]'::jsonb
                                         ELSE to_jsonb(string_to_array(r, '&')) END);
  END LOOP;
  RETURN out;
END $$;

-- An entry as a number: 6, -6, (-6), 4.5, \frac{9}{2}, \frac{-9}{2}, 9/2.
CREATE OR REPLACE FUNCTION public.matrix_entry_number(p text)
RETURNS numeric
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  t text := btrim(coalesce(p, ''));
  n numeric;
  m text[];
BEGIN
  IF t = '' THEN RETURN NULL; END IF;
  IF left(t, 1) = '(' AND public.math_close(t, 1) = length(t) THEN
    t := substring(t from 2 for length(t) - 2);
  END IF;
  n := public.math_as_number(t);
  IF n IS NOT NULL THEN RETURN n; END IF;
  m := regexp_match(t, '^(-?)([0-9]+(?:\.[0-9]+)?)/([0-9]+(?:\.[0-9]+)?)$');
  IF m IS NOT NULL AND m[3]::numeric <> 0 THEN
    RETURN (CASE WHEN m[1] = '-' THEN -1 ELSE 1 END) * m[2]::numeric / m[3]::numeric;
  END IF;
  RETURN NULL;
EXCEPTION WHEN others THEN RETURN NULL;
END $$;

-- One entry against the key's: by value when both are numbers, otherwise
-- as any typed answer is compared. A blank entry is never right.
CREATE OR REPLACE FUNCTION public.matrix_entry_equal(p_typed text, p_key text)
RETURNS boolean
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE a numeric; b numeric;
BEGIN
  IF coalesce(btrim(p_typed), '') = '' OR coalesce(btrim(p_key), '') = '' THEN RETURN false; END IF;
  a := public.matrix_entry_number(p_typed);
  b := public.matrix_entry_number(p_key);
  IF a IS NOT NULL AND b IS NOT NULL THEN
    RETURN abs(a - b) <= 1e-9 * greatest(1, abs(a), abs(b));
  END IF;
  IF (a IS NULL) <> (b IS NULL) THEN RETURN false; END IF;
  RETURN public.math_unbracket(public.normalize_math(p_typed))
       = public.math_unbracket(public.normalize_math(p_key));
END $$;

-- ---------------------------------------------------------------------
-- 3. Marking a matrix item
-- ---------------------------------------------------------------------
-- Returns {marks, of, entries_right, entries, reason}. The reason counts
-- entries; it never names one or quotes the key.
CREATE OR REPLACE FUNCTION public.mark_matrix(p_lines jsonb, p_rubric jsonb, p_marks numeric)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  v_of    numeric := greatest(coalesce(p_marks, 0), 0);
  v_line  text;
  v_typed jsonb;
  v_key   jsonb;
  v_acc   text;
  v_part  boolean;
  v_shape boolean;
  v_right int;
  v_cells int;
  v_m     numeric;
  v_best  numeric := -1;
  v_best_right int := 0;
  v_best_cells int := 0;
  v_keyed boolean := false;
  v_sized boolean := false;
  i int;
  j int;
BEGIN
  -- THE LAST LINE ONLY, as every one-answer item (027).
  SELECT t INTO v_line
    FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p_lines) = 'array'
                                        THEN p_lines ELSE '[]'::jsonb END)
         WITH ORDINALITY AS e(t, ord)
   WHERE btrim(t) <> ''
   ORDER BY ord DESC LIMIT 1;
  IF v_line IS NULL THEN
    RETURN jsonb_build_object('marks', 0, 'of', v_of, 'reason', 'Nothing was written.');
  END IF;
  v_typed := public.matrix_cells(v_line);
  IF v_typed IS NULL THEN
    RETURN jsonb_build_object('marks', 0, 'of', v_of, 'reason',
      'Not written as a matrix. Make one with the matrix keys, then type each entry.');
  END IF;
  v_part := jsonb_typeof(p_rubric -> 'partial') = 'boolean' AND (p_rubric ->> 'partial')::boolean;

  FOREACH v_acc IN ARRAY coalesce(public.accepted_answers(p_rubric), ARRAY[]::text[]) LOOP
    v_key := public.matrix_cells(v_acc);
    CONTINUE WHEN v_key IS NULL;
    v_keyed := true;
    CONTINUE WHEN jsonb_array_length(v_key) <> jsonb_array_length(v_typed);
    v_shape := true;
    FOR i IN 0 .. jsonb_array_length(v_key) - 1 LOOP
      IF jsonb_array_length(v_key -> i) <> jsonb_array_length(v_typed -> i) THEN
        v_shape := false;
      END IF;
    END LOOP;
    CONTINUE WHEN NOT v_shape;
    v_sized := true;
    v_right := 0;
    v_cells := 0;
    FOR i IN 0 .. jsonb_array_length(v_key) - 1 LOOP
      FOR j IN 0 .. jsonb_array_length(v_key -> i) - 1 LOOP
        v_cells := v_cells + 1;
        IF public.matrix_entry_equal(v_typed -> i ->> j, v_key -> i ->> j) THEN
          v_right := v_right + 1;
        END IF;
      END LOOP;
    END LOOP;
    -- A share of the points, rounded down to the half point: below full
    -- whenever an entry is wrong.
    v_m := CASE WHEN v_right = v_cells THEN v_of
                WHEN v_part THEN floor(2 * v_of * v_right / v_cells) / 2
                ELSE 0 END;
    IF v_m > v_best OR (v_m = v_best AND v_right > v_best_right) THEN
      v_best := v_m;
      v_best_right := v_right;
      v_best_cells := v_cells;
    END IF;
  END LOOP;

  IF NOT v_keyed THEN
    RETURN jsonb_build_object('marks', 0, 'of', v_of, 'reason', 'This question has no matrix in its answer key.');
  END IF;
  IF NOT v_sized THEN
    RETURN jsonb_build_object('marks', 0, 'of', v_of, 'reason', 'The matrix is not the right size.');
  END IF;
  RETURN jsonb_build_object(
    'marks', v_best, 'of', v_of, 'entries_right', v_best_right, 'entries', v_best_cells,
    'reason', CASE WHEN v_best_right = v_best_cells THEN 'Correct answer.'
                   ELSE v_best_right || ' of ' || v_best_cells || ' entries right.' END);
END $$;

-- Helpers of the marker, not for calling from a browser.
REVOKE EXECUTE ON FUNCTION public.matrix_cells(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.matrix_entry_number(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.matrix_entry_equal(text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mark_matrix(jsonb, jsonb, numeric) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. The marker takes the matrix branch (body otherwise that of 116)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.score_worked_answers(
  p_student_id    uuid,
  p_assessment_id uuid,
  p_attempt_no    integer DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_retakes boolean; v_answers jsonb; v_attempt integer;
  v_earned numeric := 0; v_total numeric := 0; v_patch jsonb := '{}'::jsonb;
  r record; v_ok boolean; v_line text; v_reason text; v_lines jsonb; v_m jsonb;
  v_set text;
BEGIN
  SELECT allow_retakes INTO v_retakes FROM public.assessments WHERE id = p_assessment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown assessment'; END IF;

  IF v_retakes THEN
    SELECT coalesce(p_attempt_no, max(attempt_no)) INTO v_attempt
    FROM public.review_attempts
    WHERE student_id = p_student_id AND assessment_id = p_assessment_id;
    SELECT answers_json INTO v_answers FROM public.review_attempts
    WHERE student_id = p_student_id AND assessment_id = p_assessment_id
      AND attempt_no = v_attempt;
  ELSE
    SELECT answers_json INTO v_answers FROM public.results
    WHERE student_id = p_student_id AND assessment_id = p_assessment_id;
  END IF;
  IF v_answers IS NULL THEN v_answers := '{}'::jsonb; END IF;

  -- Only the set this student sat (116), and the items in every set.
  SELECT c.set_label INTO v_set FROM public.paper_set_choices c
   WHERE c.assessment_id = p_assessment_id AND c.student_id = p_student_id;

  FOR r IN
    SELECT q.id, coalesce(q.marks,1)::numeric AS marks, q.work_rubric,
           public.accepted_answers(q.work_rubric) AS accepted
    FROM public.questions q
    WHERE q.exam_id = p_assessment_id
      AND coalesce(q.question_type,'multiple_choice') = 'worked_solution'
      AND public.question_in_set(q.set_label, v_set)
  LOOP
    v_total := v_total + r.marks;
    v_lines := CASE WHEN jsonb_typeof(v_answers -> r.id::text -> 'lines') = 'array'
                    THEN v_answers -> r.id::text -> 'lines' ELSE '[]'::jsonb END;

    -- A matrix (167): read entry by entry, against every accepted matrix.
    IF r.work_rubric ->> 'mode' = 'matrix' THEN
      v_m := public.mark_matrix(v_lines, r.work_rubric, r.marks);
      v_m := jsonb_set(v_m, '{marks}', to_jsonb(least((v_m ->> 'marks')::numeric, r.marks)));
      v_earned := v_earned + (v_m ->> 'marks')::numeric;
      v_patch := v_patch || jsonb_build_object(r.id::text, jsonb_build_object(
        'type','worked', 'lines', v_lines,
        'marks', (v_m ->> 'marks')::numeric, 'of', r.marks,
        'correct', (v_m ->> 'marks')::numeric >= r.marks,
        'reason', v_m ->> 'reason'));
      CONTINUE;
    END IF;

    IF r.work_rubric ->> 'mode' = 'quantity' THEN
      v_m := public.mark_quantities(v_lines, r.work_rubric);
      v_m := jsonb_set(v_m, '{marks}', to_jsonb(least((v_m ->> 'marks')::numeric, r.marks)));
      v_earned := v_earned + (v_m ->> 'marks')::numeric;
      v_patch := v_patch || jsonb_build_object(r.id::text, jsonb_build_object(
        'type','worked', 'lines', v_lines,
        'marks', (v_m ->> 'marks')::numeric, 'of', r.marks,
        'correct', (v_m ->> 'marks')::numeric >= r.marks,
        'reason', v_m ->> 'reason', 'parts', v_m -> 'parts'));
      CONTINUE;
    END IF;

    IF r.work_rubric ->> 'mode' IN ('lines', 'logic', 'simplify', 'proof') THEN
      v_m := CASE WHEN r.work_rubric ->> 'mode' = 'lines'
                  THEN public.mark_working(v_lines, r.work_rubric)
                  ELSE public.logic_mark(v_lines, r.work_rubric || jsonb_build_object('marks', r.marks)) END;
      -- Never more than the item is worth, whatever the rubric says.
      v_m := jsonb_set(v_m, '{marks}', to_jsonb(least((v_m ->> 'marks')::numeric, r.marks)));
      v_earned := v_earned + (v_m ->> 'marks')::numeric;
      v_patch := v_patch || jsonb_build_object(r.id::text, jsonb_build_object(
        'type','worked', 'lines', v_lines,
        'marks', (v_m ->> 'marks')::numeric, 'of', r.marks,
        'correct', (v_m ->> 'marks')::numeric >= r.marks,
        'reason', v_m ->> 'reason', 'line_steps', v_m -> 'line_steps'));
      CONTINUE;
    END IF;

    v_line := NULL;
    -- THE LAST LINE ONLY — see 027. One answer is one answer.
    SELECT t INTO v_line
    FROM jsonb_array_elements_text(v_lines) WITH ORDINALITY AS e(t, ord)
    WHERE btrim(t) <> ''
    ORDER BY ord DESC LIMIT 1;

    IF r.work_rubric ->> 'mode' = 'text' THEN
      v_reason := public.text_answer_verdict(v_line, coalesce(r.accepted, ARRAY[]::text[]));
    ELSE
      v_reason := public.working_verdict(v_line, coalesce(r.accepted, ARRAY[]::text[]));
    END IF;
    v_ok := v_line IS NOT NULL AND v_reason IS NULL;

    IF v_ok THEN v_earned := v_earned + r.marks; END IF;
    v_patch := v_patch || jsonb_build_object(r.id::text, jsonb_build_object(
      'type','worked',
      'lines', v_lines,
      'marks', CASE WHEN v_ok THEN r.marks ELSE 0 END,
      'of', r.marks,
      'correct', v_ok,
      'reason', CASE WHEN v_ok THEN 'Correct answer.' ELSE v_reason END));
  END LOOP;

  IF v_retakes THEN
    UPDATE public.review_attempts
       SET answers_json = coalesce(answers_json,'{}'::jsonb) || v_patch,
           work_marks = v_earned, work_total = v_total, work_marked_at = now()
     WHERE student_id = p_student_id AND assessment_id = p_assessment_id
       AND attempt_no = v_attempt;
  ELSE
    UPDATE public.results
       SET answers_json = coalesce(answers_json,'{}'::jsonb) || v_patch,
           work_marks = v_earned, work_total = v_total, work_marked_at = now()
     WHERE student_id = p_student_id AND assessment_id = p_assessment_id;
  END IF;

  RETURN jsonb_build_object('work_marks', v_earned, 'work_total', v_total,
                            'attempt_no', v_attempt);
END $$;

COMMIT;

-- =====================================================================
-- VERIFY — one row, every column true. Look-alike matrices, not a paper's.
-- =====================================================================
WITH k AS (
  SELECT '{"mode":"matrix","steps":[{"latex":"\\begin{bmatrix}3&-1\\\\0&\\frac{5}{2}\\end{bmatrix}","marks":2}],"partial":true}'::jsonb AS rubric
)
SELECT
  public.matrix_cells('2A=\begin{bmatrix}4 & -2\\ 7 & 0\end{bmatrix}')
    = '[["4","-2"],["7","0"]]'::jsonb                                             AS reads_the_keyboards_matrix,
  public.matrix_cells('\left[\begin{matrix}4&-2\\7&0\end{matrix}\right]')
    = public.matrix_cells('\begin{pmatrix}4&-2\\7&0\end{pmatrix}')                AS any_brackets_read_alike,
  public.matrix_cells('2\begin{bmatrix}2&-1\\3.5&0\end{bmatrix}') IS NULL         AS an_unworked_product_is_not_an_answer,
  public.matrix_entry_equal('5/2', '\frac{5}{2}') AND public.matrix_entry_equal('2.5', '\frac{5}{2}')
    AND NOT public.matrix_entry_equal('-2.5', '\frac{5}{2}')                      AS entries_by_value,
  (public.mark_matrix('["\\begin{bmatrix}3 & -1\\\\ 0 & 2.5\\end{bmatrix}"]'::jsonb, k.rubric, 2) ->> 'marks')::numeric = 2
    AND (public.mark_matrix('["\\begin{bmatrix}3 & 1\\\\ 0 & 2.5\\end{bmatrix}"]'::jsonb, k.rubric, 2) ->> 'marks')::numeric = 1.5
    AND (public.mark_matrix('["\\begin{bmatrix}3 & -1 & 0\\end{bmatrix}"]'::jsonb, k.rubric, 2) ->> 'marks')::numeric = 0
                                                                                  AS marked_entry_by_entry,
  public.mark_matrix('["\\begin{bmatrix}3 & 1\\\\ 0 & 2.5\\end{bmatrix}"]'::jsonb, k.rubric, 2) ->> 'reason'
    = '3 of 4 entries right.'                                                     AS reason_never_quotes_the_key,
  public.normalize_math('\frac{\partial z}{\partial x}=2xy') = public.normalize_math('2xy')
    AND public.normalize_math('\frac{\partial^2 f}{\partial y\partial x}=6x') = public.normalize_math('6x')
    AND public.normalize_math('\frac{dy}{dx}=3') = '3'                            AS a_partial_label_is_set_aside,
  (SELECT bool_and(prosrc LIKE '%mark_matrix%' AND prosrc LIKE '%question_in_set%' AND prosrc LIKE '%mark_quantities%')
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'score_worked_answers')            AS marker_takes_the_matrix_branch,
  NOT has_function_privilege('anon', 'public.mark_matrix(jsonb, jsonb, numeric)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.matrix_cells(text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.score_worked_answers(uuid, uuid, integer)', 'EXECUTE')
                                                                                  AS not_for_browsers
FROM k;
