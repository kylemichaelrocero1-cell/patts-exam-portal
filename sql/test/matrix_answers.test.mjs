// sql/167: a matrix typed as the answer, marked entry by entry, and a ∂
// label set aside as a d label is.
//
//   * matrix_cells(), matrix_entry_number(), matrix_entry_equal() and
//     mark_matrix() and their JS twins (src/lib/matrixAnswer.js) read every
//     answer alike — the dashboard re-marks with the JS, and saving there
//     overwrites the database's mark — and so does markAnswer();
//   * what the maths keyboard writes for a matrix (a space after \\, empty
//     cells as \placeholder{}) reads as the matrix it shows;
//   * the scheme: the key's size, each entry by value; with partial, the
//     share of the points the right entries make, rounded down to the half
//     point, so never full marks with an entry wrong, never less than 0;
//   * normalize_math() and math_as_number() set a ∂ label aside on both
//     sides, and a ∂ label is still judged where a key carries a d label;
//   * a whole sitting through submit_assessment() marks matrix items and
//     leaves every other item as it was; the exam screen learns the mode,
//     never the key; a sitting of many matrix items is quick;
//   * 167 runs twice, and its VERIFY row is all true.
//
// Look-alike matrices only — never a real paper's.
//
//   npm run test:matrix
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { matrixCells, matrixEntryNumber, matrixEntryEqual, markMatrix, markMatrixAnswer, isMatrix } from '../../src/lib/matrixAnswer.js';
import { normalizeMath, mathAsNumber } from '../../src/lib/mathNormalize.js';
import { answerVerdict } from '../../src/lib/stepMarking.js';
import { markAnswer } from '../../src/lib/workedSolution.js';
import { MATRIX_PALETTE, MATRIX_KEYBOARD, MATRIX_SIZES, MATH_PALETTE, FUNCTION_KEYBOARD } from '../../src/lib/mathPalette.js';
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
  '123_quantity_answers_within_a_tolerance', '148_a_part_with_no_unit'];
for (const f of MIG) await x(fs.readFileSync(`${P}/sql/${f}.sql`, 'utf8'));

// Before 167: what the database made of a ∂ label, kept to show 167 only adds.
const PARTIAL_LINES = ['\\frac{\\partial z}{\\partial x}=2xy', '\\frac{\\partial^2 z}{\\partial x^2}=2y',
  '\\frac{\\partial^2f}{\\partial y\\partial x}=6x^2', '\\frac{\\partial}{\\partial x}f(x,y)=3', '\\partial z/\\partial x=4',
  '\\frac{\\partial z}{\\partial x}', '2xy', '\\frac{dy}{dx}=3x^2', "y'=3x^2"];
const before = {};
for (const l of PARTIAL_LINES) before[l] = (await q(`SELECT public.normalize_math($1) n`, [l]))[0].n;

console.log('\n=== 167 applies ===');
const M = fs.readFileSync(P + '/sql/167_matrix_answers_and_partial_labels.sql', 'utf8');
await x(M);
await x(M);
ck('167 applies, twice', true);
{
  const [v] = await q(M.slice(M.indexOf('-- VERIFY')).replace(/^--.*$/gm, '').trim());
  ck("167's VERIFY row is all true", Object.values(v).every(b => b === true), J(v));
}
for (const [fn, args] of [['mark_matrix', `'[]'::jsonb, '{}'::jsonb, 1`], ['matrix_cells', `'x'`],
  ['matrix_entry_equal', `'1','1'`], ['matrix_entry_number', `'1'`]]) {
  const a = await asAnon(`SELECT public.${fn}(${args})`);
  const b = await asAuth(`SELECT public.${fn}(${args})`);
  ck(`${fn}() is not callable from a browser`, !a.ok && !b.ok, J([a, b]));
}
{
  const a = await asAnon(`SELECT public.score_worked_answers('${STU}', '${STU}', NULL)`);
  ck('score_worked_answers() is still not callable by a student', !a.ok);
}

