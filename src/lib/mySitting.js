// A student's own sitting on a paper, whole — answers included — for the
// exam screen to resume from on any device. Asked of the database
// (my_sitting(), sql/178), which checks the session; the answer columns are
// not readable from the table with the public key.
//
// No supabase import, so it can be tested in Node: the caller passes the
// client in.
import { isMissingFunctionError } from './assessmentsCore.js';

/**
 * @returns {Promise<{ rows: object[] | null, error: object | null }>}
 *   rows — [] when there is no sitting yet, null when it could not be read.
 */
export async function readMySitting(client, { studentId, paperId, token }) {
  try {
    const { data, error } = await client.rpc('my_sitting', {
      p_paper_id: paperId,
      p_student_id: studentId,
      p_session_token: token,
    });
    if (!error) return { rows: data ? [data] : [], error: null };
    // Only a function that is not there at all earns the old read — never a
    // refusal. REMOVE once sql/178 has run.
    if (!isMissingFunctionError(error)) return { rows: null, error };
    const r = await client.from('live_sessions').select('*')
      .eq('student_id', studentId).eq('exam_id', paperId).limit(1);
    return { rows: r.error ? null : (r.data || []), error: r.error || null };
  } catch (error) {
    return { rows: null, error };
  }
}
