-- =====================================================================
-- 182 — a matrix row-reduced step by step: each row operation typed,
--       then the matrix it gives, each step checked
--
-- Run in the Supabase SQL editor (runs as postgres). Safe to run twice.
-- Needs 167 (matrix answers, live); checks and refuses without it.
-- Run it BEFORE the frontend that comes with it: that frontend draws the
-- steps of a row-reduction item, and the database must already mark them.
-- Nothing on a paper that exists changes mark: no paper has such an item.
--
-- 1. A ROW-REDUCTION ANSWER. A worked_solution item may now have
--
--      work_rubric: {"mode":"rowops",
--                    "start":"\left[\begin{array}{ccc|ccc}…\end{array}\right]",   -- [A | I]
--                    "steps":[{"latex":"\begin{bmatrix}…\end{bmatrix}","marks":12}], -- A⁻¹
--                    "answer_marks":3, "min_ops":6}
--
--    The student writes, step by step, a row operation and the matrix it
--    gives (the exam screen copies the matrix before into each new step),
--    and last A⁻¹. Blank lines are dropped; a square matrix on the last
--    line, not as wide as the start, is A⁻¹; any other matrix is a step's;
--    and anything else is a row operation: R2 ← R2 − 2R1 in any of its
--    spellings (← <- -> → = :=, R_2 or R2, \frac{1}{2}R_2, R_2/2, a comma
--    between two operations), R1 ↔ R3 for a swap.
--
--    EACH STEP IS JUDGED FROM THE STUDENT'S OWN MATRIX BEFORE IT, so any
--    route counts and a slip costs only the step it is in. A step is right
--    when its operations, done to the matrix before it, give its matrix,
--    entry by entry by value (one after another, or all at once).
--
--    The item's points less answer_marks are for the working: all of them
--    when every step is right and the left side reaches I, otherwise the
--    row operations in right steps over max(row operations written,
--    min_ops) — a step counts as many operations as it holds, at least one,
--    so two on one line count as two on two lines; stopping before I counts
--    as one short — rounded down to the half point. answer_marks
--    are for A⁻¹, a share for its entries right, rounded down to the half
--    point; with no A⁻¹ written, the right side of a finished working is
--    read as it. Nothing is ever taken away. The reason counts row
--    operations and entries and names the first step that went wrong; it
--    never quotes the key. line_steps marks each line of a right step for the review.
--
--    The exam screen learns only the mode (get_exam_questions, 042) and the
--    Given, which holds [A | I]; never A⁻¹.
--
-- JS twin: src/lib/rowOperations.js; sql/test/row_operations.test.mjs runs both.
-- =====================================================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = 'mark_matrix') THEN
    RAISE EXCEPTION 'Run sql/167 first. Nothing was changed.';
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 1. Reading a row operation
-- ---------------------------------------------------------------------
-- One spelling: lower case, no spaces, rows as r2, arrows as < (the left
-- side gets the right), > (the right side gets the left), = and # (swap),
-- operations separated by commas. rowOpsNormal() in JS.
CREATE OR REPLACE FUNCTION public.rowops_normal(p text)
RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  t text := lower(coalesce(p, ''));
  u text;
  k int;