console.log('\n=== reading a matrix, both sides alike ===');
const READS = [
  // What the keyboard writes: a space after \\, a space round &.
  ['\\begin{bmatrix}-6 & 15\\\\ 7 & 22\\end{bmatrix}', [['-6', '15'], ['7', '22']]],
  ['A+B=\\begin{bmatrix}-6 & 15\\\\ 7 & 22\\end{bmatrix}', [['-6', '15'], ['7', '22']]],
  ['2A = \\begin{pmatrix}4&-2\\end{pmatrix}', [['4', '-2']]],
  ['\\left[\\begin{matrix}1&2\\\\3&4\\end{matrix}\\right]', [['1', '2'], ['3', '4']]],
  ['\\begin{Bmatrix}1\\\\2\\\\3\\end{Bmatrix}', [['1'], ['2'], ['3']]],
  ['\\begin{array}{cc}1&2\\\\3&4\\end{array}', [['1', '2'], ['3', '4']]],
  ['\\begin{bmatrix}1&2\\\\3&4\\\\\\end{bmatrix}', [['1', '2'], ['3', '4']]],          // a trailing \\
  ['\\begin{bmatrix}1&2\\cr 3&4\\end{bmatrix}', [['1', '2'], ['3', '4']]],
  ['\\begin{bmatrix}\\frac{1}{2} & -\\frac{3}{2}\\\\ 0.5 & 1/2\\end{bmatrix}', [['\\frac{1}{2}', '-\\frac{3}{2}'], ['0.5', '1/2']]],
  ['\\begin{bmatrix}3 & \\placeholder{}\\\\ \\placeholder{} & \\placeholder{}\\end{bmatrix}', [['3', ''], ['', '']]],
  ['\\begin{bmatrix}-6 &  & 15\\\\ 7 &  & 22\\end{bmatrix}', [['-6', '', '15'], ['7', '', '22']]],
  ['\\begin{bmatrix}1&2\\\\\\\\3&4\\end{bmatrix}', [['1', '2'], [''], ['3', '4']]],    // an empty row in the middle
  ['\\begin{bmatrix}1 &−2\\end{bmatrix}', [['1', '-2']]],
  ['\\begin{bmatrix}1\\,&\\;2\\end{bmatrix}', [['1', '2']]],
  ['\\begin{bmatrix}x+1&2y\\end{bmatrix}', [['x+1', '2y']]],
  // Not one matrix: the question, or no matrix at all.
  ['2\\begin{bmatrix}1&2\\end{bmatrix}', null],
  ['\\begin{bmatrix}1&2\\end{bmatrix}+\\begin{bmatrix}3&4\\end{bmatrix}', null],
  ['\\begin{bmatrix}1&2\\end{pmatrix}', null],
  ['\\begin{bmatrix}\\begin{bmatrix}1\\end{bmatrix}&2\\end{bmatrix}', null],
  ['\\begin{bmatrix}\\end{bmatrix}', null],
  ['\\begin{bmatrix}1&2\\end{bmatrix}=', null],
  ['\\begin{vmatrix}1&2\\\\3&4\\end{vmatrix}', null],
  ['-6, 15, 7, 22', null], ['', null], ['5', null],
];
for (const [text, want] of READS) {
  const js = matrixCells(text);
  const [{ c: sq }] = await q(`SELECT public.matrix_cells($1) AS c`, [text]);
  ck(`${J(text)} reads ${J(want)} on both sides`, J(js) === J(want) && J(sq) === J(want), `js ${J(js)} sql ${J(sq)}`);
}
// Every way a cell can arrive from the keyboard, and the whole key, round the loop.
for (const [r, c] of MATRIX_SIZES) {
  const blank = MATRIX_PALETTE.find(s => s.title === `${r} × ${c} matrix`).insert;
  const filled = blank.split('#?').map((p, i, a) => (i < a.length - 1 ? p + String(i + 1) : p)).join('');
  const cells = matrixCells(filled);
  ck(`the ${r} × ${c} button writes a ${r} × ${c} matrix`, cells && cells.length === r && cells.every(row => row.length === c), J(cells));
}
ck('the keyboard tab offers the same sizes as the strip',
  J(MATRIX_KEYBOARD.rows.flat().filter(k => /\\begin/.test(k?.insert || '')).map(k => k.insert)) === J(MATRIX_PALETTE.filter(s => s.insert).map(s => s.insert)));
ck('the row and column keys run commands, on the strip and the keyboard',
  ['addRowAfter', 'addColumnAfter', 'removeRow', 'removeColumn'].every(c => MATRIX_PALETTE.some(s => s.command === c)
    && MATRIX_KEYBOARD.rows.flat().some(k => Array.isArray(k?.command) && k.command.includes(c))));
