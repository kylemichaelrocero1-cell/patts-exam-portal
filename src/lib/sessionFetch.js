// Every database request from a student's browser carries their session
// token, so Postgres can tell whose rows they are (sql/178).
//
// Students are not Supabase Auth users: every one of them reaches the API as
// the same `anon` role, and without this, row policies could not tell one
// student from another. The token is the one minted at login and kept in
// localStorage — the same proof every gate function already asks for as a
// parameter. Sent only to the REST API (tables and functions), never to
// Auth, Storage or anywhere else.
//
// No supabase import, so it can be tested in Node.

export const SESSION_HEADER = 'x-patts-session';
export const TOKEN_KEY = 'local_session_token';

function urlOf(input) {
  if (typeof input === 'string') return input;
  if (input && typeof input.url === 'string') return input.url;
  return String(input ?? '');
}

/**
 * A fetch that adds the student's session header to REST API requests.
 *
 * @param {object} [deps]
 * @param {Function} [deps.fetchImpl] the fetch to wrap (the browser's).
 * @param {Function} [deps.readToken] where the token comes from.
 */
export function makeSessionFetch({
  fetchImpl = (...args) => globalThis.fetch(...args),
  readToken = () => {
    try { return globalThis.localStorage?.getItem(TOKEN_KEY) || null; } catch { return null; }
  },
} = {}) {
  return (input, init = {}) => {
    const token = readToken();
    if (!token || !urlOf(input).includes('/rest/v1/')) return fetchImpl(input, init);
    const base = init.headers ?? (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined);
    const headers = new Headers(base);
    headers.set(SESSION_HEADER, token);
    return fetchImpl(input, { ...init, headers });
  };
}