BEGIN
  t := regexp_replace(t, '[−–—]', '-', 'g');
  t := translate(t, '₀₁₂₃₄₅₆₇₈₉', '0123456789');
  t := regexp_replace(t, '[↔⟷⇔⇄⇆]', '<->', 'g');
  t := regexp_replace(t, '[←⟵⇐]', '<-', 'g');
  t := regexp_replace(t, '[→⟶⇒↦]', '->', 'g');
  t := regexp_replace(t, '[·×∙]', '*', 'g');
  t := regexp_replace(t, '\\(?:left|right)(?![a-z])', '', 'g');
  t := regexp_replace(t, '\\(?:text|mathrm|operatorname|mathit|textrm|mathbf)\{([^{}]*)\}', '\1', 'g');
  t := regexp_replace(t, '\\(?:longleftrightarrow|leftrightarrow|iff|rightleftarrows|leftrightarrows|rightleftharpoons)(?![a-z])', '<->', 'g');
  t := regexp_replace(t, '\\(?:longleftarrow|leftarrow|gets|impliedby|leq|le)(?![a-z])', '<-', 'g');
  t := regexp_replace(t, '\\(?:longrightarrow|rightarrow|to|implies|mapsto|geq|ge)(?![a-z])', '->', 'g');
  t := regexp_replace(t, '\\(?:cdot|times|ast)(?![a-z])', '*', 'g');
  t := regexp_replace(t, '\\div(?![a-z])', '/', 'g');
  t := regexp_replace(t, '\\colon(?![a-z])', ':', 'g');
  t := regexp_replace(t, '\\q?quad(?![a-z])', ',', 'g');
  t := replace(t, '\\', ',');
  t := regexp_replace(t, '\\[,;:!> ]', '', 'g');
  t := replace(t, '\placeholder{}', '');
  -- Subscripts: R_{2}, R_2.
  t := regexp_replace(t, '_\{\s*(\d+)\s*\}', '\1', 'g');
  t := regexp_replace(t, '_(\d)', '\1', 'g');
  -- Fractions: \frac12, \frac{1}{2}, \frac{R_2}{2}.
  t := regexp_replace(t, '\\[dt]?frac(\d)(\d)', '(\1)/(\2)', 'g');
  FOR k IN 1 .. 6 LOOP
    u := regexp_replace(t, '\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}', '(\1)/(\2)', 'g');
    EXIT WHEN u = t;
    t := u;
  END LOOP;
  t := regexp_replace(t, '[{}\s]', '', 'g');
  t := regexp_replace(t, '^step\d*[:.)]?', '');
  t := replace(t, 'row', 'r');
  t := regexp_replace(t, ';|&|and', ',', 'g');
  -- Arrows, longest first.
  t := regexp_replace(t, '<->|<=>', '#', 'g');
  t := regexp_replace(t, '<-|:=|<=|:', '<', 'g');
  t := regexp_replace(t, '->|=>', '>', 'g');
  -- Brackets round a lone number, fraction or row, and the signs they leave.
  FOR k IN 1 .. 6 LOOP
    u := regexp_replace(t, '\(([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:/(?:\d+(?:\.\d*)?|\.\d+))?)\)', '\1', 'g');
    u := regexp_replace(u, '\((r\d+)\)', '\1', 'g');
    u := regexp_replace(u, '\+-|-\+', '-', 'g');
    u := replace(u, '--', '+');
    u := replace(u, '++', '+');
    EXIT WHEN u = t;
    t := u;
  END LOOP;
  RETURN t;
END $$;

-- A side as a combination of rows, {"row": coefficient}, or NULL.
CREATE OR REPLACE FUNCTION public.rowops_combination(p text)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  s text := coalesce(p, '');
  c jsonb := '{}'::jsonb;
  m text[];
  v numeric;
  d numeric;
  n_terms int := 0;
  k text;
BEGIN
  IF s = '' THEN RETURN NULL; END IF;
  WHILE s <> '' LOOP
    m := regexp_match(s, '^(([+-]?)(?:((?:\d+(?:\.\d*)?|\.\d+))(?:/((?:\d+(?:\.\d*)?|\.\d+)))?)?\*?r(\d{1,3})(?:/((?:\d+(?:\.\d*)?|\.\d+)))?)');
    IF m IS NULL THEN RETURN NULL; END IF;
    -- A second term must start with its sign.
    IF n_terms > 0 AND coalesce(m[2], '') = '' THEN RETURN NULL; END IF;
    v := CASE WHEN m[2] = '-' THEN -1 ELSE 1 END;
    IF m[3] IS NOT NULL THEN v := v * m[3]::numeric; END IF;
    IF m[4] IS NOT NULL THEN
      d := m[4]::numeric;
      IF d = 0 THEN RETURN NULL; END IF;
      v := v / d;
    END IF;
    IF m[6] IS NOT NULL THEN
      d := m[6]::numeric;
      IF d = 0 THEN RETURN NULL; END IF;
      v := v / d;
    END IF;
    k := (m[5]::int)::text;
    c := c || jsonb_build_object(k, coalesce((c ->> k)::numeric, 0) + v);
    s := substr(s, length(m[1]) + 1);
    n_terms := n_terms + 1;
  END LOOP;
  RETURN c;
END $$;

-- One operation: {"swap":[i,j]} or {"t":row,"c":{…}}, or NULL.
CREATE OR REPLACE FUNCTION public.rowops_parse_one(p text)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  parts  text[];
  a      text[];
  b      text[];
  arrows text;
  sides  text[];
  tgt    text;
  expr   text;
  lone   text[];
  c      jsonb;
  pass   int;
