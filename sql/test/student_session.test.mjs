// sql/178: a student is known by their own session. Runs the migrations as
// live, then 178, against real PostgreSQL (PGlite), as the roles a browser
// has — with the x-patts-session header the frontend now sends, without it,
// and with a classmate's:
//
//   * nobody reads another student's login, and nobody writes a token;
//   * student_login() logs in, starts a new session, and waits after ten
//     wrong tries for one email;
//   * a sitting is added and changed only by its own student, its answers
//     are not readable, and my_sitting() hands the whole row back to them;
//   * results, attempts and lesson progress are each student's own;
//   * a paper is filed only for the student whose session it is, or by the
//     paper's instructor (Force Submit);
//   * a paper's password waits after twenty wrong tries;
//   * the dashboard still reads everything;
//   * 178 runs twice, and its VERIFY row is all true.
//
//   npm run test:student-session
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const P = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const db = new PGlite();
process.on('uncaughtException', e => { console.error('\nUNCAUGHT:', e.message); process.exit(1); });
process.on('unhandledRejection', e => { console.error('\nREJECTED:', e?.message || e); process.exit(1); });
const x = s => db.exec(s);
const q = async (s, p) => (await db.query(s, p)).rows;
let pass = 0, fail = 0;
const ck = (n, ok, d = '') => { ok ? (pass++, console.log(`  PASS  ${n}`)) : (fail++, console.log(`  FAIL  ${n}${d ? ' — ' + d : ''}`)); };

// A request as a browser makes it: the role, the signed-in instructor (if
// any), and the headers PostgREST would hand over.
const as = role => async (sql, params, { uid = '', token = null } = {}) => {
  const headers = token === null ? '' : JSON.stringify({ 'x-patts-session': token });
  try {
    await q(`SELECT set_config('test.uid', $1, false), set_config('request.headers', $2, false)`, [uid, headers]);
    await x(`SET ROLE ${role}`);
    return { ok: true, rows: await q(sql, params) };
  } catch (e) {
    return { ok: false, message: e.message || String(e), code: e.code, hint: e.hint };
  } finally {
    await x(`RESET ROLE`);
    await q(`SELECT set_config('test.uid', '', false), set_config('request.headers', '', false)`);
  }
};
const asAnon = as('anon'), asInstructor = as('authenticated');

