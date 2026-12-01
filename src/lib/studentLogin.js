// Logging a student in: their email and Student ID are checked by the
// database (student_login(), sql/178), which starts a new session and hands
// back the student and its token. The browser never reads the roster.
//
// No supabase import, so it can be tested in Node: the caller passes the
// client in.
import { isMissingFunctionError } from './assessmentsCore.js';
import { isNetworkError, isTooManyAttemptsError } from './sessionErrors.js';

/**
 * @returns {Promise<
 *   { ok: true, student: object, token: string } |
 *   { ok: false, reason: 'invalid' | 'too_many' | 'network' | 'server' | 'no_session', error?: object }
 * >}
 */
export async function loginStudent(client, email, code, { newToken = () => crypto.randomUUID() } = {}) {
  const e = String(email ?? '').trim().toLowerCase();
  const c = String(code ?? '').trim();

  let res;
  try {
    res = await client.rpc('student_login', { p_email: e, p_code: c });
  } catch (error) {
    return { ok: false, reason: 'network', error };
  }
  if (!res.error) {
    const row = res.data;
    if (!row?.id || !row?.session_token) return { ok: false, reason: 'invalid' };
    const { session_token: token, ...student } = row;
    return { ok: true, student, token };
  }
  if (isTooManyAttemptsError(res.error)) return { ok: false, reason: 'too_many', error: res.error };
  if (isNetworkError(res.error)) return { ok: false, reason: 'network', error: res.error };
  // Only a function that is not there at all earns the old lookup — never a
  // refusal. REMOVE once sql/178 has run.
  if (!isMissingFunctionError(res.error)) return { ok: false, reason: 'server', error: res.error };
  return legacyLogin(client, e, c, newToken);
}

// The lookup the login screen made before sql/178: read the row, then write
// a fresh token onto it (row first, so a failed write stops the login rather
// than leaving two halves that disagree).
async function legacyLogin(client, e, c, newToken) {
  const { data, error } = await client
    .from('users')
    .select('id, full_name, section, student_email, course')
    .eq('student_email', e)
    .eq('student_code', c);
  if (error) return { ok: false, reason: isNetworkError(error) ? 'network' : 'server', error };
  if (!data || data.length === 0) return { ok: false, reason: 'invalid' };
  const student = data[0];
  const token = newToken();
  const { error: tokenError } = await client.from('users')
    .update({ session_token: token }).eq('id', student.id);
  if (tokenError) return { ok: false, reason: 'no_session', error: tokenError };
  return { ok: true, student, token };
}