BEGIN
  IF position('#' in p) > 0 THEN
    parts := string_to_array(p, '#');
    IF cardinality(parts) <> 2 THEN RETURN NULL; END IF;
    a := regexp_match(parts[1], '^\+?r(\d{1,3})$');
    b := regexp_match(parts[2], '^\+?r(\d{1,3})$');
    IF a IS NULL OR b IS NULL THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('swap', jsonb_build_array(a[1]::int, b[1]::int));
  END IF;
  arrows := regexp_replace(p, '[^<>=]', '', 'g');
  IF length(arrows) <> 1 THEN RETURN NULL; END IF;
  sides := string_to_array(p, arrows);
  -- The row that changes is the side that is a row alone; the arrow only
  -- breaks a tie.
  FOR pass IN 1 .. 2 LOOP
    IF (arrows = '>') = (pass = 1) THEN
      tgt := sides[2]; expr := sides[1];
    ELSE
      tgt := sides[1]; expr := sides[2];
    END IF;
    lone := regexp_match(tgt, '^\+?r(\d{1,3})$');
    CONTINUE WHEN lone IS NULL;
    c := public.rowops_combination(expr);
    CONTINUE WHEN c IS NULL
      OR NOT abs(coalesce((c ->> ((lone[1]::int)::text))::numeric, 0)) > 1e-12;
    RETURN jsonb_build_object('t', lone[1]::int, 'c', c);
  END LOOP;
  RETURN NULL;
END $$;

-- The operations a line holds, in order: [] for a blank line, NULL for one
-- that cannot be read. parseRowOps() in JS.
CREATE OR REPLACE FUNCTION public.rowops_parse(p text)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  t   text := public.rowops_normal(p);
  seg text;
  op  jsonb;
  ops jsonb := '[]'::jsonb;
BEGIN
  IF t = '' THEN RETURN '[]'::jsonb; END IF;
  IF t ~ '[^0-9.r+*/()<>=#,-]' THEN RETURN NULL; END IF;
  -- More operations on one line than any step needs is not read (as in JS).
  IF (SELECT count(*) FROM unnest(string_to_array(t, ',')) AS u(x) WHERE x <> '') > 20 THEN RETURN NULL; END IF;
  FOREACH seg IN ARRAY string_to_array(t, ',') LOOP
    CONTINUE WHEN seg = '';
    op := public.rowops_parse_one(seg);
    IF op IS NULL THEN RETURN NULL; END IF;
    ops := ops || jsonb_build_array(op);
  END LOOP;
  RETURN ops;
END $$;

-- ---------------------------------------------------------------------
-- 2. Matrices of numbers
-- ---------------------------------------------------------------------
-- The cells of a matrix (matrix_cells, 167) as numbers; NULL when any is not one.
CREATE OR REPLACE FUNCTION public.rowops_numbers(p_cells jsonb)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  out jsonb := '[]'::jsonb;
  r   jsonb;
  v   numeric;
  i   int;
  j   int;
BEGIN
  IF p_cells IS NULL OR jsonb_typeof(p_cells) <> 'array' THEN RETURN NULL; END IF;
  FOR i IN 0 .. jsonb_array_length(p_cells) - 1 LOOP
    r := '[]'::jsonb;
    FOR j IN 0 .. jsonb_array_length(p_cells -> i) - 1 LOOP
      v := public.matrix_entry_number(p_cells -> i ->> j);
      IF v IS NULL THEN RETURN NULL; END IF;
      r := r || to_jsonb(v);
    END LOOP;
    out := out || jsonb_build_array(r);
  END LOOP;
  RETURN out;
END $$;

-- Two numbers alike, as matrix_entry_equal() compares them.
CREATE OR REPLACE FUNCTION public.rowops_near(a numeric, b numeric)
RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT abs(a - b) <= 1e-9 * greatest(1, abs(a), abs(b));
$$;

-- Two matrices of numbers the same size and entry by entry alike.
CREATE OR REPLACE FUNCTION public.rowops_same(a jsonb, b jsonb)
RETURNS boolean
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE i int; j int;
BEGIN
  IF a IS NULL OR b IS NULL OR jsonb_array_length(a) <> jsonb_array_length(b) THEN RETURN false; END IF;
  FOR i IN 0 .. jsonb_array_length(a) - 1 LOOP
    IF jsonb_array_length(a -> i) <> jsonb_array_length(b -> i) THEN RETURN false; END IF;
    FOR j IN 0 .. jsonb_array_length(a -> i) - 1 LOOP
      IF NOT public.rowops_near((a -> i ->> j)::numeric, (b -> i ->> j)::numeric) THEN RETURN false; END IF;
    END LOOP;
  END LOOP;
  RETURN true;
