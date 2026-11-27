// How many violations lock a paper (src/lib/violationLimit.js, sql/173).
//
//   npm run test:violation-limit-js
import { violationLimitOf, locksAt, paperLocks, lockRule, violationsPhrase, DEFAULT_VIOLATION_LIMIT } from '../violationLimit.js';

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { ok ? (pass++, console.log(`  PASS  ${name}`)) : (fail++, console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`)); };

console.log('\n=== the paper\'s limit ===');
check('the default is the 4 every paper had', DEFAULT_VIOLATION_LIMIT === 4);
check('a paper with no column (before 173, or the legacy table) keeps 4', violationLimitOf({}) === 4 && violationLimitOf(null) === 4);
check('null is 4, not 0 — Number(null) would have switched the lock off', violationLimitOf({ violation_limit: null }) === 4);
check('an empty string is 4 too', violationLimitOf({ violation_limit: '' }) === 4);
check('0 is kept: never lock', violationLimitOf({ violation_limit: 0 }) === 0);
check('a chosen number is kept', violationLimitOf({ violation_limit: 6 }) === 6 && violationLimitOf({ violation_limit: 20 }) === 20);
check('a number as text is read', violationLimitOf({ violation_limit: '3' }) === 3);
check('anything out of range or not whole falls back to 4',
  [21, -1, 2.5, 'x', NaN].every(v => violationLimitOf({ violation_limit: v }) === 4));

console.log('\n=== when it locks ===');
check('with 4: at 4, 8 and 12', locksAt(4, 4) && locksAt(8, 4) && locksAt(12, 4));
check('with 4: not at 1, 2, 3, 5 or 7', ![1, 2, 3, 5, 7].some(n => locksAt(n, 4)));
check('with 1: at every violation', [1, 2, 3].every(n => locksAt(n, 1)));
check('with 6: at 6 and 12 only', locksAt(6, 6) && locksAt(12, 6) && !locksAt(4, 6) && !locksAt(8, 6));
check('with 0: never', ![0, 1, 4, 8, 100].some(n => locksAt(n, 0)));
check('no violations is never a lock', !locksAt(0, 4) && !locksAt(0, 1));

console.log('\n=== which papers lock ===');
check('a graded paper locks', paperLocks({}) && paperLocks({ violation_limit: 2 }));
check('a practice paper never does', !paperLocks({ allow_retakes: true }) && !paperLocks({ allow_retakes: true, violation_limit: 1 }));
check('nor one set to 0', !paperLocks({ violation_limit: 0 }));

console.log('\n=== what the student is told ===');
check('the usual', lockRule({}) === 'four violations lock your paper until your instructor clears it', lockRule({}));
check('one', lockRule({ violation_limit: 1 }) === 'one violation locks your paper until your instructor clears it', lockRule({ violation_limit: 1 }));
check('past ten, a figure', lockRule({ violation_limit: 15 }) === '15 violations lock your paper until your instructor clears it');
check('nothing about a lock on a paper that never locks',
  lockRule({ violation_limit: 0 }) === null && lockRule({ allow_retakes: true }) === null);
check('the phrase reads as words up to ten', violationsPhrase(2) === 'two violations' && violationsPhrase(10) === 'ten violations' && violationsPhrase(11) === '11 violations');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