ck('every keyboard row fits a phone (10 keys at most)', MATRIX_KEYBOARD.rows.every(r => r.length <= 10)
  && FUNCTION_KEYBOARD.rows.every(r => r.length <= 10));
ck('∂ is on the calculus strip and the f(x) tab',
  MATH_PALETTE.some(s => s.insert === '\\partial') && MATH_PALETTE.some(s => s.insert === '\\frac{\\partial #?}{\\partial #?}')
  && FUNCTION_KEYBOARD.rows.flat().some(k => k?.insert === '\\partial'));

console.log('\n=== an entry, both sides alike ===');
const NUMBERS = [['6', 6], ['-6', -6], ['(-6)', -6], ['4.5', 4.5], ['\\frac{9}{2}', 4.5], ['\\frac{-9}{2}', -4.5],
  ['-\\frac{9}{2}', -4.5], ['9/2', 4.5], ['-9/2', -4.5], ['\\frac92', 4.5], ['0', 0], ['x', null], ['', null],
  ['9/0', null], ['2x', null], ['3+1', null], ['1.', null]];
for (const [e, want] of NUMBERS) {
  const js = matrixEntryNumber(e);
  const [{ n }] = await q(`SELECT public.matrix_entry_number($1) AS n`, [e]);
  const sq = n === null ? null : Number(n);
  ck(`entry ${J(e)} is ${want} on both sides`, js === want && sq === want, `js ${js} sql ${sq}`);
}
const PAIRS = [['1/2', '\\frac{1}{2}', true], ['0.5', '\\frac{1}{2}', true], ['-0.5', '\\frac{1}{2}', false],
  ['(-3)', '-3', true], ['\\frac{6}{4}', '1.5', true], ['1.50', '1.5', true], ['1.49', '1.5', false],
  ['', '0', false], ['0', '', false], ['2x', '2x', true], ['x2', '2x', false], ['(x+1)', 'x+1', true],
  ['3', '2x', false], ['0.333', '\\frac{1}{3}', false], ['\\frac{2}{6}', '\\frac{1}{3}', true]];
for (const [a, b, want] of PAIRS) {
  const js = matrixEntryEqual(a, b);
  const [{ e }] = await q(`SELECT public.matrix_entry_equal($1, $2) AS e`, [a, b]);
  ck(`${J(a)} ${want ? 'is' : 'is not'} ${J(b)} on both sides`, js === want && e === want, `js ${js} sql ${e}`);
}