END $$;

-- The operations done to a matrix of numbers, one after another or (p_all)
-- each from the matrix before the step. NULL when an operation names a row
-- the matrix does not have, or, done all at once, when the step swaps rows.
CREATE OR REPLACE FUNCTION public.rowops_apply(p_m jsonb, p_ops jsonb, p_all boolean)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  n    int := jsonb_array_length(p_m);
  a    jsonb := p_m;
  src  jsonb;
  op   jsonb;
  tmp  jsonb;
  rw   jsonb;
  s    numeric;
  i    int;
  j    int;
  t    int;
  k    int;
  col  int;
  key  text;
BEGIN
  FOR op IN SELECT value FROM jsonb_array_elements(p_ops) LOOP
    IF op ? 'swap' THEN
      IF p_all THEN RETURN NULL; END IF;
      i := (op -> 'swap' ->> 0)::int;
      j := (op -> 'swap' ->> 1)::int;
      IF i < 1 OR i > n OR j < 1 OR j > n THEN RETURN NULL; END IF;
      tmp := a -> (i - 1);
      a := jsonb_set(a, ARRAY[(i - 1)::text], a -> (j - 1));
      a := jsonb_set(a, ARRAY[(j - 1)::text], tmp);
      CONTINUE;
    END IF;
    src := CASE WHEN p_all THEN p_m ELSE a END;
    t := (op ->> 't')::int;
    IF t < 1 OR t > n THEN RETURN NULL; END IF;
    FOR key IN SELECT jsonb_object_keys(op -> 'c') LOOP
      IF key::int < 1 OR key::int > n THEN RETURN NULL; END IF;
    END LOOP;
    rw := '[]'::jsonb;
    FOR col IN 0 .. jsonb_array_length(src -> 0) - 1 LOOP
      s := 0;
      FOR k IN 1 .. n LOOP
        IF op -> 'c' ? k::text THEN
          s := s + (op -> 'c' ->> k::text)::numeric * (src -> (k - 1) ->> col)::numeric;
        END IF;
      END LOOP;
      rw := rw || to_jsonb(s);
    END LOOP;
    a := jsonb_set(a, ARRAY[(t - 1)::text], rw);
  END LOOP;
  RETURN a;
END $$;

-- ---------------------------------------------------------------------
-- 3. Marking a row reduction
-- ---------------------------------------------------------------------
-- Returns {marks, of, steps, steps_right, ops, ops_right, reached,
-- entries_right, entries, reason, line_steps}. markRowOps() in JS.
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

  -- What each line is.
  FOR i IN 1 .. v_len LOOP
    v_cells := public.matrix_cells(v_work[i]);
    IF v_cells IS NULL THEN
      v_kinds := v_kinds || 'op'::text;
    -- The last line, square, and not as wide as a step: the answer.
    ELSIF i = v_len AND jsonb_array_length(v_cells) <> m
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

  -- Has the left side reached I?
  v_reached := v_written > 0;
  IF v_reached THEN
    FOR i IN 0 .. n - 1 LOOP
      IF jsonb_array_length(v_prev -> i) < n THEN v_reached := false; END IF;
      EXIT WHEN NOT v_reached;
      FOR j IN 0 .. n - 1 LOOP
        IF NOT public.rowops_near((v_prev -> i ->> j)::numeric, CASE WHEN i = j THEN 1 ELSE 0 END) THEN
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
  ELSIF v_reached THEN
    v_x := '[]'::jsonb;
    FOR i IN 0 .. n - 1 LOOP
      v_x := v_x || jsonb_build_array(
        (SELECT coalesce(jsonb_agg(e.v ORDER BY e.o), '[]'::jsonb)
           FROM jsonb_array_elements(v_prev -> i) WITH ORDINALITY AS e(v, o) WHERE e.o > n));
    END LOOP;
  END IF;
  v_cnt := n * n;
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
           || CASE WHEN v_reached THEN '' ELSE '; the left side did not reach I' END || '.' END;
    v_reason := v_reason || CASE
      WHEN v_x IS NULL THEN ' The inverse was not given.'
      WHEN NOT v_sized THEN ' The inverse is not ' || n || ' × ' || n || '.'
      WHEN v_er = v_cnt THEN ' The inverse is right.'
      ELSE ' The inverse: ' || v_er || ' of ' || v_cnt || ' entries right.' END;
  END IF;
  RETURN jsonb_build_object(
    'marks', v_total, 'of', v_of, 'steps', v_written, 'steps_right', v_right,
    'ops', v_ow, 'ops_right', v_or, 'reached', v_reached,
    'entries_right', v_er, 'entries', v_cnt, 'reason', v_reason, 'line_steps', to_jsonb(v_ls));
