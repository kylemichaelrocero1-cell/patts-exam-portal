// sql/182: a matrix row-reduced step by step — each row operation typed, then
// the matrix it gives — every step checked from the student's own matrix
// before it.
//
//   * rowops_normal(), rowops_parse(), rowops_apply() and mark_rowops() and
//     their JS twins (src/lib/rowOperations.js) read and mark every answer
//     alike, and so does markAnswer();
//   * a row operation reads in each spelling a student types: ← <- → -> = :=,
//     R_2, R_{2} and R2, \frac{1}{2}R_2, R_2/2, (−2)R_1, a comma between two,
//     ↔ for a swap; R2 − 2R1 alone, R2 ← R3 and R2 ← 0R2 are no operation;
//   * any route counts, a slip costs only its step, a working that stops
//     short earns its share — by row operations, so two on a line count as
//     two on two lines — an unused step costs nothing, A⁻¹ is marked
//     entry by entry and read off [I | A⁻¹] when it is not written;
//   * a whole sitting through submit_assessment() marks the item and keeps
//     line_steps for the review; the exam screen learns the mode and the
//     Given, never the key; a long working is quick;
//   * 182 runs twice, and its VERIFY row is all true.
//
// Look-alike matrices only — never a real paper's.
//
//   npm run test:rowops
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rowOpsNormal, parseRowOps, applyRowOps, markRowOps, markRowOpsAnswer, isRowOps, isSystemStart,
  rowOpsTex, rowOpsLayout, rowOpsLines, cellsTex, numbersOf, sameNumbers } from '../../src/lib/rowOperations.js';
import { matrixCells } from '../../src/lib/matrixAnswer.js';
import { markAnswer } from '../../src/lib/workedSolution.js';
const P = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const db = new PGlite();
process.on('uncaughtException', e => { console.error('\nUNCAUGHT:', e.message); process.exit(1); });
process.on('unhandledRejection', e => { console.error('\nREJECTED:', e?.message || e); process.exit(1); });
const x = s => db.exec(s);
const q = async (s, p) => (await db.query(s, p)).rows;
let pass = 0, fail = 0;
const ck = (n, ok, d = '') => { ok ? (pass++, console.log(`  PASS  ${n}`)) : (fail++, console.log(`  FAIL  ${n}${d ? ' — ' + d : ''}`)); };
const J = v => JSON.stringify(v);
const as = role => async (sql, params) => {
  try { await x(`SET ROLE ${role}`); return { ok: true, rows: await q(sql, params) }; }
  catch (e) { return { ok: false, message: e.message || String(e) }; }
  finally { await x(`RESET ROLE`); }
};
const asAnon = as('anon'), asAuth = as('authenticated');

