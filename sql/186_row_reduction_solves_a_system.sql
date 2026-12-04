-- =====================================================================
-- 186 — a system of equations solved step by step, by Gaussian elimination
--
-- Needs 182 (row operations, step by step); checks and refuses without it.
-- Redefines only mark_rowops(). Everything that calls it — the marker at
-- submit, the re-mark — keeps working, and an inverse marks exactly as before.
-- Run it in the Supabase SQL editor; the last result should be a row of all
-- true. The frontend that draws a system item can ship before or after this.
--
-- WHAT CHANGES
--   A rowops item whose start is n × (n + 1) — [A | B], the augmented matrix
--   of n equations in n unknowns — is a system to solve:
--   * every step is judged as for an inverse: its row operations, done to the
--     student's own matrix before it, must give its matrix;
--   * the working is complete when the left side is in row echelon form with
--     one solution: every entry below the main diagonal 0 and none on it 0
--     (a pivot need not be 1 — back substitution works either way). Going on
--     to [I | X] is fine too;
--   * the answer is the column of unknowns X, typed on the last line as an
--     n × 1 matrix (a single row there is read as the answer, the wrong
--     size). With no answer typed, the last column of an [I | X] is read;
--   * the key, steps[last].latex, is that column. Marks are shared as for an
--     inverse: answer_marks for X entry by entry, the rest for the working.
--   The reason says "solution" and "row echelon form" where it said
--   "inverse" and "I".
-- =====================================================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = 'score_worked_answers' AND p.prosrc LIKE '%mark_rowops%') THEN
    RAISE EXCEPTION 'Run sql/182 first. Nothing was changed.';
  END IF;
END $$;

-- markRowOps() in src/lib/rowOperations.js is the twin.
CREATE OR REPLACE FUNCTION public.mark_rowops(p_lines jsonb, p_rubric jsonb, p_marks numeric)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  v_of      numeric := greatest(coalesce(p_marks, 0), 0);
  v_work    text[];
  v_len     int;
  v_kinds   text[] := ARRAY[]::text[];
  v_st_op   int[] := ARRAY[]::int[];
  v_st_mat  int[] := ARRAY[]::int[];
  v_ls      int[] := ARRAY[]::int[];
  v_start   jsonb;
  v_key     jsonb;
  n         int;
  m         int;
  v_amarks  numeric;
  v_wmarks  numeric;
  v_least   int;
  v_cells   jsonb;
  v_pending int := 0;
  v_prev    jsonb;
  v_mat     jsonb;
  v_ops     jsonb;
  v_ok      boolean;
  v_written int := 0;
  v_right   int := 0;
  v_ow      int := 0;
  v_or      int := 0;
  v_wt      int;
  v_bad     text;
  v_reached boolean;
  v_sys     boolean;
  v_noun    text;
  v_done    boolean;
  v_wearned numeric;
  v_x       jsonb;
  v_given   boolean := false;
  v_sized   boolean := true;
  v_er      int := 0;
  v_cnt     int;
  v_aearned numeric;
  v_total   numeric;
  v_reason  text;
  v_e       numeric;
  i         int;
  j         int;
  s         int;