console.log('\n=== marking, both sides alike ===');
const K22 = '\\begin{bmatrix}-6&15\\\\7&-22\\end{bmatrix}';
const KHALF = '\\begin{bmatrix}\\frac{5}{2}&-1\\\\0&\\frac{7}{2}\\end{bmatrix}';
const R = (latex, extra = {}) => ({ mode: 'matrix', steps: [{ latex, marks: 2 }], ...extra });
const CASES = [
  // [lines, rubric, item marks, want marks, want reason]
  [['\\begin{bmatrix}-6 & 15\\\\ 7 & -22\\end{bmatrix}'], R(K22, { partial: true }), 2, 2, 'Correct answer.'],
  [['A+B=\\begin{bmatrix}-6 & 15\\\\ 7 & -22\\end{bmatrix}'], R(K22, { partial: true }), 2, 2, 'Correct answer.'],
  [['\\begin{pmatrix}(-6)&15\\\\7&(-22)\\end{pmatrix}'], R(K22), 2, 2, 'Correct answer.'],
  [['\\begin{bmatrix}-6 & 15\\\\ 7 & 22\\end{bmatrix}'], R(K22, { partial: true }), 2, 1.5, '3 of 4 entries right.'],
  [['\\begin{bmatrix}-6 & 15\\\\ 7 & 22\\end{bmatrix}'], R(K22), 2, 0, '3 of 4 entries right.'],
  [['\\begin{bmatrix}6 & -15\\\\ -7 & 22\\end{bmatrix}'], R(K22, { partial: true }), 2, 0, '0 of 4 entries right.'],
  [['\\begin{bmatrix}-6 & \\placeholder{}\\\\ 7 & -22\\end{bmatrix}'], R(K22, { partial: true }), 2, 1.5, '3 of 4 entries right.'],
  [['\\begin{bmatrix}-6 & 15 & 0\\\\ 7 & -22 & 0\\end{bmatrix}'], R(K22, { partial: true }), 2, 0, 'The matrix is not the right size.'],
  [['\\begin{bmatrix}-6 & 15\\end{bmatrix}'], R(K22, { partial: true }), 2, 0, 'The matrix is not the right size.'],
  [['2\\begin{bmatrix}-3&7.5\\\\3.5&-11\\end{bmatrix}'], R(K22, { partial: true }), 2, 0, 'Not written as a matrix. Make one with the matrix keys, then type each entry.'],
  [['-6, 15, 7, -22'], R(K22, { partial: true }), 2, 0, 'Not written as a matrix. Make one with the matrix keys, then type each entry.'],
  [[], R(K22, { partial: true }), 2, 0, 'Nothing was written.'],
  [['  ', ''], R(K22, { partial: true }), 2, 0, 'Nothing was written.'],
  // The last line is the answer.
  [['\\begin{bmatrix}-6&15\\\\7&-22\\end{bmatrix}', '\\begin{bmatrix}0&0\\\\0&0\\end{bmatrix}'], R(K22, { partial: true }), 2, 0, '0 of 4 entries right.'],
  [['\\begin{bmatrix}0&0\\\\0&0\\end{bmatrix}', '\\begin{bmatrix}-6&15\\\\7&-22\\end{bmatrix}', ''], R(K22, { partial: true }), 2, 2, 'Correct answer.'],
  // Values, however they are written.
  [['\\begin{bmatrix}2.5 & -1\\\\ 0 & 3.5\\end{bmatrix}'], R(KHALF, { partial: true }), 2, 2, 'Correct answer.'],
  [['\\begin{bmatrix}5/2 & -1\\\\ 0 & 7/2\\end{bmatrix}'], R(KHALF, { partial: true }), 2, 2, 'Correct answer.'],
  [['\\begin{bmatrix}\\frac{10}{4} & -\\frac{2}{2}\\\\ -0 & 3.50\\end{bmatrix}'], R(KHALF, { partial: true }), 2, 2, 'Correct answer.'],
  [['\\begin{bmatrix}2 & -1\\\\ 0 & 3\\end{bmatrix}'], R(KHALF, { partial: true }), 2, 1, '2 of 4 entries right.'],
  // A share of the item's points, rounded down to the half point — and
  // never all of them with an entry wrong.
  [['\\begin{bmatrix}-6 & 15\\\\ 7 & 0\\end{bmatrix}'], R(K22, { partial: true }), 4, 3, '3 of 4 entries right.'],
  [['\\begin{bmatrix}-6 & 15\\\\ 7 & 0\\end{bmatrix}'], R(K22, { partial: true }), 3, 2, '3 of 4 entries right.'],
  [['\\begin{bmatrix}-6 & 15\\\\ 7 & 0\\end{bmatrix}'], R(K22, { partial: true }), 1, 0.5, '3 of 4 entries right.'],
  [['\\begin{bmatrix}1&2&3\\\\4&5&6\\\\7&8&0\\end{bmatrix}'], R('\\begin{bmatrix}1&2&3\\\\4&5&6\\\\7&8&9\\end{bmatrix}', { partial: true }), 3, 2.5, '8 of 9 entries right.'],
  [['\\begin{bmatrix}1&0&0\\\\0&0&0\\\\0&0&0\\end{bmatrix}'], R('\\begin{bmatrix}1&2&3\\\\4&5&6\\\\7&8&9\\end{bmatrix}', { partial: true }), 3, 0, '1 of 9 entries right.'],
  // A second accepted matrix, and the better of the two.
  [['\\begin{bmatrix}1&2\\end{bmatrix}'], R('\\begin{bmatrix}1&3\\end{bmatrix}', { accept: ['\\begin{bmatrix}1&2\\end{bmatrix}'], partial: true }), 2, 2, 'Correct answer.'],
  [['\\begin{bmatrix}1&9\\\\0&0\\end{bmatrix}'], R('\\begin{bmatrix}1&3\\end{bmatrix}', { accept: ['\\begin{bmatrix}1&9\\\\0&1\\end{bmatrix}'], partial: true }), 2, 1.5, '3 of 4 entries right.'],
  // A key that is no matrix marks nothing, and says so.
  [['\\begin{bmatrix}1&2\\end{bmatrix}'], R('12'), 2, 0, 'This question has no matrix in its answer key.'],
  [['\\begin{bmatrix}1&2\\end{bmatrix}'], { mode: 'matrix' }, 2, 0, 'This question has no matrix in its answer key.'],
  // partial is true or nothing: the string "true" and 1 are not it.
  [['\\begin{bmatrix}-6 & 15\\\\ 7 & 0\\end{bmatrix}'], R(K22, { partial: 'true' }), 2, 0, '3 of 4 entries right.'],
  [['\\begin{bmatrix}-6 & 15\\\\ 7 & 0\\end{bmatrix}'], R(K22, { partial: 1 }), 2, 0, '3 of 4 entries right.'],
  // Symbols in a matrix compare as any typed answer does.
  [['\\begin{bmatrix}x+1 & 2y\\end{bmatrix}'], R('\\begin{bmatrix}(x+1)&2y\\end{bmatrix}', { partial: true }), 2, 2, 'Correct answer.'],
  [['\\begin{bmatrix}1+x & 2y\\end{bmatrix}'], R('\\begin{bmatrix}x+1&2y\\end{bmatrix}', { partial: true }), 2, 1, '1 of 2 entries right.'],
];
for (const [lines, rubric, marks, want, reason] of CASES) {
  const js = markMatrix(lines, rubric, marks);
  const [{ m: sq }] = await q(`SELECT public.mark_matrix($1::jsonb, $2::jsonb, $3) AS m`, [J(lines), J(rubric), marks]);
  const ok = js.marks === want && Number(sq.marks) === want && js.reason === reason && sq.reason === reason
    && Number(sq.of) === marks && js.of === marks
    && (js.entries === undefined ? sq.entries === undefined : js.entries === sq.entries && js.entriesRight === sq.entries_right);
  ck(`${J(lines).slice(0, 70)} → ${want} (${reason})`, ok, `js ${J(js)} sql ${J(sq)}`);
  // The dashboard's re-mark says what the database says.
  const d = markAnswer(lines, { ...rubric, marks });
  ck(`  …and markAnswer() agrees`, d.marks === Math.min(want, marks) && d.reason === reason && d.total === marks
    && d.correct === (want >= marks && marks > 0), J(d));
}
ck('isMatrix reads the mode', isMatrix({ mode: 'matrix' }) && !isMatrix({ mode: 'quantity' }) && !isMatrix(null));
ck('markMatrixAnswer takes the item from its steps without marks', markMatrixAnswer(['\\begin{bmatrix}1\\end{bmatrix}'],
  { mode: 'matrix', steps: [{ latex: '\\begin{bmatrix}1\\end{bmatrix}', marks: 3 }] }).total === 3);

