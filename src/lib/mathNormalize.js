// The database's way of comparing two typed answers, in JavaScript.
//
// The database marks by STRING after tidying both sides (sql/027, revised
// by 030-033 and 036-038): normalize_math(), math_as_number() and
// math_answers_match(). The dashboard re-marks a script when it is opened,
// and saving overwrites the database's mark — so the dashboard has to be
// able to say "the database would take this" for itself. This file is that,
// step for step. sql/test/keyboard_leftovers.test.mjs runs both over one
// list of answers and fails on any difference.
//
// It is deliberately NOT algebra. x^{-1} and 1/x differ here, as they do in
// the database; the maths engine (mathCheck.js) is what sees them as equal.

// math_drop_spaces() (038): every kind of LaTeX space, empty ^{} and _{},
// a superscript with no base wrapped round the whole answer, and any arrow
// (\rightarrow, \longrightarrow, an empty \overrightarrow{}) as \to.
export function dropSpaces(p) {
  return unstyle(p)
    .replace(/\\[,;:!> ]|\\q?quad|\\(neg)?(thin|med|thick)space|\\enspace|\\hspace\*?\{[^}]*\}|~/g, '')
    .replace(/[\^_]\{\s*\}/g, '')
    .replace(/^\s*\^\{(.*)\}\s*$/s, '$1')
    .replace(/\\(long)?rightarrow(?![a-zA-Z])|\\overrightarrow\{\s*\}/g, '\\to');
}

// math_unstyle() (119): \displaystyle and its kin change how big maths is
// drawn, not what it says. The command goes, and a {…} it opened goes with
// it, keeping what is inside: y'={\displaystyle8x} is y'=8x.
const STYLE = String.raw`\\(?:display|text|script|scriptscript)style(?![a-zA-Z])`;
const STYLE_OPEN = new RegExp(String.raw`\{\s*` + STYLE);
export function unstyle(p) {
  let t = String(p ?? '');
  if (!t.includes('style')) return t;
  for (let guard = 0; guard < 50; guard++) {
    const m = STYLE_OPEN.exec(t);
    if (!m) break;
    const close = closeOf(t, m.index);
    if (close < 0) break;
    t = t.slice(0, m.index) + t.slice(m.index + m[0].length, close) + t.slice(close + 1);
  }
  return t.replace(new RegExp(STYLE, 'g'), '');
}