BEGIN
  SELECT coalesce(array_agg(t ORDER BY ord), ARRAY[]::text[]) INTO v_work
    FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p_lines) = 'array'
                                        THEN p_lines ELSE '[]'::jsonb END)
         WITH ORDINALITY AS e(t, ord)
   WHERE btrim(t) <> '';
  v_len := cardinality(v_work);
  IF v_len = 0 THEN
    RETURN jsonb_build_object('marks', 0, 'of', v_of, 'reason', 'Nothing was written.', 'line_steps', '[]'::jsonb);
  END IF;
  v_ls := array_fill(NULL::int, ARRAY[v_len]);
  -- Far past any real working (a 3 × 3 inverse takes about 25 lines).
  IF v_len > 400 THEN
    RETURN jsonb_build_object('marks', 0, 'of', v_of, 'reason', 'There are more than 400 lines to mark.',
                              'line_steps', to_jsonb(v_ls));
  END IF;
  v_start := public.rowops_numbers(public.matrix_cells(p_rubric ->> 'start'));
  v_key := public.rowops_numbers(public.matrix_cells(p_rubric -> 'steps' -> -1 ->> 'latex'));
  IF v_start IS NULL OR v_key IS NULL OR jsonb_array_length(v_start) = 0 THEN
    RETURN jsonb_build_object('marks', 0, 'of', v_of, 'reason', 'This question has no row-reduction key.',
                              'line_steps', to_jsonb(v_ls));
  END IF;
  n := jsonb_array_length(v_start);
  m := jsonb_array_length(v_start -> 0);
  v_amarks := least(greatest(CASE WHEN jsonb_typeof(p_rubric -> 'answer_marks') = 'number'
                                  THEN (p_rubric ->> 'answer_marks')::numeric ELSE 0 END, 0), v_of);
  v_wmarks := v_of - v_amarks;
  v_least := greatest(1, floor(CASE WHEN jsonb_typeof(p_rubric -> 'min_ops') = 'number'
                                    THEN (p_rubric ->> 'min_ops')::numeric ELSE 1 END))::int;
  -- [A | B], n × (n + 1): a system to solve. Anything else: [A | I].
  v_sys := n >= 2 AND m = n + 1;
  v_noun := CASE WHEN v_sys THEN 'solution' ELSE 'inverse' END;

  -- What each line is.
  FOR i IN 1 .. v_len LOOP
    v_cells := public.matrix_cells(v_work[i]);
    IF v_cells IS NULL THEN
      v_kinds := v_kinds || 'op'::text;
    -- A system: the last line, a column (or a single row) of unknowns.
    ELSIF v_sys AND i = v_len
          AND (jsonb_array_length(v_cells) = 1
               OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_cells) AS r(v) WHERE jsonb_array_length(r.v) <> 1)) THEN
      v_kinds := v_kinds || 'answer'::text;
    -- An inverse: the last line, square, and not as wide as a step.
    ELSIF NOT v_sys AND i = v_len AND jsonb_array_length(v_cells) <> m
          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_cells) AS r(v)
                           WHERE jsonb_array_length(r.v) <> jsonb_array_length(v_cells)) THEN
      v_kinds := v_kinds || 'answer'::text;
    ELSE
      v_kinds := v_kinds || 'matrix'::text;
    END IF;
  END LOOP;
  -- Steps: an operation and the matrix after it (0 = none).
  FOR i IN 1 .. v_len LOOP
    IF v_kinds[i] = 'op' THEN
      IF v_pending > 0 THEN
        v_st_op := v_st_op || v_pending; v_st_mat := v_st_mat || 0;
      END IF;
      v_pending := i;
    ELSIF v_kinds[i] = 'matrix' THEN
      v_st_op := v_st_op || v_pending; v_st_mat := v_st_mat || i;
      v_pending := 0;
    END IF;
  END LOOP;
  IF v_pending > 0 THEN
    v_st_op := v_st_op || v_pending; v_st_mat := v_st_mat || 0;
  END IF;

  v_prev := v_start;
  FOR s IN 1 .. coalesce(cardinality(v_st_op), 0) LOOP
    v_mat := NULL;
    IF v_st_mat[s] > 0 THEN
      v_cells := public.matrix_cells(v_work[v_st_mat[s]]);
      IF jsonb_array_length(v_cells) = n
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_cells) AS r(v) WHERE jsonb_array_length(r.v) <> m) THEN
        v_mat := public.rowops_numbers(v_cells);
      END IF;
    END IF;
    -- A step with no operation whose matrix is the one before it: unused.
    CONTINUE WHEN v_st_op[s] = 0 AND v_mat IS NOT NULL AND public.rowops_same(v_mat, v_prev);
    v_written := v_written + 1;
    v_ops := CASE WHEN v_st_op[s] > 0 THEN public.rowops_parse(v_work[v_st_op[s]]) END;
    v_wt := CASE WHEN v_ops IS NOT NULL AND jsonb_array_length(v_ops) > 0 THEN jsonb_array_length(v_ops) ELSE 1 END;
    v_ow := v_ow + v_wt;
    v_ok := false;
    IF v_ops IS NOT NULL AND jsonb_array_length(v_ops) > 0 AND v_mat IS NOT NULL THEN
      v_ok := public.rowops_same(public.rowops_apply(v_prev, v_ops, false), v_mat)
           OR public.rowops_same(public.rowops_apply(v_prev, v_ops, true), v_mat);
    END IF;
    IF v_ok THEN
      v_right := v_right + 1;
      v_or := v_or + v_wt;
      IF v_st_op[s] > 0 THEN v_ls[v_st_op[s]] := v_written; END IF;
      v_ls[v_st_mat[s]] := v_written;
    ELSIF v_bad IS NULL THEN
      v_bad := 'step ' || v_written || ' ' ||
        CASE WHEN v_st_op[s] = 0 THEN 'has no row operation'
             WHEN v_ops IS NULL OR jsonb_array_length(v_ops) = 0 THEN 'has a row operation that could not be read'
             WHEN v_mat IS NULL THEN 'has no ' || n || ' × ' || m || ' matrix of numbers'
             ELSE 'does not follow from the matrix before it' END;
    END IF;
    IF v_mat IS NOT NULL THEN v_prev := v_mat; END IF;
  END LOOP;

  -- Has the left side reached I (an inverse), or row echelon form with one
  -- solution — zeros below the diagonal, none on it (a system)?
  v_reached := v_written > 0;
  IF v_reached THEN
    FOR i IN 0 .. n - 1 LOOP
      IF jsonb_array_length(v_prev -> i) < n THEN v_reached := false; END IF;
      EXIT WHEN NOT v_reached;
      FOR j IN 0 .. n - 1 LOOP
        IF v_sys THEN
          IF (j < i AND NOT public.rowops_near((v_prev -> i ->> j)::numeric, 0))
             OR (j = i AND public.rowops_near((v_prev -> i ->> j)::numeric, 0)) THEN
            v_reached := false;
          END IF;
        ELSIF NOT public.rowops_near((v_prev -> i ->> j)::numeric, CASE WHEN i = j THEN 1 ELSE 0 END) THEN
          v_reached := false;
        END IF;
      END LOOP;
    END LOOP;
  END IF;
  v_done := v_written > 0 AND v_right = v_written AND v_reached;
  v_wearned := CASE WHEN v_done THEN v_wmarks
                    ELSE floor((2 * v_wmarks * v_or)
                               / greatest(v_ow + CASE WHEN v_reached THEN 0 ELSE 1 END, v_least)) / 2 END;

  -- The answer: the last line, or the right side of a finished working.
  IF v_kinds[v_len] = 'answer' THEN
    v_given := true;
    v_cells := public.matrix_cells(v_work[v_len]);
    v_x := '[]'::jsonb;
    FOR i IN 0 .. jsonb_array_length(v_cells) - 1 LOOP
      v_x := v_x || jsonb_build_array(
        (SELECT coalesce(jsonb_agg(to_jsonb(public.matrix_entry_number(c)) ORDER BY o), '[]'::jsonb)
           FROM jsonb_array_elements_text(v_cells -> i) WITH ORDINALITY AS z(c, o)));
    END LOOP;
  -- [I | A⁻¹], or [I | X] when a system was taken all the way.
  ELSIF v_reached AND (NOT v_sys OR NOT EXISTS (
          SELECT 1 FROM generate_series(0, n - 1) AS a(i), generate_series(0, n - 1) AS b(j)
           WHERE NOT public.rowops_near((v_prev -> a.i ->> b.j)::numeric, CASE WHEN a.i = b.j THEN 1 ELSE 0 END))) THEN
    v_x := '[]'::jsonb;
    FOR i IN 0 .. n - 1 LOOP
      v_x := v_x || jsonb_build_array(
        (SELECT coalesce(jsonb_agg(e.v ORDER BY e.o), '[]'::jsonb)
           FROM jsonb_array_elements(v_prev -> i) WITH ORDINALITY AS e(v, o) WHERE e.o > n));
    END LOOP;
  END IF;
  v_cnt := jsonb_array_length(v_key) * jsonb_array_length(v_key -> 0);
  IF v_x IS NOT NULL THEN
    IF jsonb_array_length(v_x) <> jsonb_array_length(v_key) THEN
      v_sized := false;
    ELSE
      FOR i IN 0 .. jsonb_array_length(v_key) - 1 LOOP
        IF jsonb_array_length(v_x -> i) <> jsonb_array_length(v_key -> i) THEN v_sized := false; END IF;
      END LOOP;
    END IF;
    IF v_sized THEN
      FOR i IN 0 .. jsonb_array_length(v_key) - 1 LOOP
        FOR j IN 0 .. jsonb_array_length(v_key -> i) - 1 LOOP
          IF jsonb_typeof(v_x -> i -> j) = 'number'
             AND public.rowops_near((v_x -> i ->> j)::numeric, (v_key -> i ->> j)::numeric) THEN
            v_er := v_er + 1;
          END IF;
        END LOOP;
      END LOOP;
    END IF;
  END IF;
  v_aearned := CASE WHEN v_x IS NULL OR NOT v_sized THEN 0
                    WHEN v_er = v_cnt THEN v_amarks
                    ELSE floor((2 * v_amarks * v_er) / v_cnt) / 2 END;
  IF v_given AND v_sized AND v_er = v_cnt THEN v_ls[v_len] := v_written + 1; END IF;

  v_total := least(v_of, v_wearned + v_aearned);
  IF v_done AND v_x IS NOT NULL AND v_sized AND v_er = v_cnt THEN
    v_reason := 'Correct, with every row operation shown.';
  ELSE
    v_reason := CASE WHEN v_written = 0 THEN 'No row operations were written.'
      ELSE v_or || ' of ' || v_ow || ' row operation' || CASE WHEN v_ow = 1 THEN '' ELSE 's' END || ' right'
           || coalesce(' (' || v_bad || ')', '')
           || CASE WHEN v_reached THEN ''
                   ELSE '; the left side did not reach ' || CASE WHEN v_sys THEN 'row echelon form' ELSE 'I' END END
           || '.' END;
    v_reason := v_reason || CASE
      WHEN v_x IS NULL THEN ' The ' || v_noun || ' was not given.'
      WHEN NOT v_sized THEN ' The ' || v_noun || ' is not ' || n || ' × ' || CASE WHEN v_sys THEN 1 ELSE n END || '.'
      WHEN v_er = v_cnt THEN ' The ' || v_noun || ' is right.'
      ELSE ' The ' || v_noun || ': ' || v_er || ' of ' || v_cnt || ' entries right.' END;
  END IF;
  RETURN jsonb_build_object(
    'marks', v_total, 'of', v_of, 'steps', v_written, 'steps_right', v_right,
    'ops', v_ow, 'ops_right', v_or, 'reached', v_reached,
    'entries_right', v_er, 'entries', v_cnt, 'reason', v_reason, 'line_steps', to_jsonb(v_ls));