console.log('\n=== a ∂ label is set aside, both sides alike ===');
for (const l of PARTIAL_LINES) {
  const [{ n, v }] = await q(`SELECT public.normalize_math($1) n, public.math_as_number($1) v`, [l]);
  const js = normalizeMath(l), jv = mathAsNumber(l);
  ck(`${J(l)} normalises alike: ${J(n)}`, js === n && (v === null ? jv === null : Number(v) === jv), `js ${J(js)} ${jv} sql ${J(n)} ${v}`);
}
ck('∂z/∂x = 2xy is 2xy', normalizeMath(PARTIAL_LINES[0]) === normalizeMath('2xy'));
ck('∂²f/∂y∂x = 6x² is 6x²', normalizeMath(PARTIAL_LINES[2]) === normalizeMath('6x^2'));
ck('(∂/∂x)f(x,y) = 3 and ∂z/∂x = 4 with a slash read as numbers', mathAsNumber(PARTIAL_LINES[3]) === 3 && mathAsNumber(PARTIAL_LINES[4]) === 4);
ck('a ∂ fraction with no = is not touched', normalizeMath(PARTIAL_LINES[5]) === before[PARTIAL_LINES[5]]);
ck('nothing without a ∂ label normalises differently from before 167',
  PARTIAL_LINES.filter(l => !/partial.*=/.test(l)).every(l => normalizeMath(l) === before[l]));