END $$;

-- Helpers of the marker, not for calling from a browser.
REVOKE EXECUTE ON FUNCTION public.rowops_normal(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rowops_combination(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rowops_parse_one(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rowops_parse(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rowops_numbers(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rowops_near(numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rowops_same(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rowops_apply(jsonb, jsonb, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mark_rowops(jsonb, jsonb, numeric) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. The marker takes the row-reduction branch (body otherwise that of 167)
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

    -- A row reduction (182): every step from the student's own matrix before it.
    IF r.work_rubric ->> 'mode' = 'rowops' THEN
      v_m := public.mark_rowops(v_lines, r.work_rubric, r.marks);
      v_m := jsonb_set(v_m, '{marks}', to_jsonb(least((v_m ->> 'marks')::numeric, r.marks)));
      v_earned := v_earned + (v_m ->> 'marks')::numeric;
      v_patch := v_patch || jsonb_build_object(r.id::text, jsonb_build_object(
        'type','worked', 'lines', v_lines,
        'marks', (v_m ->> 'marks')::numeric, 'of', r.marks,
        'correct', (v_m ->> 'marks')::numeric >= r.marks,
        'reason', v_m ->> 'reason', 'line_steps', v_m -> 'line_steps'));
      CONTINUE;
    END IF;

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
-- VERIFY — one row, every column true. A look-alike matrix, not a paper's.
-- =====================================================================
WITH k AS (
  SELECT '{"mode":"rowops","start":"\\left[\\begin{array}{cc|cc}1&2&1&0\\\\3&7&0&1\\end{array}\\right]","steps":[{"latex":"\\begin{bmatrix}7&-2\\\\-3&1\\end{bmatrix}","marks":6}],"answer_marks":2,"min_ops":2}'::jsonb AS rubric
)
SELECT
  public.rowops_parse('R_2\leftarrow R_2-3R_1') = '[{"t":2,"c":{"1":-3,"2":1}}]'::jsonb
    AND public.rowops_parse('-3R_1+R_2\to R_2') = public.rowops_parse('R2 <- R2 - 3R1')
    AND public.rowops_parse('R_1\leftrightarrow R_2') = '[{"swap":[1,2]}]'::jsonb
    AND public.rowops_parse('R_2-3R_1') IS NULL                                   AS reads_row_operations,
  (public.mark_rowops('["R_2\\leftarrow R_2-3R_1","\\begin{bmatrix}1 & 2 & 1 & 0\\\\ 0 & 1 & -3 & 1\\end{bmatrix}","R_1\\leftarrow R_1-2R_2","\\begin{bmatrix}1 & 0 & 7 & -2\\\\ 0 & 1 & -3 & 1\\end{bmatrix}","A^{-1}=\\begin{bmatrix}7 & -2\\\\ -3 & 1\\end{bmatrix}"]'::jsonb, k.rubric, 6) ->> 'marks')::numeric = 6
                                                                                  AS a_full_solution_earns_full_marks,
  (public.mark_rowops('["R_2\\leftarrow R_2-3R_1","\\begin{bmatrix}1 & 2 & 1 & 0\\\\ 0 & 1 & -3 & 1\\end{bmatrix}","R_1\\leftarrow R_1-2R_2","\\begin{bmatrix}1 & 0 & 7 & 2\\\\ 0 & 1 & -3 & 1\\end{bmatrix}"]'::jsonb, k.rubric, 6) ->> 'reason')
    = '1 of 2 row operations right (step 2 does not follow from the matrix before it). The inverse: 3 of 4 entries right.'
                                                                                  AS a_slip_costs_its_step,
  (SELECT bool_and(prosrc LIKE '%mark_rowops%' AND prosrc LIKE '%mark_matrix%' AND prosrc LIKE '%question_in_set%')
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'score_worked_answers')            AS marker_takes_the_row_reduction_branch,
  NOT has_function_privilege('anon', 'public.mark_rowops(jsonb, jsonb, numeric)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.rowops_parse(text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.score_worked_answers(uuid, uuid, integer)', 'EXECUTE')
                                                                                  AS not_for_browsers
FROM k;