// math_primes() (036): every \prime as ', however many.
export function primes(p) {
  return String(p ?? '')
    .split('\\doubleprime').join("''").split('\\prime').join("'")
    .replace(/\^\{('+)\}/g, '$1')
    .replace(/\^(')/g, '$1');
}

// math_label_lhs_pattern() (032; ∂ shapes since 167), on lower-cased, tidied text.
const LABEL_LHS = new RegExp('^('
  + "[a-z]'*(\\(([a-z]|-?[0-9]+(\\.[0-9]+)?)\\))?"
  + '|[a-z]\\^\\{?\\([0-9]+\\)\\}?(\\(([a-z]|-?[0-9]+(\\.[0-9]+)?)\\))?'
  + '|\\\\frac\\{d\\^?[0-9]*[a-z]\\}\\{d[a-z]\\^?[0-9]*\\}'
  + '|d(\\^[0-9]+)?[a-z]/\\(?d[a-z](\\^[0-9]+)?\\)?'
  + '|\\\\frac\\{d(\\^[0-9]+)?\\}\\{d[a-z](\\^[0-9]+)?\\}[a-z](\\([a-z]\\))?'
  // 167: a ∂ label is set aside as a d label is — ∂z/∂x, ∂²f/∂x², ∂²f/∂y∂x;
  // (∂/∂x)f(x,y); ∂z/∂x with a slash.
  + '|\\\\frac\\{\\\\partial(\\^[0-9]+)?[a-z]\\}\\{(\\\\partial[a-z](\\^[0-9]+)?)+\\}'
  + '|\\\\frac\\{\\\\partial(\\^[0-9]+)?\\}\\{(\\\\partial[a-z](\\^[0-9]+)?)+\\}[a-z](\\([a-z](,[a-z])*\\))?'
  + '|\\\\partial(\\^[0-9]+)?[a-z]/\\(?(\\\\partial[a-z](\\^[0-9]+)?)+\\)?'
  + ')=');

const unwrap = t => t.replace(/\{([a-z0-9])\}/g, '$1');

// math_close() (050): the index of the bracket that closes the ( or { at
// i, or -1. Only the same kind is counted.
export function closeOf(s, i) {
  const o = s[i], c = o === '(' ? ')' : o === '{' ? '}' : null;
  if (!c) return -1;
  let d = 0;
  for (let k = i; k < s.length; k++) {
    if (s[k] === o) d++;
    else if (s[k] === c && --d === 0) return k;
  }
  return -1;
}

// math_hyperbolic_names() (081): a hyperbolic function however the maths
// field spells it is one command — \operatorname{\mathrm{sech}} and
// \mathrm{sech} are \sech; cs\operatorname{\mathrm{ch}}, which is how
// the field writes a typed csch, is \csch; arc\sinh, \arcsinh and
// \operatorname{arsinh} are \arsinh. On lower-cased text with no spaces.
const HYP = '(?:sinh|cosh|tanh|coth|sech|csch)';
const HYP_WRAP = new RegExp(String.raw`\\(?:operatorname|mathrm|mathit|text|textrm)\{\\?((?:arc?)?${HYP})\}`, 'g');
export function hyperbolicNames(p) {
  let t = String(p ?? '');
  if (!/sinh|cosh|tanh|coth|sech|csch|\{ch\}/.test(t)) return t;
  t = t.replace(/cs\\(?:operatorname|mathrm)\{(?:\\mathrm\{ch\}|ch)\}/g, '\\csch');
  t = t.replace(HYP_WRAP, '\\$1').replace(HYP_WRAP, '\\$1');
  return t.replace(new RegExp(String.raw`(?:\\arc|arc\\|\\ar)(${HYP})`, 'g'), '\\ar$1');
}

/** normalize_math() as of sql/081 (and 167's ∂ labels). */
export function normalizeMath(p) {
  let t = dropSpaces(p);                                                   // s1
  t = t.replace(/\\left|\\right/g, '');                                    // s2
  t = t.replace(/\\[dt]frac/g, '\\frac')                                   // s3
    .replace(/\\(mathrm|operatorname)\{d\}|\\differentialD/g, 'd');
  // s4n (066): between two numbers a times sign leaves a bracket: 3\cdot5 is 3(5).
  t = t.replace(/(?<=[0-9])\s*(?:\\cdot|\\times|\*)\s*([0-9]+(?:\.[0-9]+)?)/g, '($1)');
  t = t.replace(/\\cdot|\\times|\*/g, '');                                 // s4
  t = t.replace(/\s+/g, '');                                               // s5
  t = t.toLowerCase();                                                     // s6
  t = hyperbolicNames(t);                                                  // s6h (081)
  t = primes(t);                                                           // s7
  t = t.split('^{}').join('');                                             // s8
  t = unwrap(unwrap(t));                                                   // s9
  t = t.replace(/\\frac\{\(([^(){}]*)\)\}/g, '\\frac{$1}');                // s9n
  t = t.replace(/(\\frac(\{[^{}]*\}|[a-z0-9]))\{\(([^(){}]*)\)\}/g, '$1{$3}'); // s9d
  t = t.replace(/(^|[-=+({])\\frac\{-([0-9a-z.^']+)\}/g, '$1-\\frac{$2}'); // s9b
  t = unwrap(t);                                                           // s9c
  if (LABEL_LHS.test(t)) t = t.replace(/^[^=]*=/, '');                     // s10
  if (t.length > 2 && t[0] === '(' && closeOf(t, 0) === t.length - 1) t = t.slice(1, -1); // s11 (050)
  t = t.split('+-').join('-').split('--').join('+');                       // s12
  return t;
}

/** math_as_number() as of sql/038: the answer as a number, or null. */
export function mathAsNumber(p) {
  let t = dropSpaces(p ?? '').replace(/\\left|\\right/g, '').replace(/\s+/g, '').toLowerCase();
  t = t.replace(/\\[dt]frac/g, '\\frac')
    .replace(/\\(mathrm|operatorname)\{d\}|\\differentialD/g, 'd');
  t = unwrap(unwrap(primes(t)));
  if (LABEL_LHS.test(t)) t = t.replace(/^[^=]*=/, '');
  if (/^-?[0-9]+(\.[0-9]+)?$/.test(t)) return Number(t);
  let sign = 1;
  if (t.startsWith('-')) { sign = -1; t = t.slice(1); }
  const m = t.match(/^\\frac(\{-?[0-9]+(?:\.[0-9]+)?\}|[0-9])(\{-?[0-9]+(?:\.[0-9]+)?\}|[0-9])$/);
  if (!m) return null;
  const num = Number(m[1].replace(/[{}]/g, '')), den = Number(m[2].replace(/[{}]/g, ''));
  if (den === 0) return null;
  return sign * (num / den);
}

/** math_answers_match(): would the database call these the same answer? */
export function mathAnswersMatch(a, b) {
  if (a == null || b == null) return false;
  if (!String(a).trim() || !String(b).trim()) return false;
  const na = mathAsNumber(a), nb = mathAsNumber(b);
  if (na !== null && nb !== null) return Math.abs(na - nb) <= 1e-12 * Math.max(1, Math.abs(na), Math.abs(nb));
  if ((na === null) !== (nb === null)) return false;
  return normalizeMath(a) === normalizeMath(b);
}

// math_unbracket() (045): brackets that cannot change the meaning, removed
// so that 4x(\sin(x^2))(\cos(x^2)) and 4x\sin(x^2)\cos(x^2) are one answer;
// since 097, one that must stay is written one way (regroup, below).
// Run on normalised text, from both sides. A bracket stays if it holds a
// top-level + − or =, starts with a sign, is a function's argument, is
// raised, subscripted, primed or divided, or would run two digits together.
// With digits: false, that last rule is left out (097's math_regroup).
function unbracketOk(before, inside, after, { digits = true } = {}) {
  if (inside === '' || inside[0] === '-' || inside[0] === '+') return false;
  let d = 0;
  for (const c of inside) {
    if (c === '(' || c === '{') d++;
    else if (c === ')' || c === '}') d--;
    else if (d === 0 && (c === '+' || c === '-' || c === '=')) return false;
  }
  if (/\\[A-Za-z]+(\^(\{[^{}]*\}|.))?$/.test(before)) return false;
  if (['^', '_', '/', "'"].includes(before.slice(-1))) return false;
  if (['^', '_', '/', "'", '!'].includes(after.slice(0, 1))) return false;
  if (!digits) return true;
  if (/[0-9]$/.test(before) && /^[0-9]/.test(inside)) return false;
  if (/[0-9]$/.test(inside) && /^[0-9]/.test(after)) return false;
  return true;
}

// math_regroup() (097): a bracket unbracketOk() keeps, written the one way
// the same product is written without it — or null. Two cases:
//   * a single number or letter raised: (x)^2 is x^2 and (5)^{x} is 5^{x},
//     but 3(2)^{x} keeps its bracket (32^{x} is another number) and
//     \sin(x)^2 is a function's argument, as before;
//   * a bracket kept only because its ends would run two digits together:
//     the number at that end is bracketed instead, so 3(2^{3x}\ln(2)) is
//     3(2)^{3x}\ln(2) — which is how 3\cdot2^{3x}\cdot\ln(2) already reads.
// Neither right after a function's bare number: \ln3(2x), \ln5(5^{x}).
function regroup(before, inside, after) {
  // After a function's bare number, \ln3(2x): the 2x could be in the log
  // (053's call), so it is not read as \ln 3\cdot 2x.
  if (/\\[A-Za-z]+(\^(\{[^{}]*\}|.))?[0-9.]+$/.test(before)) return null;
  if (after[0] === '^' && /^([0-9]+(\.[0-9]+)?|[a-z])$/.test(inside)) {
    if (/\\[A-Za-z]+(\^(\{[^{}]*\}|.))?$/.test(before)) return null;
    if (['^', '_', '/', "'"].includes(before.slice(-1))) return null;
    if (/[0-9.]$/.test(before) && /^[0-9]/.test(inside)) return null;
    return before + inside + after;
  }
  const lead = /[0-9]$/.test(before) && /^[0-9]/.test(inside);
  const trail = /[0-9]$/.test(inside) && /^[0-9]/.test(after);
  if (!lead && !trail) return null;
  if (/^[0-9]+(\.[0-9]+)?$/.test(inside)) return null;
  if (!unbracketOk(before, inside, after, { digits: false })) return null;
  let mid = inside;
  if (lead) {
    const m = /^[0-9]+(\.[0-9]+)?/.exec(mid)[0];
    mid = '(' + m + ')' + mid.slice(m.length);
  }
  if (trail) {
    const m = /[0-9]+(\.[0-9]+)?$/.exec(mid)[0];
    const at = mid.length - m.length;
    // A power's or a subscript's digit is not a factor: (x^2)3 stays.
    if (['^', '_'].includes(mid[at - 1])) return null;
    mid = mid.slice(0, at) + '(' + m + ')';
  }
  return before + mid + after;
}

// math_sign_out() (061): the sign moved to the front of the term a bracket
// sits in — what is left of it, `before` — when a bracket holding a minus
// is removed: 5(-a)b is -5ab, 2-3(-a) is 2+3a, -(-a) is a.
function signOut(before) {
  let d = 0, k = before.length - 1;
  for (; k >= 0; k--) {
    const c = before[k];
    if (c === ')' || c === '}') d++;
    else if (c === '(' || c === '{') { if (d === 0) break; d--; }
    else if (d === 0 && (c === '+' || c === '-' || c === '=')) break;
  }
  const at = k >= 0 ? before[k] : '';
  if (at === '+') return before.slice(0, k) + '-' + before.slice(k + 1);
  if (at === '-') {
    const prev = k > 0 ? before[k - 1] : '';
    return before.slice(0, k) + (k === 0 || '=({'.includes(prev) ? '' : '+') + before.slice(k + 1);
  }
  return before.slice(0, k + 1) + '-' + before.slice(k + 1);
}

// math_unit_factor() (101): is a (1) here a factor of one, to drop? The
// rule written out in full leaves one — d/dx ln x is (1/x)(1), so
// x^{2x}(\frac{2x}{x}(1)+…) is the working line, ×1 and all — and a
// string comparison read it as a 1 standing in the line. Never a
// function's argument (\ln(1), \log_3(1)), never raised, subscripted,
// primed or divided, never a term standing alone (x+(1), \frac{(1)}{x}),
// and never between two digits (2(1)3 is not 23).
function unitFactor(before, after) {
  if (/\\[A-Za-z]+(\^(\{[^{}]*\}|.))?$/.test(before) || /\\[A-Za-z]+_(\{[^{}]*\}|.)$/.test(before)) return false;
  const prev = before.slice(-1), next = after.slice(0, 1);
  if (['^', '_', '/', "'"].includes(prev) || ['^', '_', '/', "'", '!'].includes(next)) return false;
  if (['', '+', '-', '=', '(', '{'].includes(prev) && ['', '+', '-', '=', ')', '}'].includes(next)) return false;
  if (/[0-9.]/.test(prev) && /[0-9.]/.test(next)) return false;
  return true;
}

export function unbracket(p, { signs = false } = {}) {
  let s = String(p ?? '').split('\\lbrack').join('(').split('\\rbrack').join(')')
    .split('[').join('(').split(']').join(')');
  for (let guard = 0; guard < 200; guard++) {
    let changed = false;
    for (let i = 0; i < s.length && !changed; i++) {
      if (s[i] !== '(') continue;
      let d = 0, j = -1;
      for (let k = i; k < s.length; k++) {
        if (s[k] === '(') d++;
        else if (s[k] === ')' && --d === 0) { j = k; break; }
      }
      if (j < 0) continue;
      const before = s.slice(0, i), inside = s.slice(i + 1, j), after = s.slice(j + 1);
      if (inside === '1' && unitFactor(before, after)) {
        s = before + after;
        changed = true;
        continue;
      }
      const ok = unbracketOk(before, inside, after);
      const rg = ok ? null : regroup(before, inside, after);
      if (ok) {
        s = before + inside + after;
        changed = true;
      } else if (rg !== null) {
        s = rg;
        changed = true;
      } else if (signs && inside.length > 1 && inside[0] === '-' && unbracketOk(before, inside.slice(1), after)
                 && !/\\[A-Za-z]+(\^(\{[^{}]*\}|.))?$/.test(inside)) {
        // A factor holding a minus (061, math_unbracket_signs): 5(-a)(b) is -5ab.
        // Never a function with no argument of its own: (-\sin)(x^2) is not -\sin(x^2).
        s = signOut(before) + inside.slice(1) + after;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return s;
}

/** The value part of working_verdict() (045): equal once those brackets go. */
export function sameUnbracketed(a, b) {
  if (a == null || b == null || !String(a).trim() || !String(b).trim()) return false;
  return unbracket(normalizeMath(a)) === unbracket(normalizeMath(b));
}

// math_respell() (050): an answer as the maths keyboard should have spelt
// it. On phones a function name often goes in as plain letters (7cos(7x)),
// a line ends up in a \text{} box, the label lands inside a superscript, a
// full stop stands for a times sign. Each is the same answer, typed
// differently. Applied to the student's line AND to every accepted answer
// before a third look (working_verdict, 050); never to anything stored.
const FN_LETTERS = ['arcsin', 'arccos', 'arctan', 'arcsec', 'arccsc', 'arccot',
  'cosec', 'sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'ln', 'log'];
const FN_BARE = ['arcsin', 'arccos', 'arctan', 'arcsec', 'arccsc', 'arccot',
  'sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'ln', 'log'];
// The hyperbolic names (081), read only on a line for an item whose accepted
// answers hold a hyperbolic function (hasHyperbolic): anywhere else, letters
// such as sinh may be sin h — the sin(x+h) of a limit — as they always were.
// The inverse spellings come first: arcsinh is not arcsin followed by h.
const HYP_NAMES = ['sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch'];
const HYP_LETTERS = [...HYP_NAMES.flatMap(n => ['arc' + n, 'ar' + n]), ...HYP_NAMES];
const HYP_BARE = [...HYP_NAMES.map(n => 'ar' + n), ...HYP_NAMES];

/** math_has_hyperbolic() (081): do these accepted answers hold a hyperbolic function? */
export function hasHyperbolic(accepted) {
  return /sinh|cosh|tanh|coth|sech|csch|\{ch\}/i.test((accepted || []).map(a => String(a ?? '')).join(' '));
}
// math_open() (097): the index of the ( that the ) at i closes, or -1.
function openOf(s, i) {
  let d = 0;
  for (let k = i; k >= 0; k--) {
    if (s[k] === ')') d++;
    else if (s[k] === '(' && --d === 0) return k;
  }
  return -1;
}
// A denominator written without brackets in the plain-text box: x^2, 3x, x.
const DEN = /^(?:[0-9]+(?:\.[0-9]+)?[a-zA-Z]?|[a-zA-Z])(?:\^(?:\{[^{}]*\}|[0-9a-zA-Z]))?/;
const isLetter = c => c !== undefined && /^[a-zA-Z]$/.test(c);
const isDigit = c => c !== undefined && /^[0-9]$/.test(c);

export function respell(p, { hyperbolic = false } = {}) {
  let s = String(p ?? '');
  const letters = hyperbolic ? [...HYP_LETTERS, ...FN_LETTERS] : FN_LETTERS;
  const bare = hyperbolic ? [...HYP_BARE, ...FN_BARE] : FN_BARE;
  // r1. \left( \right) are plain brackets; \left. \right. draw nothing.
  s = s.replace(/\\(left|right)\./g, '').replace(/\\(left|right)(?![a-zA-Z])/g, '');
  // r1b (097). The plain-text box, shown when the maths keyboard cannot
  //     load, asks for ^ and /: a power in round brackets, e^(2x), is e^{2x}…
  for (let g = 0; g < 50; g++) {
    const i = s.indexOf('^(');
    if (i < 0) break;
    const k = closeOf(s, i + 1);
    if (k < 0) break;
    s = s.slice(0, i) + '^{' + s.slice(i + 2, k) + '}' + s.slice(k + 1);
  }
  // r1c (097). …and a bracket divided by something is a fraction:
  //     (2x)/(x^2+1) is \frac{2x}{x^2+1}, (1-ln x)/x^2 is \frac{1-ln x}{x^2}.
  //     Never a function's argument: ln(x)/x and \sin^{2}(x)/x stay.
  for (let g = 0; g < 50; g++) {
    let hit = false;
    for (let k = 0; k < s.length && !hit; k++) {
      if (s[k] !== '/') continue;
      let a = k - 1;
      while (a >= 0 && s[a] === ' ') a--;
      if (s[a] !== ')') continue;
      const o = openOf(s, a);
      if (o < 0) continue;
      let p = o - 1;
      while (p >= 0 && s[p] === ' ') p--;
      if (p >= 0 && /[a-zA-Z^_}\\]/.test(s[p])) continue;
      let b = k + 1;
      while (b < s.length && s[b] === ' ') b++;
      let den, end;
      if (s[b] === '(') {
        const c = closeOf(s, b);
        if (c < 0) continue;
        den = s.slice(b + 1, c); end = c + 1;
      } else {
        const m = DEN.exec(s.slice(b));
        if (!m) continue;
        den = m[0]; end = b + den.length;
      }
      s = s.slice(0, o) + '\\frac{' + s.slice(o + 1, a) + '}{' + den + '}' + s.slice(end);
      hit = true;
    }
    if (!hit) break;
  }
  // r2. Text mode: \text{…}, \mathrm{…}, \operatorname{…} hold what they show
  //     — as deep as they are nested (097; it stopped at three).
  for (let k = 0; k < 10; k++) {
    const t = s.replace(/\\(text|textrm|textit|mathrm|mathit|operatorname)\{([^{}]*)\}/g, '$2');
    if (t === s) break;
    s = t;
  }
  s = s.split('\\textasciicircum').join('^').split('\\textbraceleft').join('{')
    .split('\\textbraceright').join('}');
  // r2b. \ast (a star) is a times sign (058).
  s = s.replace(/\\ast(?![a-zA-Z])/g, '\\cdot ');
  // r2c. The keyboard's e is e (071): \exponentialE is the letter, and
  //      \exp(u) is e^{u}.
  s = s.replace(/\\exponentialE(?![a-zA-Z])/g, 'e').replace(/\\exp\s+\(/g, '\\exp(');
  for (let g = 0; g < 50; g++) {
    const i = s.indexOf('\\exp(');
    if (i < 0) break;
    const k = closeOf(s, i + 4);
    if (k < 0) break;
    s = s.slice(0, i) + 'e^{' + s.slice(i + 5, k) + '}' + s.slice(k + 1);
  }
  // r3. A superscript with no base at the very start: the label typed raised.
  {
    const t = s.replace(/^\s+/, '');
    if (t.startsWith('^{')) {
      const j = closeOf(t, 1);
      if (j > 0) s = t.slice(2, j) + t.slice(j + 1);
    }
  }
  // r4. A script with no base just inside a brace: \frac{3}{_{\sqrt{…}}}.
  for (let g = 0; g < 50; g++) {
    const i = s.search(/\{[\^_]\{/);
    if (i < 0) break;
    const k = closeOf(s, i + 2);
    if (k < 0) break;
    s = s.slice(0, i + 1) + s.slice(i + 3, k) + s.slice(k + 1);
  }
  s = s.split('^{^').join('^{').split('\\placeholder{}').join('');
  // r4b (097). The same before one character: \log_{_2} is \log_{2}.
  s = s.replace(/\{[\^_](?![{}\\])/g, '{');
  // r4c (097). A power typed in two goes — the field left the power and ^
  //     was pressed again: e^4^{x} is e^{4x}. Only a number then letters:
  //     3^{x}^{2} could be 3^{x^2} or 3^{2x}, and stays as it is.
  s = s.replace(/\^\{([0-9]+)\}\^\{(?=[a-zA-Z\\])/g, '^{$1').replace(/\^([0-9])\^\{(?=[a-zA-Z\\])/g, '^{$1');
  // r5. A function name typed as letters, and \cosec, is the function
  //     (ln and log too, since 097: the plain-text box has no \ln key);
  //     with hyperbolic (081), sinh is \sinh and arcsinh, arsinh and
  //     arc\sinh are \arsinh.
  let out = '';
  for (let i = 0; i < s.length;) {
    if (s[i] === '\\') {
      let j = i + 1;
      while (isLetter(s[j])) j++;
      const cmd = s.slice(i, j);
      out += cmd === '\\cosec' ? '\\csc' : cmd;
      i = j;
      continue;
    }
    let name = null, len = 0;
    if (s.startsWith('arc\\', i)) {
      const f = [...(hyperbolic ? HYP_NAMES : []), 'sin', 'cos', 'tan', 'sec', 'csc', 'cot']
        .find(n => s.startsWith(n, i + 4) && !isLetter(s[i + 4 + n.length]));
      if (f) { name = (HYP_NAMES.includes(f) ? 'ar' : 'arc') + f; len = 4 + f.length; }
    }
    if (!name) {
      const f = letters.find(n => s.startsWith(n, i));
      if (f) { name = f === 'cosec' ? 'csc' : HYP_LETTERS.includes(f) && f.startsWith('arc') ? 'ar' + f.slice(3) : f; len = f.length; }
    }
    if (name) {
      out += '\\' + name;
      i += len;
      if (isLetter(s[i])) out += ' ';
      continue;
    }
    out += s[i++];
  }
  s = out;
  // r6. A full stop between factors is a times sign; in a number it is a point.
  out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '.') { out += s[i]; continue; }
    const a = s[i - 1], b = s[i + 1];
    const decimal = isDigit(b) && (isDigit(a) || a === undefined || /^[=+\-({\s]$/.test(a));
    out += decimal ? '.' : '\\cdot ';
  }
  s = out;
  // r7. Times a negative: a\cdot-b\cdot c is a(-b)c.
  for (let g = 0; g < 50; g++) {
    const m = /\\(cdot|times)(?![a-zA-Z])\s*-/.exec(s);
    if (!m) break;
    const a = m.index + m[0].length - 1;          // the minus
    let k = a + 1, d = 0;
    for (; k < s.length; k++) {
      const c = s[k];
      if (c === '(' || c === '{' || c === '[') d++;
      else if (c === ')' || c === '}' || c === ']') { if (d === 0) break; d--; }
      else if (d === 0 && (c === '+' || c === '-' || c === '=')) break;
      else if (d === 0 && /^\\(cdot|times)(?![a-zA-Z])/.test(s.slice(k))) break;
    }
    s = s.slice(0, m.index) + ' (' + s.slice(a, k) + ')' + s.slice(k);
  }
  // r8. A function's argument without brackets: \cos 7x is \cos(7x),
  // \sin^2 x is \sin^2(x), \tan^{-1}3x^2 is \tan^{-1}(3x^2).
  out = '';
  for (let i = 0; i < s.length;) {
    if (s[i] !== '\\') { out += s[i++]; continue; }
    let j = i + 1;
    while (isLetter(s[j])) j++;
    const name = s.slice(i + 1, j);
    out += s.slice(i, j);
    i = j;
    if (!bare.includes(name)) continue;
    const pw = /^\^(\{[^{}]*\}|[^{\\])/.exec(s.slice(i));
    if (pw) { out += pw[0]; i += pw[0].length; }
    const sp = /^\s*/.exec(s.slice(i))[0];
    i += sp.length;
    const arg = /^[0-9]*[a-zA-Z](\^(\{[^{}]*\}|[0-9a-zA-Z]))?/.exec(s.slice(i))
      || /^[0-9]+(?![0-9a-zA-Z(\\])/.exec(s.slice(i));
    if (arg) { out += '(' + arg[0] + ')'; i += arg[0].length; }
    else out += sp;
  }
  s = out;
  // r9. A bracket that fills a whole {…}: \frac{(…)}{…}, \sqrt{(…)}.
  for (let g = 0; g < 50; g++) {
    let hit = false;
    for (let i = 0; i < s.length && !hit; i++) {
      if (s[i] !== '{') continue;
      let a = i + 1;
      while (s[a] === ' ') a++;
      if (s[a] !== '(') continue;
      const b = closeOf(s, a), e = closeOf(s, i);
      if (b < 0 || e < 0 || b > e || s.slice(b + 1, e).trim() !== '') continue;
      s = s.slice(0, a) + s.slice(a + 1, b) + s.slice(b + 1);
      hit = true;
    }
    if (!hit) break;
  }
  // r10. A bracket left open is closed at the end.
  const open = [...s].filter(c => c === '(').length - [...s].filter(c => c === ')').length;
  if (open > 0) s += ')'.repeat(open);
  return s;
}

// math_term_is_zero() (066): a term (no sign in front) with a factor of 0 —
// 0 at its front, 0 at its end, or (0) as a factor; never a function's
// argument (\cos(0) is 1), never a 0 raised, divided by or in a decimal.
function termIsZero(body) {
  if (/^0([^0-9.!^]|$)/.test(body)) return true;
  if (/[)}]0$/.test(body)) return true;
  let d = 0;
  for (let k = 0; k < body.length; k++) {
    const c = body[k];
    if (c === '(' && d === 0 && body.slice(k, k + 3) === '(0)' && !['!', '^'].includes(body[k + 3])) {
      const pre = body.slice(0, k);
      if (!/\\[A-Za-z]+(\^(\{[^{}]*\}|.))?$/.test(pre) && !['^', '_', '/', "'"].includes(pre.slice(-1))) return true;
    }
    if (c === '(' || c === '{') d++; else if (c === ')' || c === '}') d--;
  }
  return false;
}

/**
 * math_tidy_terms() (066): a normalised line with its zero terms dropped —
 * (0)(\cos(5x))+3(-\sin(5x))(5) is 3(-\sin(5x))(5) — and (5)3 read as 5(3);
 * the line unchanged, exactly, when neither applies.
 */
export function tidyTerms(p) {
  let s = String(p ?? '');
  if (!/0|\)[0-9]/.test(s) || s.includes('=')) return p;
  s = s.split('\\lbrack').join('(').split('\\rbrack').join(')').split('[').join('(').split(']').join(')');
  const s2 = s.replace(/(^|[-+(){])\(([0-9]+(?:\.[0-9]+)?)\)([0-9]+(?:\.[0-9]+)?)/g, '$1$2($3)');
  const terms = [];
  let d = 0, start = 0;
  for (let k = 0; k < s2.length; k++) {
    const c = s2[k];
    if (c === '(' || c === '{') d++;
    else if (c === ')' || c === '}') d--;
    else if (d === 0 && (c === '+' || c === '-') && k > start && !['^', '_'].includes(s2[k - 1])) {
      terms.push(s2.slice(start, k));
      start = k;
    }
  }
  terms.push(s2.slice(start));
  let out = '', dropped = false;
  for (const t of terms) {
    if (termIsZero(t[0] === '+' || t[0] === '-' ? t.slice(1) : t)) dropped = true;
    else out += t;
  }
  if (!dropped) return s2 === s ? p : s2;
  if (out === '') return '0';
  return out[0] === '+' ? out.slice(1) : out;
}

/** math_unbracket_signs() (061): unbracket() that also takes a minus out of a factor's bracket. */
export function unbracketSigns(p) {
  return unbracket(p, { signs: true });
}