ck('a ∂ "label" that is an equation is left alone', normalizeMath('\\partial z=2') !== normalizeMath('2')
  && normalizeMath('\\frac{\\partial z}{\\partial x}+1=2') !== normalizeMath('2'));
// Marked: a bare key takes a ∂ label; a key with a d label (y') still judges it.
const V = [
  ['\\frac{\\partial z}{\\partial x}=2xy', ['2xy'], true],
  ['\\frac{\\partial z}{\\partial x}=2yx', ['2xy', '2yx'], true],
  ['\\frac{\\partial z}{\\partial x}=2x', ['2xy'], false],
  ['\\frac{\\partial f}{\\partial x}=4x^3', ['\\frac{\\partial f}{\\partial x}=4x^3', 'f_x=4x^3', '4x^3'], true],
  ['4x^3', ['\\frac{\\partial f}{\\partial x}=4x^3', 'f_x=4x^3', '4x^3'], true],
  ['\\frac{\\partial y}{\\partial x}=3x^2', ["y'=3x^2"], false],
  ["y'=3x^2", ["y'=3x^2"], true],
];
for (const [line, acc, want] of V) {
  const [{ r }] = await q(`SELECT public.working_verdict($1, $2::text[]) AS r`, [line, acc]);
  const js = answerVerdict(line, acc);
  ck(`${J(line)} against ${J(acc)}: ${want ? 'right' : 'wrong'} on both sides`, (r === null) === want && (js === null) === want, `sql ${J(r)} js ${J(js)}`);
}

console.log('\n=== a whole sitting ===');
const PAPER = '7a1c9e22-7a3b-4c4d-9e8f-1a2b3c4d5e67';
await x(`INSERT INTO public.assessments (id,kind,title,target_section,instructor_id,is_open,
    duration_minutes,allow_retakes,show_answers, uses_sets)
  VALUES ('${PAPER}','seatwork','Look-alike matrices','Math 101 -1A','${INS}',true,60,false,true,false);`);
const SUM = R(K22, { partial: true });
const PROD = { mode: 'matrix', steps: [{ latex: '\\begin{bmatrix}5&13\\\\4&11\\end{bmatrix}', marks: 4 }], partial: true };
await q(`INSERT INTO public.questions (exam_id, assessment_id, question_number, question_text,
    question_type, choices, correct_answer, marks, work_given, work_variable, work_rubric)
  VALUES ($1,$1,1,'Find A + B.','worked_solution','[]'::jsonb,NULL,2,'A+B',NULL,$2::jsonb),
         ($1,$1,2,'Find AB.','worked_solution','[]'::jsonb,NULL,4,'AB',NULL,$3::jsonb),
         ($1,$1,3,'Find the dot product.','worked_solution','[]'::jsonb,NULL,2,NULL,NULL,$4::jsonb),
         ($1,$1,4,'Pick one','multiple_choice','["a","b","c","d"]'::jsonb,2,1,NULL,NULL,NULL)`,
  [PAPER, J(SUM), J(PROD), J({ steps: [{ latex: '-3', marks: 2 }], accept: [] })]);
const ids = await q(`SELECT id, question_number FROM public.questions WHERE exam_id=$1 ORDER BY question_number`, [PAPER]);
const qid = n => ids.find(r => r.question_number === n).id;
const sit = async (work, picked) => {
  await x(`DELETE FROM public.results WHERE student_id='${STU}'; DELETE FROM public.live_sessions WHERE student_id='${STU}'`);
  await q(`INSERT INTO public.live_sessions (student_id, exam_id, assessment_id, student_name, status, work_answers_json)
           VALUES ($1,$2,$2,'One, Student','active',$3::jsonb)`, [STU, PAPER, J(work)]);
  return (await q(`SELECT public.submit_assessment($1,$2,$3::jsonb,60,0,'[]'::jsonb) AS r`, [STU, PAPER, J(picked)]))[0].r;
};
{
  const r = await sit({
    [qid(1)]: { lines: ['\\begin{bmatrix}-6 & 15\\\\ 7 & -22\\end{bmatrix}'] },
    [qid(2)]: { lines: ['AB=\\begin{bmatrix}5 & 13\\\\ 4 & 11\\end{bmatrix}'] },
    [qid(3)]: { lines: ['-3'] },
  }, { [qid(4)]: 2 });
  ck('every item right: 8 of 8 typed marks', Number(r.work_marks) === 8 && Number(r.work_total) === 8, J(r));
  const r2 = await sit({
    [qid(1)]: { lines: ['\\begin{bmatrix}-6 & 15\\\\ 7 & 22\\end{bmatrix}'] },
    [qid(2)]: { lines: ['\\begin{bmatrix}5 & 13\\\\ 4 & 10\\end{bmatrix}'] },
    [qid(3)]: { lines: ['3'] },
  }, {});
  ck('one slip in each matrix: 1.5 + 3 + 0 = 4.5', Number(r2.work_marks) === 4.5, J(r2));
  const [{ a }] = await q(`SELECT answers_json -> $2 AS a FROM public.results WHERE student_id=$1`, [STU, qid(2)]);
  ck('the answer is stored as written, with its marks and a reason that quotes no key',
    Number(a.marks) === 3 && Number(a.of) === 4 && a.correct === false && a.reason === '3 of 4 entries right.'
    && J(a.lines) === J(['\\begin{bmatrix}5 & 13\\\\ 4 & 10\\end{bmatrix}']), J(a));
}

