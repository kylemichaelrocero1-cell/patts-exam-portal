// The student side of sql/178: the session header on every REST request,
// logging in through student_login(), and reading one's own sitting through
// my_sitting() — each with the fallback for before 178 has run, and never
// for a refusal.
//
//   npm run test:student-session-js

import { makeSessionFetch, SESSION_HEADER } from '../sessionFetch.js';
import { loginStudent } from '../studentLogin.js';
import { readMySitting } from '../mySitting.js';
import { isTooManyAttemptsError, gateErrorMessage, isWorthRetrying } from '../sessionErrors.js';

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
};

const BASE = 'https://example.supabase.co';
const MISSING = { code: 'PGRST202', message: 'Could not find the function public.student_login(p_code, p_email) in the schema cache' };

console.log('=== the session header ===');
{
  const sent = [];
  const fetchImpl = async (input, init) => { sent.push({ input, init }); return { ok: true }; };
  const f = makeSessionFetch({ fetchImpl, readToken: () => 'tok-1' });
  const headerOf = i => new Headers(sent[i].init?.headers).get(SESSION_HEADER);

  await f(`${BASE}/rest/v1/results?select=score`, { headers: { apikey: 'k', Authorization: 'Bearer k' } });
  check('a table read carries the token', headerOf(0) === 'tok-1');
  check('…and keeps the headers it already had', new Headers(sent[0].init.headers).get('apikey') === 'k'
    && new Headers(sent[0].init.headers).get('authorization') === 'Bearer k');

  await f(`${BASE}/rest/v1/rpc/submit_assessment`, { method: 'POST', headers: new Headers({ 'Content-Type': 'application/json' }) });
  check('a function call carries it too (a Headers object kept)', headerOf(1) === 'tok-1'
    && new Headers(sent[1].init.headers).get('content-type') === 'application/json');
  check('the method and body are passed through', sent[1].init.method === 'POST');

  await f(`${BASE}/auth/v1/token?grant_type=password`, { headers: { apikey: 'k' } });
  check('never to Auth', headerOf(2) === null);
  await f(`${BASE}/storage/v1/object/public/question-images/a.png`, {});
  check('never to Storage', headerOf(3) === null);
  await f('https://elsewhere.example/rest/v1x', {});
  check('never anywhere else', headerOf(4) === null);

  await f(new URL(`${BASE}/rest/v1/users?select=course`), {});
  check('a URL object is recognised', headerOf(5) === 'tok-1');

  const none = []; const g = makeSessionFetch({ fetchImpl: async (i, init) => { none.push(init); return {}; }, readToken: () => null });
  await g(`${BASE}/rest/v1/exams`, { headers: { apikey: 'k' } });
  check('no token (an instructor, or signed out): nothing added', new Headers(none[0].headers).get(SESSION_HEADER) === null);

  const safe = makeSessionFetch({ fetchImpl: async () => ({ ok: 1 }) });
  check('the default token read survives a browser with no localStorage', (await safe(`${BASE}/rest/v1/exams`, {})).ok === 1);
}

// A fake client: rpc() answers per function name, from() records reads and
// writes of users.
function fake({ rpc = {}, rows = [], readError = null, writeError = null, rpcThrows = false } = {}) {
  const calls = [];
  return {
    calls,
    rpc: async (name, args) => {
      calls.push(`rpc:${name}:${JSON.stringify(args)}`);
      if (rpcThrows) throw new TypeError('Failed to fetch');
      return rpc[name] ?? { data: null, error: null };
    },
    from: table => {
      const b = {
        _filters: [],
        select: cols => { calls.push(`select:${table}:${cols}`); return b; },
        eq: (c, v) => { b._filters.push(`${c}=${v}`); return b; },
        limit: async () => ({ data: rows, error: readError }),
        update: patch => { calls.push(`update:${table}:${Object.keys(patch).join(',')}`); return { eq: async () => ({ error: writeError }) }; },
        then: (res, rej) => Promise.resolve({ data: rows, error: readError }).then(res, rej),
      };
      return b;
    },
  };
}