await x(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
  GRANT USAGE ON SCHEMA public TO anon, authenticated;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated;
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

const MIG = ['001_assessments_and_lessons', '002_review_mode_and_server_scoring', '003_lock_answer_key',
  '012_five_option_items', '002b_grant_new_columns', '015_archive_assessments', '016_unlimited_choices',
  '017_shuffle_questions_switch', '018_multi_select_items', '019_exam_password_on_assessments',
  '020_exam_content_behind_the_gate', '021_revoke_direct_question_reads', '022_answer_review_needs_identity',
  '023_drop_unidentified_answer_review', '024_worked_solution_items', '025_points_per_item',
  '026_worked_answers_are_saved_and_scored', '027_score_worked_in_the_database',
  '028_worked_items_in_answer_review', '029_guarded_review_shows_worked_items',
  '030_primes_as_the_editor_writes_them', '031_any_function_name_is_a_subject',
  '032_a_label_is_part_of_the_answer', '033_a_minus_may_sit_on_the_numerator',
  '034_session_is_current', '035_session_tokens_are_not_readable', '036_four_primes_and_brackets', '037_keyboard_leftovers', '038_any_arrow_is_to',
  '039_submit_files_the_working', '042_working_marked_line_by_line', '043_partial_working_earns_more',
  '045_brackets_that_change_nothing', '046_answers_typed_as_words',
  '050_answers_as_the_keyboard_spells_them', '053_marking_fast_again', '054_time_to_submit',
  '058_keyboard_spellings_fast', '061_minus_out_of_a_bracket', '066_times_between_numbers_and_zero_terms',
  '071_the_keyboards_e_is_e', '073_logic_proofs_line_by_line', '076_two_law_steps_and_equations',
  '081_hyperbolic_functions_as_typed', '083_file_before_marking',
  '094_removing_a_student_keeps_other_instructors_students', '095_writes_belong_to_the_papers_instructors',
  '097_plain_text_answers_and_regrouped_brackets', '101_a_factor_of_one_is_nothing',
  '103_answers_are_private_and_locks_hold', '104_deletes_wait_thirty_days_in_trash',
  '105_answers_with_units', '107_papers_without_sets', '110_duplicate_any_paper',
  '115_admit_students_from_the_live_monitor', '118_practice_papers_file_again',
  '116_papers_with_sets', '119_display_style_is_not_part_of_an_answer', '120_force_submit_in_one_step',
  '123_quantity_answers_within_a_tolerance', '130_either_answer_counts', '138_grade_base_on_a_paper',
  '143_students_have_a_course', '145_two_grade_bases_on_a_paper', '173_violations_before_a_paper_locks'];
for (const f of MIG) {
  try { await x(fs.readFileSync(`${P}/sql/${f}.sql`, 'utf8')); }
  catch (e) { console.error(`could not apply ${f}: ${e.message}`); process.exit(1); }
}
// Supabase grants every API role the whole table by default, which is how
// lesson_progress stands live (DELETE included).
await x(`GRANT ALL ON public.lesson_progress TO anon`);

// Look-alike people and papers, not the real ones.
const INS = 'd24df77e-309a-4ed8-988f-da3ee1c76408';   // the papers' instructor
const OTH = 'c0ffee00-0000-4000-8000-000000000178';   // another instructor
const ANA = '11111111-1111-4111-8111-111111111111', TANA = 'a1a1a1a1-0000-4000-8000-000000000001';
const BEN = '22222222-2222-4222-8222-222222222222', TBEN = 'b2b2b2b2-0000-4000-8000-000000000002';
const GRADED = '9b4f3a10-2c1d-4b8e-9f77-5a6d0e2c1781', PRACTICE = '9b4f3a10-2c1d-4b8e-9f77-5a6d0e2c1782';
const LOCKED = '9b4f3a10-2c1d-4b8e-9f77-5a6d0e2c1783';
const G1 = 'aaaaaaaa-0000-4000-8000-000000001781', P1 = 'aaaaaaaa-0000-4000-8000-000000001782';
const L1 = 'aaaaaaaa-0000-4000-8000-000000001783', LESSON = 'cccccccc-0000-4000-8000-000000001781';
await x(`INSERT INTO auth.users VALUES ('${INS}','i@p.ph'), ('${OTH}','o@p.ph');
  INSERT INTO public.instructors (id, email, full_name) VALUES ('${INS}','i@p.ph','Ines'), ('${OTH}','o@p.ph','Otto');
  INSERT INTO public.users (id, full_name, section, student_email, student_code, session_token, course) VALUES
    ('${ANA}','Alpha, Ana','AERO 101','ana.alpha@p.ph','2099-1-0001','${TANA}','BSAE'),
    ('${BEN}','Bravo, Ben','AERO 101','ben.bravo@p.ph','2099-1-0002','${TBEN}','BSAE');
  INSERT INTO public.assessments (id, kind, title, target_section, instructor_id, is_open, duration_minutes, allow_retakes, has_password, exam_password)
  VALUES ('${GRADED}','exam','Look-alike Quiz','AERO 101','${INS}',true,60,false,false,NULL),
         ('${PRACTICE}','exam','Look-alike Practice','AERO 101','${INS}',true,60,true,false,NULL),
         ('${LOCKED}','exam','Look-alike Make-up','AERO 101','${INS}',true,60,false,true,'kite');
  INSERT INTO public.questions (id, exam_id, assessment_id, question_number, question_text, question_type, choices, correct_answer, marks) VALUES
    ('${G1}','${GRADED}','${GRADED}',1,'Which is a look-alike?','multiple_choice','["a","b","c","d"]'::jsonb,2,1),
    ('${P1}','${PRACTICE}','${PRACTICE}',1,'Which is a look-alike?','multiple_choice','["a","b","c","d"]'::jsonb,1,1),
    ('${L1}','${LOCKED}','${LOCKED}',1,'Which is a look-alike?','multiple_choice','["a","b","c","d"]'::jsonb,0,1);
  INSERT INTO public.lessons (id, title, target_section, is_published) VALUES ('${LESSON}','Look-alike lesson','AERO 101',true);`);

console.log('\n=== before 178 ===');
{
  const r = await asAnon(`SELECT student_code FROM public.users`);
  ck('before: the public key reads every Student ID (what 178 closes)', r.ok && r.rows.length === 2, r.message);
}

console.log('\n=== 178 applies twice ===');
const SQL178 = fs.readFileSync(`${P}/sql/178_students_are_known_by_their_own_session.sql`, 'utf8');
{
  let m = '';
  try { await x(SQL178); await x(SQL178); } catch (e) { await x('ROLLBACK').catch(() => {}); m = e.message; }
  ck('178 applies twice', m === '', m);
  const verify = SQL178.slice(SQL178.indexOf('-- VERIFY')).replace(/^--.*$/gm, '').trim();
  const [r] = await q(verify);
  ck('178: VERIFY row all true', Object.values(r).every(v => v === true), JSON.stringify(r));
}

console.log('\n=== who is asking ===');
{
  const me = async token => (await asAnon(`SELECT public.student_from_request() id`, [], { token })).rows?.[0]?.id ?? null;
  ck('a current token names its student', await me(TANA) === ANA);
  ck('surrounding spaces are not part of it', await me(`  ${TANA} `) === ANA);
  ck('no header: nobody', await me(null) === null);
  ck('an empty header: nobody', await me('') === null);
  ck('a made-up token: nobody', await me('00000000-0000-4000-8000-000000000000') === null);
}

console.log('\n=== users ===');
{
  let r = await asAnon(`SELECT student_email FROM public.users`, [], { token: TANA });
  ck('emails are not readable, even signed in', !r.ok && /permission denied/i.test(r.message), r.message);
  r = await asAnon(`SELECT student_code FROM public.users`, [], { token: TANA });
  ck('Student IDs are not readable, even signed in', !r.ok && /permission denied/i.test(r.message), r.message);
  r = await asAnon(`SELECT id, full_name, section, course FROM public.users`, [], { token: TANA });
  ck('signed in: their own row and nobody else\'s', r.ok && r.rows.length === 1 && r.rows[0].id === ANA && r.rows[0].course === 'BSAE', JSON.stringify(r));
  r = await asAnon(`SELECT id FROM public.users`);
  ck('no session: no rows', r.ok && r.rows.length === 0, JSON.stringify(r));
  r = await asAnon(`UPDATE public.users SET session_token = 'mine' WHERE id = $1`, [BEN], { token: TANA });
  ck('nobody writes a session token with the public key', !r.ok && /permission denied/i.test(r.message), r.message);
  r = await asInstructor(`SELECT count(*)::int n FROM public.users WHERE student_code IS NOT NULL`, [], { uid: INS });
  ck('the dashboard still reads the roster', r.ok && r.rows[0].n === 2, JSON.stringify(r));
}

console.log('\n=== logging in ===');
{
  const login = (email, code) => asAnon(`SELECT public.student_login($1, $2) j`, [email, code]);
  let r = await login('ana.alpha@p.ph', '2099-1-9999');
  ck('a wrong Student ID: nothing back', r.ok && r.rows[0].j === null, JSON.stringify(r));
  r = await login('  Ana.Alpha@P.PH ', ' 2099-1-0001 ');
  const j = r.rows?.[0]?.j;
  ck('the right pair, typed loosely: the student comes back', r.ok && j?.id === ANA && j?.full_name === 'Alpha, Ana'
    && j?.section === 'AERO 101' && j?.course === 'BSAE' && j?.student_email === 'ana.alpha@p.ph', JSON.stringify(r));
  ck('their Student ID is not sent back', j && !('student_code' in j));
  const [{ session_token: onFile }] = await q(`SELECT session_token FROM public.users WHERE id = $1`, [ANA]);
  ck('a new session is on file, and it is the one handed back', j?.session_token && onFile === j.session_token && onFile !== TANA);
  const fresh = j.session_token;
  r = await asAnon(`SELECT public.student_from_request() id`, [], { token: TANA });
  ck('the old device\'s token no longer counts', r.rows[0].id === null);
  r = await asAnon(`SELECT public.session_is_current($1, $2) ok`, [ANA, fresh]);
  ck('session_is_current() agrees', r.ok && r.rows[0].ok === true, JSON.stringify(r));

  for (let i = 0; i < 10; i++) await login('ben.bravo@p.ph', `wrong-${i}`);
  r = await login('ben.bravo@p.ph', '2099-1-0002');
  ck('ten wrong tries: the eleventh waits, right or not', !r.ok && r.hint === 'too_many_attempts' && /too many attempts/i.test(r.message), JSON.stringify(r));
  r = await login('ana.alpha@p.ph', '2099-1-0001');
  ck('…for that email only', r.ok && r.rows[0].j?.id === ANA, JSON.stringify(r));
  await q(`UPDATE public.failed_attempts SET failed_at = now() - interval '11 minutes' WHERE attempt_key = 'ben.bravo@p.ph'`);
  r = await login('ben.bravo@p.ph', '2099-1-0002');
  ck('ten minutes on, they can log in', r.ok && r.rows[0].j?.id === BEN, JSON.stringify(r));
  const [{ n }] = await q(`SELECT count(*)::int n FROM public.failed_attempts WHERE attempt_key = 'ben.bravo@p.ph'`);
  ck('a good login clears their count', n === 0, String(n));
  r = await asAnon(`SELECT * FROM public.failed_attempts`);
  ck('the count is not readable with the public key', !r.ok && /permission denied/i.test(r.message), r.message);
  r = await login('', '');
  ck('blank: nothing back, nothing counted', r.ok && r.rows[0].j === null);
  // Put the fixture tokens back for what follows.
  await x(`UPDATE public.users SET session_token = '${TANA}' WHERE id = '${ANA}';
           UPDATE public.users SET session_token = '${TBEN}' WHERE id = '${BEN}';`);
}

console.log('\n=== sittings ===');
let anaSit, benSit;
{
  let r = await asAnon(`INSERT INTO public.live_sessions (student_id, exam_id, student_name, status, violation_count, answers_count)
    VALUES ($1, $2, 'Alpha, Ana', 'active', 0, 0) RETURNING id`, [ANA, GRADED], { token: TANA });
  ck('a student starts their own sitting (and gets its id back)', r.ok && r.rows.length === 1, r.message);
  anaSit = r.rows?.[0]?.id;
  r = await asAnon(`INSERT INTO public.live_sessions (student_id, exam_id, student_name, status, violation_count, answers_count)
    VALUES ($1, $2, 'Bravo, Ben', 'active', 0, 0) RETURNING id`, [BEN, GRADED], { token: TANA });
  ck('…but not one for a classmate', !r.ok && /row-level security/i.test(r.message), r.message);
  r = await asAnon(`INSERT INTO public.live_sessions (student_id, exam_id, student_name, status, violation_count, answers_count)
    VALUES ($1, $2, 'Alpha, Ana', 'active', 0, 0)`, [ANA, PRACTICE]);
  ck('…and not without a session', !r.ok && /row-level security/i.test(r.message), r.message);
  r = await asAnon(`INSERT INTO public.live_sessions (student_id, exam_id, student_name, status, violation_count, answers_count)
    VALUES ($1, $2, 'Bravo, Ben', 'active', 0, 0) RETURNING id`, [BEN, GRADED], { token: TBEN });
  benSit = r.rows?.[0]?.id;

  r = await asAnon(`UPDATE public.live_sessions SET answers_json = '{"${G1}":2}', answers_count = 1,
    essay_answers_json = '{}', work_answers_json = '{}', exam_set = NULL, updated_at = now()
    WHERE id = $1 RETURNING id`, [anaSit], { token: TANA });
  ck('the progress push lands on their own sitting', r.ok && r.rows.length === 1, r.message || JSON.stringify(r.rows));
  r = await asAnon(`UPDATE public.live_sessions SET answers_json = '{}' WHERE id = $1 RETURNING id`, [benSit], { token: TANA });
  ck('a classmate\'s sitting is not theirs to change', r.ok && r.rows.length === 0, r.message || JSON.stringify(r.rows));
  r = await asAnon(`UPDATE public.live_sessions SET status = 'finished' WHERE id = $1 RETURNING id`, [anaSit]);
  ck('nor is anyone\'s without a session', r.ok && r.rows.length === 0, r.message || JSON.stringify(r.rows));
  r = await asAnon(`UPDATE public.live_sessions SET student_id = $2 WHERE id = $1`, [anaSit, BEN], { token: TANA });
  ck('a sitting cannot be handed to someone else', !r.ok && /permission denied/i.test(r.message), r.message);
  r = await asAnon(`DELETE FROM public.live_sessions WHERE id = $1`, [anaSit], { token: TANA });
  ck('nor deleted with the public key', !r.ok && /permission denied/i.test(r.message), r.message);

  r = await asAnon(`SELECT answers_json FROM public.live_sessions`, [], { token: TANA });
  ck('answers are not readable from the table, even one\'s own', !r.ok && /permission denied/i.test(r.message), r.message);
  r = await asAnon(`SELECT * FROM public.live_sessions`, [], { token: TANA });
  ck('so select=* is refused (the exam screen asks my_sitting())', !r.ok && /permission denied/i.test(r.message), r.message);
  r = await asAnon(`SELECT id, student_id, exam_id, exam_set, status, answers_count, violation_count, created_at, updated_at
    FROM public.live_sessions WHERE id = $1`, [anaSit]);
  ck('status, counts and times stay readable (Realtime, the home tabs)', r.ok && r.rows.length === 1 && r.rows[0].answers_count === 1, r.message);
  for (const col of ['answers_json', 'essay_answers_json', 'work_answers_json', 'violation_log', 'student_name']) {
    const [{ ok }] = await q(`SELECT has_column_privilege('anon', 'public.live_sessions', $1, 'SELECT') ok`, [col]);
    ck(`  ${col} withheld from Realtime's payload too`, ok === false);
  }

  r = await asAnon(`SELECT public.my_sitting($1, $2, $3) s`, [GRADED, ANA, TANA]);
  const s = r.rows?.[0]?.s;
  ck('my_sitting(): their whole sitting, answers included', r.ok && s?.id === anaSit && s?.answers_json?.[G1] === 2
    && 'violation_log' in s && 'work_answers_json' in s, JSON.stringify(r));
  r = await asAnon(`SELECT public.my_sitting($1, $2, $3) s`, [GRADED, BEN, TANA]);
  ck('…not a classmate\'s, with their own token', !r.ok && r.code === '28000', JSON.stringify(r));
  r = await asAnon(`SELECT public.my_sitting($1, $2, $3) s`, [PRACTICE, ANA, TANA]);
  ck('…nothing on a paper they have not started', r.ok && r.rows[0].s === null, JSON.stringify(r));

  // 103's guard still holds, and still sees what is on file through the new
  // policy on results.
  await q(`UPDATE public.live_sessions SET status = 'locked' WHERE id = $1`, [anaSit]);
  r = await asAnon(`UPDATE public.live_sessions SET status = 'active' WHERE id = $1 RETURNING status`, [anaSit], { token: TANA });
  ck('a locked sitting stays locked (103)', r.ok && r.rows[0]?.status === 'locked', JSON.stringify(r));
  await q(`UPDATE public.live_sessions SET status = 'active' WHERE id = $1`, [anaSit]);

  r = await asInstructor(`SELECT student_name, answers_json, violation_log FROM public.live_sessions`, [], { uid: INS });
  ck('the live monitor still reads every sitting, answers included', r.ok && r.rows.length === 2
    && r.rows.some(row => row.answers_json?.[G1] === 2), JSON.stringify(r));
}

console.log('\n=== filing a paper ===');
{
  const submit = (stu, paper, opts) => asAnon(`SELECT public.submit_assessment($1, $2, $3::jsonb, 60, 0, '[]'::jsonb) o`,
    [stu, paper, JSON.stringify({ [paper === GRADED ? G1 : P1]: 2 })], opts);
  let r = await submit(BEN, GRADED, { token: TANA });
  ck('a classmate\'s paper cannot be handed in', !r.ok && r.code === '28000', JSON.stringify(r));
  r = await submit(BEN, GRADED);
  ck('…nor anyone\'s without a session', !r.ok && r.code === '28000', JSON.stringify(r));
  const [{ n: none }] = await q(`SELECT count(*)::int n FROM public.results WHERE student_id = $1`, [BEN]);
  ck('…and nothing was filed for them', none === 0, String(none));
  r = await submit(ANA, GRADED, { token: TANA });
  ck('a student hands in their own paper', r.ok && r.rows[0].o?.score === 1, JSON.stringify(r));
  r = await submit(ANA, PRACTICE, { token: TANA });
  ck('…and a practice attempt', r.ok && r.rows[0].o?.attempt_no === 1, JSON.stringify(r));
  r = await submit(BEN, PRACTICE, { token: TANA });
  ck('…but not a classmate\'s practice attempt', !r.ok && r.code === '28000', JSON.stringify(r));

  r = await asInstructor(`SELECT public.force_submit_sitting($1) o`, [benSit], { uid: OTH });
  ck('another instructor cannot Force Submit it', !r.ok, JSON.stringify(r));
  r = await asInstructor(`SELECT public.force_submit_sitting($1) o`, [benSit], { uid: INS });
  ck('the paper\'s instructor can (Force Submit)', r.ok && r.rows[0].o?.outcome === 'filed', JSON.stringify(r));

  let m = '';
  try { await x(`INSERT INTO public.results (student_id, exam_id, assessment_id, score, total_items)
                 VALUES ('${BEN}','${PRACTICE}','${PRACTICE}',1,1)`); } catch (e) { m = e.message; }
  ck('the SQL editor still files directly (content loaders, re-marks)', m === '', m);

  r = await asAnon(`SELECT student_id FROM public.results`, [], { token: TANA });
  ck('a student reads their own results only', r.ok && r.rows.length === 1 && r.rows[0].student_id === ANA, JSON.stringify(r));
  r = await asAnon(`SELECT student_id FROM public.review_attempts`, [], { token: TANA });
  ck('…and their own practice attempts only', r.ok && r.rows.length === 1 && r.rows[0].student_id === ANA, JSON.stringify(r));
  r = await asAnon(`SELECT id FROM public.results`);
  ck('no session: no results', r.ok && r.rows.length === 0, JSON.stringify(r));
  r = await asInstructor(`SELECT count(*)::int n FROM public.results`, [], { uid: INS });
  ck('the dashboard still reads every result', r.ok && r.rows[0].n === 3, JSON.stringify(r));

  // 103's guard: a graded paper on file is not reopened — it reads results
  // as the student, through the new policy.
  await q(`UPDATE public.live_sessions SET status = 'finished' WHERE id = $1`, [anaSit]);
  r = await asAnon(`UPDATE public.live_sessions SET status = 'active' WHERE id = $1 RETURNING status`, [anaSit], { token: TANA });
  ck('a paper on file is not reopened (103 sees their result)', r.ok && r.rows[0]?.status === 'finished', JSON.stringify(r));
}

console.log('\n=== lesson progress ===');
{
  let r = await asAnon(`INSERT INTO public.lesson_progress (student_id, lesson_id, viewed_at) VALUES ($1, $2, now())
    ON CONFLICT (student_id, lesson_id) DO UPDATE SET viewed_at = excluded.viewed_at`, [ANA, LESSON], { token: TANA });
  ck('a student records their own progress (upsert)', r.ok, r.message);
  r = await asAnon(`INSERT INTO public.lesson_progress (student_id, lesson_id, viewed_at) VALUES ($1, $2, now())`, [BEN, LESSON], { token: TANA });
  ck('…not a classmate\'s', !r.ok && /row-level security/i.test(r.message), r.message);
  await q(`INSERT INTO public.lesson_progress (student_id, lesson_id, completed_at) VALUES ($1, $2, now())`, [BEN, LESSON]);
  r = await asAnon(`UPDATE public.lesson_progress SET completed_at = NULL WHERE student_id = $1 RETURNING id`, [BEN], { token: TANA });
  ck('…nor change one', r.ok && r.rows.length === 0, JSON.stringify(r));
  r = await asAnon(`SELECT student_id FROM public.lesson_progress`, [], { token: TANA });
  ck('…and reads their own only', r.ok && r.rows.length === 1 && r.rows[0].student_id === ANA, JSON.stringify(r));
}

console.log('\n=== a paper\'s password ===');
{
  const unlock = (pw, stu = ANA, tok = TANA) => asAnon(`SELECT public.unlock_assessment($1, $2, $3, $4) ok`, [LOCKED, pw, stu, tok]);
  let r = await unlock('kite');
  ck('the right password opens it', r.ok && r.rows[0].ok === true, JSON.stringify(r));
  for (let i = 0; i < 20; i++) await unlock(`guess-${i}`, BEN, TBEN);
  r = await unlock('kite', BEN, TBEN);
  ck('twenty wrong tries: the next waits, right or not', !r.ok && r.hint === 'too_many_attempts', JSON.stringify(r));
  r = await unlock('wrong');
  ck('…for that student only (a wrong one is just wrong)', r.ok && r.rows[0].ok === false, JSON.stringify(r));
  r = await unlock('kite');
  ck('…and a right one still opens it for them', r.ok && r.rows[0].ok === true, JSON.stringify(r));
  const [{ n }] = await q(`SELECT count(*)::int n FROM public.failed_attempts WHERE kind = 'password' AND attempt_key LIKE '%${ANA}'`);
  ck('a right password clears their count', n === 0, String(n));
  r = await asAnon(`SELECT public.verify_exam_password($1, 'kite') ok`, [LOCKED]);
  ck('verify_exam_password() is not callable from the API', !r.ok && /permission denied/i.test(r.message), r.message);
  r = await asAnon(`SELECT public.unlock_assessment($1, 'kite', $2, 'not-their-token') ok`, [LOCKED, ANA]);
  ck('unlocking still needs their session', !r.ok && r.code === '28000', JSON.stringify(r));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