await x(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
  GRANT USAGE ON SCHEMA public TO anon, authenticated; GRANT USAGE ON SCHEMA auth TO anon, authenticated;
  CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('test.uid', true),'')::uuid $$;
  GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;`);
const setup = fs.readFileSync(P + '/supabase_setup.sql', 'utf8');
await x(setup.match(/CREATE TABLE IF NOT EXISTS public\.\w+\s*\([^;]*?\);/gs).join('\n'));
await x(`ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS description text;
         ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS category text;`);
await x(setup.match(/ALTER TABLE public\.\w+\s+ENABLE ROW LEVEL SECURITY;/g).join('\n'));
await x(setup.match(/^(DROP POLICY IF EXISTS|CREATE POLICY)[\s\S]*?;/gm).filter(s => !/storage\./.test(s)).join('\n'));
await x(setup.match(/CREATE OR REPLACE FUNCTION public\.verify_exam_password[\s\S]*?END; \$\$;/)[0]);
await x(setup.match(/^(GRANT|REVOKE)[\s\S]*?;/gm).filter(g => /public\./.test(g) && !/storage|FUNCTION/.test(g)).join('\n'));
await x(`CREATE PUBLICATION supabase_realtime;`);

const INS = 'd24df77e-309a-4ed8-988f-da3ee1c76408';
const STU = '11111111-1111-1111-1111-111111111111';
const TOK = 'f0e1d2c3-b4a5-4968-8778-6f5e4d3c2b1a';
await x(`INSERT INTO auth.users VALUES ('${INS}','i@p.ph');
  INSERT INTO public.users (id, full_name, section, session_token)
  VALUES ('${STU}','One, Student','Math 101 -1A','${TOK}');`);

const MIG = ['001_assessments_and_lessons', '002_review_mode_and_server_scoring', '003_lock_answer_key',
  '012_five_option_items', '002b_grant_new_columns', '015_archive_assessments', '016_unlimited_choices',
  '017_shuffle_questions_switch', '018_multi_select_items', '019_exam_password_on_assessments',
  '020_exam_content_behind_the_gate', '021_revoke_direct_question_reads', '022_answer_review_needs_identity',
  '023_drop_unidentified_answer_review', '024_worked_solution_items', '025_points_per_item',
  '026_worked_answers_are_saved_and_scored', '027_score_worked_in_the_database',
  '028_worked_items_in_answer_review', '029_guarded_review_shows_worked_items',
  '030_primes_as_the_editor_writes_them', '031_any_function_name_is_a_subject',
  '032_a_label_is_part_of_the_answer', '033_a_minus_may_sit_on_the_numerator',
  '036_four_primes_and_brackets', '037_keyboard_leftovers', '038_any_arrow_is_to',
  '039_submit_files_the_working', '042_working_marked_line_by_line', '043_partial_working_earns_more',
  '045_brackets_that_change_nothing', '046_answers_typed_as_words',
  '050_answers_as_the_keyboard_spells_them', '053_marking_fast_again', '054_time_to_submit',
  '058_keyboard_spellings_fast', '061_minus_out_of_a_bracket', '066_times_between_numbers_and_zero_terms',
  '071_the_keyboards_e_is_e', '073_logic_proofs_line_by_line', '076_two_law_steps_and_equations',
  '081_hyperbolic_functions_as_typed', '083_file_before_marking',
  '094_removing_a_student_keeps_other_instructors_students', '095_writes_belong_to_the_papers_instructors',
  '097_plain_text_answers_and_regrouped_brackets', '101_a_factor_of_one_is_nothing',
  '105_answers_with_units', '107_papers_without_sets', '110_duplicate_any_paper',
  '115_admit_students_from_the_live_monitor', '116_papers_with_sets',
  '119_display_style_is_not_part_of_an_answer', '120_force_submit_in_one_step',
  '123_quantity_answers_within_a_tolerance', '148_a_part_with_no_unit', '167_matrix_answers_and_partial_labels'];
for (const f of MIG) await x(fs.readFileSync(`${P}/sql/${f}.sql`, 'utf8'));

console.log('\n=== 182 applies ===');
const M182 = fs.readFileSync(P + '/sql/182_row_operations_step_by_step.sql', 'utf8');
await x(M182);
await x(M182);
ck('182 applies, twice', true);
{
  const [v] = await q(M182.slice(M182.indexOf('-- VERIFY')).replace(/^--.*$/gm, '').trim());
  ck("182's VERIFY row is all true", Object.values(v).every(b => b === true), J(v));
}
console.log('\n=== 186 applies over it ===');
const M186 = fs.readFileSync(P + '/sql/186_row_reduction_solves_a_system.sql', 'utf8');
await x(M186);
await x(M186);
ck('186 applies, twice', true);
{
  const [v] = await q(M186.slice(M186.indexOf('-- VERIFY')).replace(/^--.*$/gm, '').trim());
  ck("186's VERIFY row is all true", Object.values(v).every(b => b === true), J(v));
}
// Every inverse case below now runs against 186's mark_rowops: it must mark
// an inverse exactly as 182 did.
for (const [fn, args] of [['mark_rowops', `'[]'::jsonb, '{}'::jsonb, 1`], ['rowops_parse', `'x'`],
  ['rowops_normal', `'x'`], ['rowops_apply', `'[[1]]'::jsonb, '[]'::jsonb, false`], ['rowops_combination', `'r1'`]]) {
  const a = await asAnon(`SELECT public.${fn}(${args})`);
  const b = await asAuth(`SELECT public.${fn}(${args})`);
  ck(`${fn}() is not callable from a browser`, !a.ok && !b.ok, J([a, b]));
}

// Numbers alike to 9 places, so 1/3 in numeric and in a double compare equal.
const round = v => (typeof v === 'number' ? Math.round(v * 1e9) / 1e9 : Array.isArray(v) ? v.map(round)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort().map(([k, w]) => [k, round(w)])) : v);
const sqlNum = v => (Array.isArray(v) ? v.map(sqlNum) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).map(([k, w]) => [k, sqlNum(w)])) : typeof v === 'string' && /^-?[\d.]+$/.test(v) ? Number(v) : v);

console.log('\n=== reading a row operation, both sides alike ===');
const R2m2R1 = [{ t: 2, c: { 1: -2, 2: 1 } }];
const OPS = [
  // The keyboard's arrow, every spelling of the rows.
  ['R_2\\leftarrow R_2-2R_1', R2m2R1],
  ['R_{2}\\leftarrow R_{2}-2R_{1}', R2m2R1],
  ['R2 <- R2 - 2R1', R2m2R1],
  ['r2<-r2-2r1', R2m2R1],
  ['R₂ ← R₂ − 2R₁', R2m2R1],
  ['R_2\\gets R_2-2R_1', R2m2R1],
  ['R_2=R_2-2R_1', R2m2R1],
  ['R_2:=R_2-2R_1', R2m2R1],
  ['R_2\\Leftarrow R_2-2R_1', R2m2R1],
  ['R_2\\le R_2-2R_1', R2m2R1],
  // The other way round: the sum first, the row it goes into last.
  ['-2R_1+R_2\\to R_2', R2m2R1],
  ['R_2-2R_1\\rightarrow R_2', R2m2R1],
  ['-2R1 + R2 -> R2', R2m2R1],
  ['R_2-2R_1\\Rightarrow R_2', R2m2R1],
  // Times signs and brackets.
  ['R_2\\leftarrow R_2-2\\cdot R_1', R2m2R1],
  ['R_2\\leftarrow R_2-2\\times R_1', R2m2R1],
  ['R_2\\leftarrow R_2+\\left(-2\\right)R_1', R2m2R1],
  ['R_2\\leftarrow R_2+(-2)R_1', R2m2R1],
  ['R_2\\leftarrow R_2-2\\left(R_1\\right)', R2m2R1],
  ['R2 <- R2 - 2*R1', R2m2R1],
  ['\\text{Step 1: }R_2\\leftarrow R_2-2R_1', R2m2R1],
  ['Row2 <- Row2 - 2Row1', R2m2R1],
  ['R_{2}\\,\\leftarrow\\,R_{2}-2R_{1}', R2m2R1],
  // Scaling.
  ['R_3\\leftarrow -R_3', [{ t: 3, c: { 3: -1 } }]],
  ['-R_3\\to R_3', [{ t: 3, c: { 3: -1 } }]],
  ['R_2\\leftarrow\\frac{1}{2}R_2', [{ t: 2, c: { 2: 0.5 } }]],
  ['R_2\\leftarrow\\frac12R_2', [{ t: 2, c: { 2: 0.5 } }]],
  ['R_2\\leftarrow\\frac{R_2}{2}', [{ t: 2, c: { 2: 0.5 } }]],
  ['R_2\\leftarrow R_2/2', [{ t: 2, c: { 2: 0.5 } }]],
  ['\\frac{1}{2}R_2\\to R_2', [{ t: 2, c: { 2: 0.5 } }]],
  ['R_2\\to\\frac{1}{2}R_2', [{ t: 2, c: { 2: 0.5 } }]],
  ['R_2\\leftarrow 0.5R_2', [{ t: 2, c: { 2: 0.5 } }]],
  ['R_2\\leftarrow -\\frac{1}{3}R_2', [{ t: 2, c: { 2: -1 / 3 } }]],
  ['R_2\\leftarrow\\left(-\\frac{1}{3}\\right)R_2', [{ t: 2, c: { 2: -1 / 3 } }]],
  // A row scaled and another added in one go, and a row named twice.
  ['R_2\\leftarrow 2R_2-3R_1', [{ t: 2, c: { 1: -3, 2: 2 } }]],
  ['R_2\\leftarrow R_2-R_1-R_1', R2m2R1],
  ['R_1\\leftarrow R_1+R_2+R_3', [{ t: 1, c: { 1: 1, 2: 1, 3: 1 } }]],
  // Swaps.
  ['R_1\\leftrightarrow R_3', [{ swap: [1, 3] }]],
  ['R1 <-> R3', [{ swap: [1, 3] }]],
  ['R₁ ↔ R₃', [{ swap: [1, 3] }]],
  ['R_1\\Leftrightarrow R_3', [{ swap: [1, 3] }]],
  // Two operations on a line.
  ['R_2\\leftarrow R_2-2R_1,R_3\\leftarrow R_3+R_1', [...R2m2R1, { t: 3, c: { 1: 1, 3: 1 } }]],
  ['R_2\\leftarrow R_2-2R_1,\\ R_3\\leftarrow R_3+R_1', [...R2m2R1, { t: 3, c: { 1: 1, 3: 1 } }]],
  ['R_2\\leftarrow R_2-2R_1\\quad R_3\\leftarrow R_3+R_1', [...R2m2R1, { t: 3, c: { 1: 1, 3: 1 } }]],
  ['R_2\\leftarrow R_2-2R_1;R_3\\leftarrow R_3+R_1', [...R2m2R1, { t: 3, c: { 1: 1, 3: 1 } }]],
  ['R_2\\leftarrow R_2-2R_1\\text{ and }R_3\\leftarrow R_3+R_1', [...R2m2R1, { t: 3, c: { 1: 1, 3: 1 } }]],
  ['R_1\\leftrightarrow R_2, R_3\\leftarrow -R_3', [{ swap: [1, 2] }, { t: 3, c: { 3: -1 } }]],
  // Blank.
  ['', []],
  ['   ', []],
  // Not a row operation.
  ['R_2-2R_1', null],                       // no row it goes into
  ['R_2\\leftarrow R_3', null],             // a row replaced by another
  ['R_2\\leftarrow 0R_2', null],            // a row made zero
  ['R_2\\leftarrow R_2-R_2+R_1', null],
  ['R_2\\leftarrow R_2-2', null],           // a number is not a row
  ['R_2\\leftarrow R_2-2R_1\\leftarrow R_3', null],
  ['R_2\\leftarrow R_2-2R_1R_3\\leftarrow R_3+R_1', null],   // two run together
  ['R_2\\leftarrow R_2/0', null],
  ['R_2\\leftarrow\\frac{1}{0}R_2', null],
  ['R_1\\leftrightarrow 2R_3', null],
  ['x\\leftarrow x-2y', null],
  ['\\sqrt{R_2}\\leftarrow R_2', null],
  ['R_{1234}\\leftarrow R_{1234}', null],
  ['R_2\\leftarrow R_2 2R_1', null],         // a missing sign
  ['swap rows 1 and 2', null],
  // Twenty operations on a line are read; more than that are not.
  [Array(20).fill('R_1\\leftrightarrow R_2').join(','), Array(20).fill({ swap: [1, 2] })],
  [Array(21).fill('R_1\\leftrightarrow R_2').join(','), null],
];
for (const [s, want] of OPS) {
  const js = parseRowOps(s);
  const [{ p, n }] = await q(`SELECT public.rowops_parse($1) AS p, public.rowops_normal($1) AS n`, [s]);
  const sq = p === null ? null : sqlNum(p);
  ck(`${J(s)} reads as ${want === null ? 'no operation' : J(want)}`,
    J(round(js)) === J(round(want)) && J(round(sq)) === J(round(want)) && rowOpsNormal(s) === n,
    `js ${J(js)} sql ${J(p)} normal js ${J(rowOpsNormal(s))} sql ${J(n)}`);
}

console.log('\n=== doing it to a matrix, both sides alike ===');
const A3 = [[1, 1, 0, 1, 0, 0], [0, 1, 1, 0, 1, 0], [1, 2, 2, 0, 0, 1]];
const APPLY = [
  ['R_3\\leftarrow R_3-R_1', false, [[1, 1, 0, 1, 0, 0], [0, 1, 1, 0, 1, 0], [0, 1, 2, -1, 0, 1]]],
  ['R_1\\leftrightarrow R_3', false, [[1, 2, 2, 0, 0, 1], [0, 1, 1, 0, 1, 0], [1, 1, 0, 1, 0, 0]]],
  ['R_1\\leftrightarrow R_3', true, null],
  ['R_2\\leftarrow\\frac{1}{3}R_2', false, [[1, 1, 0, 1, 0, 0], [0, 1 / 3, 1 / 3, 0, 1 / 3, 0], [1, 2, 2, 0, 0, 1]]],
  // One after another, R3 uses the new R1; all at once, the old.
  ['R_1\\leftarrow R_1-R_2,R_3\\leftarrow R_3-R_1', false, [[1, 0, -1, 1, -1, 0], [0, 1, 1, 0, 1, 0], [0, 2, 3, -1, 1, 1]]],
  ['R_1\\leftarrow R_1-R_2,R_3\\leftarrow R_3-R_1', true, [[1, 0, -1, 1, -1, 0], [0, 1, 1, 0, 1, 0], [0, 1, 2, -1, 0, 1]]],
  ['R_4\\leftarrow R_4-R_1', false, null],
  ['R_2\\leftarrow R_2-R_5', false, null],
];
for (const [s, all, want] of APPLY) {
  const ops = parseRowOps(s);
  const js = applyRowOps(A3, ops, all);
  const [{ a }] = await q(`SELECT public.rowops_apply($1::jsonb, public.rowops_parse($2), $3) AS a`, [J(A3), s, all]);
  ck(`${J(s)}${all ? ' (all at once)' : ''} gives ${want ? 'its matrix' : 'nothing'}`,
    J(round(js)) === J(round(want)) && J(round(a === null ? null : sqlNum(a))) === J(round(want)), `js ${J(js)} sql ${J(a)}`);
}

console.log('\n=== marking a row reduction, both sides alike ===');
// A look-alike: A with det 1, its inverse whole.
const A = [[1, 1, 0], [0, 1, 1], [1, 2, 2]];
const AINV = [[0, -2, 1], [1, 2, -1], [-1, -1, 1]];
const augTex = M => `\\left[\\begin{array}{ccc|ccc}${M.map(r => r.join('&')).join('\\\\')}\\end{array}\\right]`;
const typed = M => cellsTex(M.map(r => r.map(v => String(v))));
const RUB = (o = {}) => ({ mode: 'rowops', start: augTex(A3), steps: [{ latex: `\\begin{bmatrix}${AINV.map(r => r.join('&')).join('\\\\')}\\end{bmatrix}`, marks: 12 }],
  answer_marks: 3, min_ops: 4, ...o });
// Lines for a route: each operation then the matrix it gives (worked here by
// hand-checked steps below, never by the code under test).
const ROUTE = [
  ['R_3\\leftarrow R_3-R_1', [[1, 1, 0, 1, 0, 0], [0, 1, 1, 0, 1, 0], [0, 1, 2, -1, 0, 1]]],
  ['R_3\\leftarrow R_3-R_2', [[1, 1, 0, 1, 0, 0], [0, 1, 1, 0, 1, 0], [0, 0, 1, -1, -1, 1]]],
  ['R_2\\leftarrow R_2-R_3', [[1, 1, 0, 1, 0, 0], [0, 1, 0, 1, 2, -1], [0, 0, 1, -1, -1, 1]]],
  ['R_1\\leftarrow R_1-R_2', [[1, 0, 0, 0, -2, 1], [0, 1, 0, 1, 2, -1], [0, 0, 1, -1, -1, 1]]],
];
const linesOfRoute = (route, answer = AINV) => [...route.flatMap(([o, M]) => [o, typed(M)]), ...(answer ? [`A^{-1}=${typed(answer)}`] : [])];
// Hand-checked: the route's last matrix is [I | A⁻¹], and A·A⁻¹ = I.
{
  const AA = A.map(r => AINV[0].map((_, j) => r.reduce((s, v, k) => s + v * AINV[k][j], 0)));
  ck('the look-alike inverse is right: A·A⁻¹ = I', J(AA) === J([[1, 0, 0], [0, 1, 0], [0, 0, 1]]));
  ck('the route ends at [I | A⁻¹]', J(ROUTE[3][1].map(r => r.slice(3))) === J(AINV));
}
const swapped = (M, i, j) => { const B = M.map(r => r.slice()); [B[i], B[j]] = [B[j], B[i]]; return B; };
const CASES = [
  // [label, lines, rubric, marks, want, reason]
  ['the whole route and A⁻¹', linesOfRoute(ROUTE), RUB(), 12, 12, 'Correct, with every row operation shown.'],
  ['the route without A⁻¹ written: read off [I | A⁻¹]', linesOfRoute(ROUTE, null), RUB(), 12, 12, 'Correct, with every row operation shown.'],
  ['another route: two operations a step, one all at once',
    ['R_3\\leftarrow R_3-R_1', typed(ROUTE[0][1]),
      'R_3\\leftarrow R_3-R_2,\\ R_2\\leftarrow R_2-R_3', typed(ROUTE[2][1]),
      'R_1\\leftarrow R_1-R_2', typed(ROUTE[3][1]), `A^{-1}=${typed(AINV)}`],
    RUB(), 12, 12, 'Correct, with every row operation shown.'],
  ['a route through fractions and a swap',
    ['R_1\\leftrightarrow R_3', typed(swapped(A3, 0, 2)),
      'R_1\\leftarrow\\frac{1}{2}R_1', cellsTex([['1/2', '1', '1', '0', '0', '1/2'], ['0', '1', '1', '0', '1', '0'], ['1', '1', '0', '1', '0', '0']]),
      'R_1\\leftarrow 2R_1', typed(swapped(A3, 0, 2)),
      'R_1\\leftrightarrow R_3', typed(A3),
      ...linesOfRoute(ROUTE)],
    RUB(), 12, 12, 'Correct, with every row operation shown.'],
  ['every spelling of the arrow along the way',
    ['R3 <- R3 - R1', typed(ROUTE[0][1]), '-R_2+R_3\\to R_3', typed(ROUTE[1][1]),
      'R_2=R_2-R_3', typed(ROUTE[2][1]), 'R₁ ← R₁ − R₂', typed(ROUTE[3][1]), `A^{-1}=${typed(AINV)}`],
    RUB(), 12, 12, 'Correct, with every row operation shown.'],
  // A slip: step 2 wrong; the rest follow from the wrong matrix, so the end is wrong too.
  ['a slip in step 2, carried through',
    ['R_3\\leftarrow R_3-R_1', typed(ROUTE[0][1]),
      'R_3\\leftarrow R_3-R_2', typed([[1, 1, 0, 1, 0, 0], [0, 1, 1, 0, 1, 0], [0, 0, 1, -1, 1, 1]]),
      'R_2\\leftarrow R_2-R_3', typed([[1, 1, 0, 1, 0, 0], [0, 1, 0, 1, 0, -1], [0, 0, 1, -1, 1, 1]]),
      'R_1\\leftarrow R_1-R_2', typed([[1, 0, 0, 0, 0, 1], [0, 1, 0, 1, 0, -1], [0, 0, 1, -1, 1, 1]]),
      `A^{-1}=${typed([[0, 0, 1], [1, 0, -1], [-1, 1, 1]])}`],
    RUB(), 12, 8.5, '3 of 4 row operations right (step 2 does not follow from the matrix before it). The inverse: 6 of 9 entries right.'],
  // 9 marks of working: 3 of the 4 steps it takes is 6.75, down to 6.5; no A⁻¹.
  ['three right steps, then stopped', linesOfRoute(ROUTE.slice(0, 3), null), RUB(), 12, 6.5,
    '3 of 3 row operations right; the left side did not reach I. The inverse was not given.'],
  ['one right step, then stopped', linesOfRoute(ROUTE.slice(0, 1), null), RUB(), 12, 2,
    '1 of 1 row operation right; the left side did not reach I. The inverse was not given.'],
  ['a matrix with no operation', [typed(ROUTE[0][1]), ...linesOfRoute(ROUTE.slice(1))], RUB(), 12, 9.5,
    '3 of 4 row operations right (step 1 has no row operation). The inverse is right.'],
  ['an operation that cannot be read', ['R_3-R_1', typed(ROUTE[0][1]), ...linesOfRoute(ROUTE.slice(1))], RUB(), 12, 9.5,
    '3 of 4 row operations right (step 1 has a row operation that could not be read). The inverse is right.'],
  ['more than 400 lines: not marked', Array.from({ length: 401 }, (_, i) => (i % 2 ? typed(ROUTE[0][1]) : ROUTE[0][0])), RUB(), 12, 0,
    'There are more than 400 lines to mark.'],
  // Two operations on one line count as two on two lines.
  ['two operations on one line, then stopped', ['R_3\\leftarrow R_3-R_1,\\ R_3\\leftarrow R_3-R_2', typed(ROUTE[1][1])], RUB(), 12, 4.5,
    '2 of 2 row operations right; the left side did not reach I. The inverse was not given.'],
  ['the same two on two lines, then stopped', linesOfRoute(ROUTE.slice(0, 2), null), RUB(), 12, 4.5,
    '2 of 2 row operations right; the left side did not reach I. The inverse was not given.'],
  ['two operations on one line, one of them slipped', ['R_3\\leftarrow R_3-R_1,\\ R_3\\leftarrow R_3-R_2', typed(ROUTE[0][1]),
    ...linesOfRoute(ROUTE.slice(2))], RUB(), 12, 5,
    // Step 2 starts from the student's own step-1 matrix, so it does not follow either.
    '1 of 4 row operations right (step 1 does not follow from the matrix before it). The inverse is right.'],
  ['an operation with its matrix left out', ['R_3\\leftarrow R_3-R_1', ...linesOfRoute(ROUTE)], RUB(), 12, 10,
    '4 of 5 row operations right (step 1 has no 3 × 6 matrix of numbers). The inverse is right.'],
  ['a matrix the wrong size', ['R_3\\leftarrow R_3-R_1', typed(ROUTE[0][1].map(r => r.slice(0, 3))), ...linesOfRoute(ROUTE.slice(1))],
    RUB(), 12, 7.5, '2 of 4 row operations right (step 1 has no 3 × 6 matrix of numbers). The inverse is right.'],
  ['an unused step (no operation, the matrix copied) costs nothing',
    [...linesOfRoute(ROUTE.slice(0, 2), null), typed(ROUTE[1][1]), ...linesOfRoute(ROUTE.slice(2))],
    RUB(), 12, 12, 'Correct, with every row operation shown.'],
  ['the answer alone', [`A^{-1}=${typed(AINV)}`], RUB(), 12, 3, 'No row operations were written. The inverse is right.'],
  ['the answer alone, one entry wrong', [`A^{-1}=${typed([[0, -2, 1], [1, 2, -1], [-1, -1, 2]])}`], RUB(), 12, 2.5,
    'No row operations were written. The inverse: 8 of 9 entries right.'],
  ['the answer in fractions and decimals counts by value',
    [...linesOfRoute(ROUTE, null), `A^{-1}=${cellsTex([['0', '-4/2', '1'], ['\\frac{2}{2}', '2.0', '-1'], ['-1', '(-1)', '1']])}`],
    RUB(), 12, 12, 'Correct, with every row operation shown.'],
  ['the answer the wrong size', [...linesOfRoute(ROUTE, null), `A^{-1}=${typed([[0, -2], [1, 2]])}`], RUB(), 12, 9,
    '4 of 4 row operations right. The inverse is not 3 × 3.'],
  ['a 3 × 3 answer not last is a step matrix', [`A^{-1}=${typed(AINV)}`, 'R_3\\leftarrow R_3-R_1', typed(ROUTE[0][1])], RUB(), 12, 2,
    '1 of 2 row operations right (step 1 has no row operation); the left side did not reach I. The inverse was not given.'],
  ['a jump straight to [I | A⁻¹]', ['R_1\\leftarrow R_1-R_2', typed(ROUTE[3][1]), `A^{-1}=${typed(AINV)}`], RUB(), 12, 3,
    '0 of 1 row operation right (step 1 does not follow from the matrix before it). The inverse is right.'],
  ['nothing', [], RUB(), 12, 0, 'Nothing was written.'],
  ['blank lines only', ['', ' '], RUB(), 12, 0, 'Nothing was written.'],
  ['an empty entry', ['R_3\\leftarrow R_3-R_1', cellsTex([['1', '1', '0', '1', '0', '0'], ['0', '1', '1', '0', '1', '0'], ['0', '1', '2', '-1', '\\placeholder{}', '1']]),
    ...linesOfRoute(ROUTE.slice(1))], RUB(), 12, 7.5, '2 of 4 row operations right (step 1 has no 3 × 6 matrix of numbers). The inverse is right.'],
  // The scheme's own numbers.
  ['answer_marks 0: all for the working', linesOfRoute(ROUTE.slice(0, 2), null), RUB({ answer_marks: 0 }), 12, 6,
    '2 of 2 row operations right; the left side did not reach I. The inverse was not given.'],
  ['min_ops as a string is 1', linesOfRoute(ROUTE.slice(0, 2), null), RUB({ min_ops: '5' }), 12, 6,
    '2 of 2 row operations right; the left side did not reach I. The inverse was not given.'],
  ['never more than the item', linesOfRoute(ROUTE), RUB({ answer_marks: 20 }), 12, 12, 'Correct, with every row operation shown.'],
  ['no key: nothing marked', linesOfRoute(ROUTE), { mode: 'rowops', steps: [] }, 12, 0, 'This question has no row-reduction key.'],
];
for (const [label, lines, rubric, marks, want, reason] of CASES) {
  const js = markRowOps(lines, rubric, marks);
  const [{ m: sq }] = await q(`SELECT public.mark_rowops($1::jsonb, $2::jsonb, $3) AS m`, [J(lines), J(rubric), marks]);
  const same = Number(sq.marks) === js.marks && sq.reason === js.reason
    && J(sq.line_steps) === J(js.lineSteps)
    && (js.steps === undefined || (sq.steps === js.steps && sq.steps_right === js.stepsRight
      && sq.ops === js.ops && sq.ops_right === js.opsRight
      && sq.entries_right === js.entriesRight && sq.reached === js.reached));
  ck(`${label} → ${want}`, js.marks === want && js.reason === reason && same,
    `js ${J({ ...js })} sql ${J(sq)}`);
  const d = markAnswer(lines, { ...rubric, marks });
  ck('  …and markAnswer() agrees', d.marks === Math.min(want, marks) && d.reason === reason && d.total === marks
    && d.correct === (want >= marks && marks > 0), J(d));
}
{
  const m = markRowOps(linesOfRoute(ROUTE), RUB(), 12);
  ck('line_steps: each line of a right step carries its step, A⁻¹ one past the last',
    J(m.lineSteps) === J([1, 1, 2, 2, 3, 3, 4, 4, 5]), J(m.lineSteps));
  const s = markRowOps(CASES[5][1], RUB(), 12);
  ck('…and a wrong step\'s lines carry none; later steps that follow from it carry theirs', J(s.lineSteps) === J([1, 1, null, null, 3, 3, 4, 4, null]), J(s.lineSteps));
}
console.log('\n=== solving a system, both sides alike (186) ===');
// A look-alike: x + y + z = 6, x + 2y + 3z = 14, 2x + y + z = 7, so (1, 2, 3).
const S = [[1, 1, 1, 6], [1, 2, 3, 14], [2, 1, 1, 7]];
const SX = [[1], [2], [3]];
const sysTex = M => `\\left[\\begin{array}{ccc|c}${M.map(r => r.join('&')).join('\\\\')}\\end{array}\\right]`;
const SRUB = (o = {}) => ({ mode: 'rowops', start: sysTex(S), steps: [{ latex: '\\begin{bmatrix}1\\\\2\\\\3\\end{bmatrix}', marks: 5 }],
  answer_marks: 2, min_ops: 3, ...o });
const SROUTE = [   // to row echelon form, worked by hand
  ['R_2\\leftarrow R_2-R_1', [[1, 1, 1, 6], [0, 1, 2, 8], [2, 1, 1, 7]]],
  ['R_3\\leftarrow R_3-2R_1', [[1, 1, 1, 6], [0, 1, 2, 8], [0, -1, -1, -5]]],
  ['R_3\\leftarrow R_3+R_2', [[1, 1, 1, 6], [0, 1, 2, 8], [0, 0, 1, 3]]],
];
const SON = [      // on to [I | X]
  ['R_2\\leftarrow R_2-2R_3', [[1, 1, 1, 6], [0, 1, 0, 2], [0, 0, 1, 3]]],
  ['R_1\\leftarrow R_1-R_3', [[1, 1, 0, 3], [0, 1, 0, 2], [0, 0, 1, 3]]],
  ['R_1\\leftarrow R_1-R_2', [[1, 0, 0, 1], [0, 1, 0, 2], [0, 0, 1, 3]]],
];
{
  const ok = S.every(r => r[0] * 1 + r[1] * 2 + r[2] * 3 === r[3]);
  ck('the look-alike system\'s solution is (1, 2, 3)', ok);
}
const sLines = (route, X = SX) => [...route.flatMap(([o, M]) => [o, typed(M)]), ...(X ? [`X=${typed(X)}`] : [])];
const SCASES = [
  ['elimination to row echelon form, then X', sLines(SROUTE), SRUB(), 5, 5, 'Correct, with every row operation shown.'],
  ['row echelon form, X not typed', sLines(SROUTE, null), SRUB(), 5, 3, '3 of 3 row operations right. The solution was not given.'],
  ['on to [I | X], X not typed: read off its last column', sLines([...SROUTE, ...SON], null), SRUB(), 5, 5, 'Correct, with every row operation shown.'],
  ['on to [I | X], and X typed', sLines([...SROUTE, ...SON]), SRUB(), 5, 5, 'Correct, with every row operation shown.'],
  ['a pivot left as 3, not 1: still row echelon form', [...sLines(SROUTE.slice(0, 2), null), 'R_3\\leftarrow 3R_3+3R_2',
    typed([[1, 1, 1, 6], [0, 1, 2, 8], [0, 0, 3, 9]]), `X=${typed(SX)}`], SRUB(), 5, 5, 'Correct, with every row operation shown.'],
  ['one unknown wrong', sLines(SROUTE, [[1], [2], [4]]), SRUB(), 5, 4, '3 of 3 row operations right. The solution: 2 of 3 entries right.'],
  ['X typed as a row', [...sLines(SROUTE, null), 'X=\\begin{bmatrix}1 & 2 & 3\\end{bmatrix}'], SRUB(), 5, 3,
    '3 of 3 row operations right. The solution is not 3 × 1.'],
  ['stopped before row echelon form', sLines(SROUTE.slice(0, 2)), SRUB(), 5, 4,
    '2 of 2 row operations right; the left side did not reach row echelon form. The solution is right.'],
  ['a slip in step 2, carried through', ['R_2\\leftarrow R_2-R_1', typed(SROUTE[0][1]), 'R_3\\leftarrow R_3-2R_1',
    typed([[1, 1, 1, 6], [0, 1, 2, 8], [0, -1, -1, -4]]), 'R_3\\leftarrow R_3+R_2', typed([[1, 1, 1, 6], [0, 1, 2, 8], [0, 0, 1, 4]]),
    `X=${typed([[2], [0], [4]])}`], SRUB(), 5, 2,
    '2 of 3 row operations right (step 2 does not follow from the matrix before it). The solution: 0 of 3 entries right.'],
  ['X alone, no working', [`X=${typed(SX)}`], SRUB(), 5, 2, 'No row operations were written. The solution is right.'],
  ['a wrong last matrix with a 0 on the diagonal: not row echelon form', ['R_2\\leftarrow R_2-R_1', typed(SROUTE[0][1]),
    'R_3\\leftarrow R_3-2R_1', typed(SROUTE[1][1]), 'R_3\\leftarrow R_3+R_2', typed([[1, 1, 1, 6], [0, 1, 2, 8], [0, 0, 0, 0]])],
    SRUB(), 5, 1.5, '2 of 3 row operations right (step 3 does not follow from the matrix before it); the left side did not reach row echelon form. The solution was not given.'],
];
for (const [label, lines, rubric, marks, want, reason] of SCASES) {
  const js = markRowOps(lines, rubric, marks);
  const [{ m: sq }] = await q(`SELECT public.mark_rowops($1::jsonb, $2::jsonb, $3) AS m`, [J(lines), J(rubric), marks]);
  const same = Number(sq.marks) === js.marks && sq.reason === js.reason && J(sq.line_steps) === J(js.lineSteps)
    && sq.steps === js.steps && sq.steps_right === js.stepsRight && sq.ops === js.ops && sq.ops_right === js.opsRight
    && sq.entries_right === js.entriesRight && sq.entries === js.entries && sq.reached === js.reached;
  ck(`system: ${label} → ${want}`, js.marks === want && js.reason === reason && same, `js ${J({ ...js })} sql ${J(sq)}`);
  const d = markAnswer(lines, { ...rubric, marks });
  ck('  …and markAnswer() agrees', d.marks === Math.min(want, marks) && d.reason === reason, J(d));
}
ck('isSystemStart: n × (n + 1) only', isSystemStart(3, 4) && isSystemStart(2, 3) && !isSystemStart(3, 6) && !isSystemStart(1, 2) && !isSystemStart(0, 0));
{
  const l = sLines(SROUTE);
  const lay = rowOpsLayout(l, 4, 3);
  ck('rowOpsLayout reads X as a system\'s answer', lay.steps.length === 3 && lay.answer === l[l.length - 1], J(lay));
  const lay2 = rowOpsLayout(l.filter((_, i) => i !== 1), 4, 3);   // a step's matrix lost: read by content
  ck('…also read line by line', lay2.answer === l[l.length - 1] && lay2.steps.length === 3, J(lay2));
}

ck('isRowOps reads the mode', isRowOps({ mode: 'rowops' }) && isRowOps('rowops') && !isRowOps({ mode: 'matrix' }) && !isRowOps(null));
ck('markRowOpsAnswer takes the item from its steps without marks',
  markRowOpsAnswer(linesOfRoute(ROUTE), { ...RUB(), steps: [{ latex: RUB().steps[0].latex, marks: 12 }] }).total === 12);

console.log('\n=== the exam screen\'s helpers ===');
{
  ck('the preview writes R₂ ← R₂ − 2R₁ back', rowOpsTex(parseRowOps('-2R1 + R2 -> R2')) === 'R_{2}\\leftarrow R_{2}-2R_{1}', rowOpsTex(parseRowOps('-2R1 + R2 -> R2')));
  ck('…a half as a fraction, a swap, two operations',
    rowOpsTex(parseRowOps('R_2\\leftarrow R_2/2, R_1\\leftrightarrow R_3')) === 'R_{2}\\leftarrow \\frac{1}{2}R_{2},\\quad R_{1}\\leftrightarrow R_{3}',
    rowOpsTex(parseRowOps('R_2\\leftarrow R_2/2, R_1\\leftrightarrow R_3')));
  ck('…and −R₃', rowOpsTex(parseRowOps('R_3\\leftarrow -R_3')) === 'R_{3}\\leftarrow -R_{3}');
  const steps = [{ op: 'R_3\\leftarrow R_3-R_1', mat: typed(ROUTE[0][1]) }, { op: '', mat: typed(ROUTE[0][1]) }];
  const lines = rowOpsLines(steps, `A^{-1}=${typed(AINV)}`);
  ck('the screen stores op, matrix, op, matrix, answer', J(lines) === J(['R_3\\leftarrow R_3-R_1', typed(ROUTE[0][1]), '', typed(ROUTE[0][1]), `A^{-1}=${typed(AINV)}`]));
  ck('…and reads them back as it wrote them', J(rowOpsLayout(lines, 6)) === J({ steps, answer: `A^{-1}=${typed(AINV)}` }));
  const saved = lines.filter(l => l.trim());
  const back = rowOpsLayout(saved, 6);
  ck('a saved answer, blanks gone, reads back step by step',
    back.steps.length === 2 && back.steps[1].op === '' && back.steps[1].mat === typed(ROUTE[0][1]) && back.answer === `A^{-1}=${typed(AINV)}`, J(back));
  const noAns = rowOpsLayout(['R_3\\leftarrow R_3-R_1', 'R_3\\leftarrow R_3-R_2', typed(ROUTE[1][1])], 6);
  ck('…an operation with no matrix keeps its step', noAns.steps.length === 2 && noAns.steps[0].mat === '' && noAns.answer === '', J(noAns));
  ck('the start reads from the Given', sameNumbers(numbersOf(matrixCells(`\\left[A\\mid I\\right]=${augTex(A3)}`)), A3));
  ck('no steps yet: nothing', J(rowOpsLayout([], 6)) === J({ steps: [], answer: '' }));
}

console.log('\n=== a whole sitting ===');
const PAPER = '7a1c9e22-7a3b-4c4d-9e8f-1a2b3c4d5e69';
await x(`INSERT INTO public.assessments (id,kind,title,target_section,instructor_id,is_open,
    duration_minutes,allow_retakes,show_answers, uses_sets)
  VALUES ('${PAPER}','seatwork','Look-alike row reduction','Math 101 -1A','${INS}',true,60,false,true,false);`);
const GIVEN = `\\left[A\\mid I\\right]=${augTex(A3)}`;
await q(`INSERT INTO public.questions (exam_id, assessment_id, question_number, question_text,
    question_type, choices, correct_answer, marks, work_given, work_variable, work_rubric)
  VALUES ($1,$1,1,'Find the inverse by row operations.','worked_solution','[]'::jsonb,NULL,12,$2,NULL,$3::jsonb),
         ($1,$1,2,'Find det A.','worked_solution','[]'::jsonb,NULL,3,'A',NULL,$4::jsonb),
         ($1,$1,3,'Pick one','multiple_choice','["a","b","c","d"]'::jsonb,2,1,NULL,NULL,NULL)`,
  [PAPER, GIVEN, J(RUB()), J({ steps: [{ latex: '1', marks: 3 }], accept: [] })]);
const ids = await q(`SELECT id, question_number FROM public.questions WHERE exam_id=$1 ORDER BY question_number`, [PAPER]);
const qid = n => ids.find(r => r.question_number === n).id;
const sit = async (work, picked) => {
  await x(`DELETE FROM public.results WHERE student_id='${STU}'; DELETE FROM public.live_sessions WHERE student_id='${STU}'`);
  await q(`INSERT INTO public.live_sessions (student_id, exam_id, assessment_id, student_name, status, work_answers_json)
           VALUES ($1,$2,$2,'One, Student','active',$3::jsonb)`, [STU, PAPER, J(work)]);
  return (await q(`SELECT public.submit_assessment($1,$2,$3::jsonb,60,0,'[]'::jsonb) AS r`, [STU, PAPER, J(picked)]))[0].r;
};
{
  // As the exam screen stores it: blanks kept between the steps.
  const screen = rowOpsLines([...ROUTE.map(([o, M]) => ({ op: o, mat: typed(M) })), { op: '', mat: typed(ROUTE[3][1]) }], `A^{-1}=${typed(AINV)}`);
  const r = await sit({ [qid(1)]: { lines: screen }, [qid(2)]: { lines: ['1'] } }, { [qid(3)]: 2 });
  ck('every item right: 15 of 15 typed marks', Number(r.work_marks) === 15 && Number(r.work_total) === 15, J(r));
  const [{ a }] = await q(`SELECT answers_json -> $2 AS a FROM public.results WHERE student_id=$1`, [STU, qid(1)]);
  ck('the working is stored without its blanks, marked, with line_steps for the review',
    Number(a.marks) === 12 && a.correct === true && J(a.lines) === J(screen.filter(l => l.trim()))
    && J(a.line_steps) === J([1, 1, 2, 2, 3, 3, 4, 4, null, 5]), J(a));
  const r2 = await sit({ [qid(1)]: { lines: CASES[5][1] } }, {});
  ck('a slip carried through: 8.5 of 12', Number(r2.work_marks) === 8.5, J(r2));
  const [{ b }] = await q(`SELECT answers_json -> $2 AS b FROM public.results WHERE student_id=$1`, [STU, qid(1)]);
  ck('…its reason names the step and quotes no key', b.reason === CASES[5][5] && !/-2|\\\\begin/.test(b.reason), J(b));
}

console.log('\n=== the exam screen learns the mode and the Given, nothing of the key ===');
{
  await x(`DELETE FROM public.results WHERE student_id='${STU}'; DELETE FROM public.live_sessions WHERE student_id='${STU}'`);
  const r = await asAnon(`SELECT question_number, work_mode, work_given FROM public.get_exam_questions($1,$2,$3) ORDER BY 1`, [PAPER, STU, TOK]);
  ck('get_exam_questions works for the student', r.ok, r.message);
  const rows = r.ok ? r.rows : [];
  ck('the item arrives as a row reduction, with [A | I] to start from', rows[0]?.work_mode === 'rowops' && rows[0]?.work_given === GIVEN, J(rows[0]));
  const raw = J(rows);
  ck('…and no key or rubric is sent', r.ok && !/answer_marks|min_ops|"steps"|0&-2&1/.test(raw), raw.slice(0, 300));
}

console.log('\n=== quick enough ===');
{
  const MANY = '8b1c9e22-7a3b-4c4d-9e8f-1a2b3c4d5e6a';
  await x(`INSERT INTO public.assessments (id,kind,title,target_section,instructor_id,is_open,duration_minutes,allow_retakes,show_answers,uses_sets)
    VALUES ('${MANY}','seatwork','Many row reductions','Math 101 -1A','${INS}',true,60,false,true,false);`);
  // A long route: every step there and back again, twice, then the route.
  const long = [];
  for (let k = 0; k < 4; k++) long.push('R_1\\leftrightarrow R_3', typed(swapped(A3, 0, 2)), 'R_1\\leftrightarrow R_3', typed(A3));
  long.push(...linesOfRoute(ROUTE));
  const work = {};
  for (let n = 1; n <= 10; n++) {
    await q(`INSERT INTO public.questions (exam_id, assessment_id, question_number, question_text, question_type, choices, marks, work_given, work_rubric)
      VALUES ($1,$1,$2,'Find it.','worked_solution','[]'::jsonb,12,$3,$4::jsonb)`, [MANY, n, GIVEN, J(RUB())]);
  }
  for (const { id } of await q(`SELECT id FROM public.questions WHERE exam_id = $1`, [MANY])) work[id] = { lines: long };
  await x(`DELETE FROM public.results WHERE student_id='${STU}'; DELETE FROM public.live_sessions WHERE student_id='${STU}'`);
  await q(`INSERT INTO public.live_sessions (student_id, exam_id, assessment_id, student_name, status, work_answers_json)
           VALUES ($1,$2,$2,'One, Student','active',$3::jsonb)`, [STU, MANY, J(work)]);
  const t0 = Date.now();
  const [{ r }] = await q(`SELECT public.submit_assessment($1,$2,'{}'::jsonb,60,0,'[]'::jsonb) AS r`, [STU, MANY]);
  const ms = Date.now() - t0;
  ck(`10 row reductions of 12 steps each, all right, marked 10 × 12 in ${ms} ms`,
    Number(r.work_marks) === 120 && Number(r.work_total) === 120 && ms < 5000, `${ms} ms ${J(r)}`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