console.log('\n=== logging in ===');
{
  const row = { id: 's1', full_name: 'Alpha, Ana', section: 'AERO 101', student_email: 'ana@p.ph', course: 'BSAE', session_token: 'new-tok' };
  let c = fake({ rpc: { student_login: { data: row, error: null } } });
  let r = await loginStudent(c, '  Ana@P.PH ', ' 2099-1-0001 ');
  check('the database checks the pair, trimmed and lower-cased',
    c.calls[0] === 'rpc:student_login:{"p_email":"ana@p.ph","p_code":"2099-1-0001"}', c.calls[0]);
  check('the student and the token come back, apart', r.ok && r.token === 'new-tok' && r.student.id === 's1'
    && !('session_token' in r.student) && r.student.course === 'BSAE', JSON.stringify(r));
  check('the roster is never read, and no token is written from here', c.calls.length === 1, c.calls.join(' | '));

  c = fake({ rpc: { student_login: { data: null, error: null } } });
  r = await loginStudent(c, 'ana@p.ph', 'wrong');
  check('a wrong pair: invalid', !r.ok && r.reason === 'invalid' && c.calls.length === 1);

  c = fake({ rpc: { student_login: { data: null, error: { code: 'P0001', hint: 'too_many_attempts', message: 'Too many attempts. Wait ten minutes and try again.' } } } });
  r = await loginStudent(c, 'ana@p.ph', 'x');
  check('too many wrong tries: says so, and falls back to nothing', !r.ok && r.reason === 'too_many' && c.calls.length === 1);

  c = fake({ rpc: { student_login: { data: null, error: { code: '42501', message: 'permission denied for function student_login' } } } });
  r = await loginStudent(c, 'ana@p.ph', 'x');
  check('a refusal is an error, never the old lookup', !r.ok && r.reason === 'server' && c.calls.length === 1, c.calls.join(' | '));

  c = fake({ rpcThrows: true });
  r = await loginStudent(c, 'ana@p.ph', 'x');
  check('offline: network', !r.ok && r.reason === 'network');
  c = fake({ rpc: { student_login: { data: null, error: { message: 'TypeError: Failed to fetch' } } } });
  r = await loginStudent(c, 'ana@p.ph', 'x');
  check('a fetch failure reported as an error: network, not the old lookup', !r.ok && r.reason === 'network' && c.calls.length === 1);

  console.log('  — before sql/178 has run —');
  const old = { id: 's1', full_name: 'Alpha, Ana', section: 'AERO 101', student_email: 'ana@p.ph', course: 'BSAE' };
  c = fake({ rpc: { student_login: { data: null, error: MISSING } }, rows: [old] });
  r = await loginStudent(c, 'ana@p.ph', '2099-1-0001', { newToken: () => 'minted' });
  check('function not there: the old lookup, then the token written', r.ok && r.token === 'minted' && r.student.id === 's1'
    && c.calls.includes('update:users:session_token'), c.calls.join(' | '));
  check('…which no longer asks for the Student ID back', c.calls.some(x => x === 'select:users:id, full_name, section, student_email, course'), c.calls.join(' | '));
  c = fake({ rpc: { student_login: { data: null, error: MISSING } }, rows: [] });
  r = await loginStudent(c, 'ana@p.ph', 'wrong');
  check('…a wrong pair there: invalid, and nothing written', !r.ok && r.reason === 'invalid' && !c.calls.some(x => x.startsWith('update')));
  c = fake({ rpc: { student_login: { data: null, error: MISSING } }, rows: [old], writeError: { message: 'denied' } });
  r = await loginStudent(c, 'ana@p.ph', '2099-1-0001');
  check('…a token that could not be written stops the login', !r.ok && r.reason === 'no_session');
}

console.log('\n=== one\'s own sitting ===');
{
  const sitting = { id: 'ls1', status: 'active', answers_json: { q1: 2 } };
  let c = fake({ rpc: { my_sitting: { data: sitting, error: null } } });
  let r = await readMySitting(c, { studentId: 's1', paperId: 'p1', token: 'tok' });
  check('the whole sitting, from my_sitting()', r.error === null && r.rows.length === 1 && r.rows[0].answers_json.q1 === 2);
  check('…asked with the student, the paper and the token',
    c.calls[0] === 'rpc:my_sitting:{"p_paper_id":"p1","p_student_id":"s1","p_session_token":"tok"}' && c.calls.length === 1, c.calls.join(' | '));

  c = fake({ rpc: { my_sitting: { data: null, error: null } } });
  r = await readMySitting(c, { studentId: 's1', paperId: 'p1', token: 'tok' });
  check('no sitting yet: an empty list', Array.isArray(r.rows) && r.rows.length === 0 && r.error === null);

  c = fake({ rpc: { my_sitting: { data: null, error: { code: '28000', message: 'Your session has expired. Please log in again.' } } } });
  r = await readMySitting(c, { studentId: 's1', paperId: 'p1', token: 'old' });
  check('a stale session: could not read (null), never the table', r.rows === null && r.error?.code === '28000' && c.calls.length === 1);

  c = fake({ rpc: { my_sitting: { data: null, error: MISSING } }, rows: [sitting] });
  r = await readMySitting(c, { studentId: 's1', paperId: 'p1', token: 'tok' });
  check('before sql/178: the old read of the table', r.rows?.[0]?.id === 'ls1' && c.calls.includes('select:live_sessions:*'), c.calls.join(' | '));

  c = fake({ rpcThrows: true });
  r = await readMySitting(c, { studentId: 's1', paperId: 'p1', token: 'tok' });
  check('offline: could not read (null)', r.rows === null && r.error);
}

console.log('\n=== too many wrong tries, at a gate ===');
{
  const e = { code: 'P0001', hint: 'too_many_attempts', message: 'Too many attempts. Wait ten minutes and try again.' };
  check('recognised by its hint', isTooManyAttemptsError({ hint: 'too_many_attempts' }));
  check('recognised by its words', isTooManyAttemptsError({ message: 'Too many attempts. Wait ten minutes and try again.' }));
  check('not every error', !isTooManyAttemptsError({ code: '28000' }) && !isTooManyAttemptsError(null));
  check('the password screen says to wait', /wait ten minutes/i.test(gateErrorMessage(e)), gateErrorMessage(e));
  check('…and does not call it a lost session or connection', !/log in again|internet/i.test(gateErrorMessage(e)));
  check('not worth retrying straight away', !isWorthRetrying(e));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
