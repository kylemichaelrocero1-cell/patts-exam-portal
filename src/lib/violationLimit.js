// How many violations lock a paper (sql/173).
//
// A paper locks on every multiple of its limit: with the usual 4, at 4, 8,
// 12 and so on, so each unlock by the instructor gives the student another
// four before the next. An instructor can change the limit per paper in Exam
// settings, or set 0: violations are still recorded and reach the monitor,
// but the paper never locks itself.
//
// This is the one place the rule lives, read by the exam screen and the
// briefing before it.

export const DEFAULT_VIOLATION_LIMIT = 4;
export const MAX_VIOLATION_LIMIT = 20;

/**
 * The paper's limit. A paper read before sql/173, or from the legacy exams
 * table, has no column: it keeps the 4 every paper always had. Null has to be
 * caught before Number(), which would read it as 0 — never lock.
 */
export function violationLimitOf(paper) {
  const raw = paper?.violation_limit;
  if (raw === null || raw === undefined || raw === '') return DEFAULT_VIOLATION_LIMIT;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= MAX_VIOLATION_LIMIT ? n : DEFAULT_VIOLATION_LIMIT;
}

/** Does reaching `count` violations lock a paper whose limit is `limit`? */
export function locksAt(count, limit) {
  return limit > 0 && count > 0 && count % limit === 0;
}

/**
 * Whether this sitting can lock at all: never on a practice paper (unlimited
 * retakes, see ExamBoard) or one set to 0.
 */
export function paperLocks(paper) {
  return !paper?.allow_retakes && violationLimitOf(paper) > 0;
}

/** "four violations", "one violation", "12 violations": for a sentence. */
export function violationsPhrase(limit) {
  const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const n = WORDS[limit] ?? String(limit);
  return `${n} violation${limit === 1 ? '' : 's'}`;
}

/**
 * What a student is told about the lock, as the end of a sentence, or null
 * when this paper never locks: "four violations lock your paper until your
 * instructor clears it".
 */
export function lockRule(paper) {
  if (!paperLocks(paper)) return null;
  const limit = violationLimitOf(paper);
  return `${violationsPhrase(limit)} ${limit === 1 ? 'locks' : 'lock'} your paper until your instructor clears it`;
}
