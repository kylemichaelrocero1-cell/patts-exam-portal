import { createClient } from '@supabase/supabase-js';
import { makeSessionFetch } from './lib/sessionFetch.js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// The student's session token rides along with every REST request, so the
// database can keep each student to their own rows (sql/178).
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: { fetch: makeSessionFetch() },
});