console.log('\n=== the exam screen learns the mode, and nothing of the key ===');
{
  await x(`DELETE FROM public.results WHERE student_id='${STU}'; DELETE FROM public.live_sessions WHERE student_id='${STU}'`);
  const r = await asAnon(`SELECT question_number, work_mode, work_given FROM public.get_exam_questions($1,$2,$3) ORDER BY 1`, [PAPER, STU, TOK]);
  ck('get_exam_questions works for the student', r.ok, r.message);
  const rows = r.ok ? r.rows : [];
  ck('the matrix items arrive as matrix items', rows[0]?.work_mode === 'matrix' && rows[1]?.work_mode === 'matrix', J(rows));
  const raw = J(rows);
  ck('…and no key or rubric is sent', r.ok && !/-22|13\\\\|partial|"steps"/.test(raw), raw.slice(0, 300));
}

console.log('\n=== quick enough ===');
{
  const MANY = '8b1c9e22-7a3b-4c4d-9e8f-1a2b3c4d5e68';
  await x(`INSERT INTO public.assessments (id,kind,title,target_section,instructor_id,is_open,duration_minutes,allow_retakes,show_answers,uses_sets)
    VALUES ('${MANY}','seatwork','Many matrices','Math 101 -1A','${INS}',true,60,false,true,false);`);
  const K33 = '\\begin{bmatrix}1&-2&3\\\\4&\\frac{5}{2}&-6\\\\7&8&-9\\end{bmatrix}';
  const work = {};
  for (let n = 1; n <= 20; n++) {
    await q(`INSERT INTO public.questions (exam_id, assessment_id, question_number, question_text, question_type, choices, marks, work_rubric)
      VALUES ($1,$1,$2,'Find it.','worked_solution','[]'::jsonb,3,$3::jsonb)`,
      [MANY, n, J({ mode: 'matrix', steps: [{ latex: K33, marks: 3 }], accept: [K33.replace('\\frac{5}{2}', '2.5')], partial: true })]);
  }
  for (const { id } of await q(`SELECT id FROM public.questions WHERE exam_id = $1`, [MANY])) {
    work[id] = { lines: ['\\begin{bmatrix}1 & -2 & 3\\\\ 4 & 5/2 & -6\\\\ 7 & 8 & 9\\end{bmatrix}'] };
  }
  await x(`DELETE FROM public.results WHERE student_id='${STU}'; DELETE FROM public.live_sessions WHERE student_id='${STU}'`);
  await q(`INSERT INTO public.live_sessions (student_id, exam_id, assessment_id, student_name, status, work_answers_json)
           VALUES ($1,$2,$2,'One, Student','active',$3::jsonb)`, [STU, MANY, J(work)]);
  const t0 = Date.now();
  const [{ r }] = await q(`SELECT public.submit_assessment($1,$2,'{}'::jsonb,60,0,'[]'::jsonb) AS r`, [STU, MANY]);
  const ms = Date.now() - t0;
  ck(`20 three-by-three matrices, 8 of 9 entries right in each, marked 20 × 2.5 in ${ms} ms`,
    Number(r.work_marks) === 50 && Number(r.work_total) === 60 && ms < 5000, `${ms} ms ${J(r)}`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