END $$;

REVOKE EXECUTE ON FUNCTION public.mark_rowops(jsonb, jsonb, numeric) FROM PUBLIC, anon, authenticated;

COMMIT;

-- =====================================================================
-- VERIFY — a 2 × 2 look-alike system: x + 2y = 5, 3x + 7y = 17, so x = 1, y = 2
-- =====================================================================
WITH r AS (
  SELECT '{"mode":"rowops","start":"\\left[\\begin{array}{cc|c}1&2&5\\\\3&7&17\\end{array}\\right]",
           "steps":[{"latex":"\\begin{bmatrix}1\\\\2\\end{bmatrix}","marks":4}],
           "answer_marks":2,"min_ops":1}'::jsonb AS rubric
)
SELECT
  (public.mark_rowops('["R_2\\leftarrow R_2-3R_1","\\begin{bmatrix}1&2&5\\\\0&1&2\\end{bmatrix}","X=\\begin{bmatrix}1\\\\2\\end{bmatrix}"]'::jsonb,
                      rubric, 4) ->> 'reason') = 'Correct, with every row operation shown.' AS solves_a_system,
  (public.mark_rowops('["R_2\\leftarrow R_2-3R_1","\\begin{bmatrix}1&2&5\\\\0&1&2\\end{bmatrix}","X=\\begin{bmatrix}1\\\\3\\end{bmatrix}"]'::jsonb,
                      rubric, 4) ->> 'reason') = '1 of 1 row operation right. The solution: 1 of 2 entries right.' AS a_wrong_unknown_costs_its_share,
  (public.mark_rowops('["R_2\\leftarrow R_2-3R_1","\\begin{bmatrix}1&2&5\\\\0&1&2\\end{bmatrix}","R_1\\leftarrow R_1-2R_2","\\begin{bmatrix}1&0&1\\\\0&1&2\\end{bmatrix}"]'::jsonb,
                      rubric, 4) ->> 'marks')::numeric = 4 AS read_off_from_i_x,
  (public.mark_rowops('["R_2\\leftarrow R_2-2R_1","\\begin{bmatrix}1&2&5\\\\0&1&2\\end{bmatrix}"]'::jsonb,
   '{"mode":"rowops","start":"\\left[\\begin{array}{cc|cc}1&2&1&0\\\\3&7&0&1\\end{array}\\right]","steps":[{"latex":"\\begin{bmatrix}7&-2\\\\-3&1\\end{bmatrix}","marks":4}],"answer_marks":2,"min_ops":2}'::jsonb, 4)
   ->> 'reason') LIKE '%the left side did not reach I. The inverse was not given.' AS an_inverse_reads_as_before,
  NOT has_function_privilege('anon', 'public.mark_rowops(jsonb,jsonb,numeric)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.mark_rowops(jsonb,jsonb,numeric)', 'EXECUTE') AS not_for_browsers
FROM r;
