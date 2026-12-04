// A matrix row-reduced step by step, each step a row operation and the
// matrix it gives — the JS twin of rowops_normal(), rowops_parse(),
// rowops_apply() and mark_rowops() (sql/182, 186). sql/test/row_operations.test.mjs
// runs both over the same answers; the exam screen uses this file to show a
// student how their row operation was read, and nothing else.
//
// A rubric in this mode is
//   { mode: 'rowops',
//     start: '\\left[\\begin{array}{ccc|ccc}…\\end{array}\\right]',   // [A | I]
//     steps: [{ latex: '\\begin{bmatrix}…\\end{bmatrix}', marks }],   // A⁻¹, the key
//     answer_marks: 3,   // of the item's points, for A⁻¹ itself
//     min_ops: 6 }       // the fewest row operations a full solution takes
//
// The student's lines are, in order: a row operation, the matrix it gives,
// the next row operation, its matrix, …, and last A⁻¹ = (a square matrix).
// Blank lines are dropped first, so a line is read by what it is: a square
// matrix on the last line, not as wide as the start, is the answer; any
// other matrix is a step's; and anything else is a row operation.
//
// EACH STEP IS JUDGED FROM THE STUDENT'S OWN MATRIX BEFORE IT, so any route
// counts — R₂ ← 2R₂ − 3R₁ as well as R₂ ← R₂ − (3/2)R₁ — and a slip costs the
// step it is in, not every step after it. A step is right when its row
// operations, done to the matrix before it, give its matrix, entry by entry
// by value. Several operations on one line, separated by commas, are done
// one after another; done all at once from the matrix before also counts.
//
// MARKS. The item's points less answer_marks are for the working: all of
// them when every step is right and the left side reaches I; otherwise the
// row operations in right steps over max(row operations written, min_ops) —
// a step counts as many operations as it holds, at least one, and a working
// that stops before I counts as one operation short — rounded down to the
// half point, so two operations on one line count as two on two lines. The
// answer_marks are for A⁻¹, a share for the entries right, rounded down to
// the half point; with no A⁻¹ written, the right side of a last matrix whose
// left side is I is read as it. Nothing is ever taken away. The reason says
// how many row operations and entries were right and which step first went
// wrong, never what the key is.
//
// A SYSTEM (sql/186). A start n × (n + 1), [A | B], is a system to solve by
// Gaussian elimination: the working is done when the left side is in row
// echelon form with one solution — zeros below the main diagonal, none on it
// — and the answer is the column of unknowns X = (x, y, z), typed as an
// n × 1 matrix on the last line (a single row there is read as the answer
// too, and is the wrong size). Taken all the way to [I | X], the last column
// is read as the answer when none is typed. The key, steps[last].latex, is
// that column; the marks are shared as for an inverse.
import { matrixCells, matrixEntryNumber } from './matrixAnswer.js';

/** Is this rubric (or a work_mode string) a row reduction? */
export function isRowOps(rubricOrMode) {
  return (typeof rubricOrMode === 'string' ? rubricOrMode : rubricOrMode?.mode) === 'rowops';
}

const NUM = '(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
// One term of a row combination: a sign, a coefficient (2, 0.5, 1/2), an
// optional *, the row, and an optional divisor (R2/2).
const TERM = new RegExp(`^(([+-]?)(?:(${NUM})(?:/(${NUM}))?)?\\*?r(\\d{1,3})(?:/(${NUM}))?)`);
const LONE = /^\+?r(\d{1,3})$/;
// Bounds, far past any real working (a 3 × 3 inverse takes about 25 lines):
// rowops_parse() and mark_rowops() keep the same two.
const MAX_OPS_PER_LINE = 20;
const MAX_LINES = 400;

/**
 * rowops_normal(): a row operation as typed — LaTeX from the maths field or
 * plain text — in one spelling: lower case, no spaces, rows as r2, arrows as
 * < (the left side gets the right), > (the right side gets the left), = and
 * # (swap), operations separated by commas.
 */
export function rowOpsNormal(text) {
  let t = String(text ?? '').toLowerCase();
  t = t.replace(/[−–—]/g, '-');
  t = t.replace(/[₀₁₂₃₄₅₆₇₈₉]/g, c => String(c.charCodeAt(0) - 0x2080));
  t = t.replace(/[↔⟷⇔⇄⇆]/g, '<->').replace(/[←⟵⇐]/g, '<-').replace(/[→⟶⇒↦]/g, '->');
  t = t.replace(/[·×∙]/g, '*');
  t = t.replace(/\\(?:left|right)(?![a-z])/g, '');
  t = t.replace(/\\(?:text|mathrm|operatorname|mathit|textrm|mathbf)\{([^{}]*)\}/g, '$1');
  t = t.replace(/\\(?:longleftrightarrow|leftrightarrow|iff|rightleftarrows|leftrightarrows|rightleftharpoons)(?![a-z])/g, '<->');
  t = t.replace(/\\(?:longleftarrow|leftarrow|gets|impliedby|leq|le)(?![a-z])/g, '<-');
  t = t.replace(/\\(?:longrightarrow|rightarrow|to|implies|mapsto|geq|ge)(?![a-z])/g, '->');
  t = t.replace(/\\(?:cdot|times|ast)(?![a-z])/g, '*');
  t = t.replace(/\\div(?![a-z])/g, '/');
  t = t.replace(/\\colon(?![a-z])/g, ':');
  t = t.replace(/\\q?quad(?![a-z])/g, ',');
  t = t.split('\\\\').join(',');
  t = t.replace(/\\[,;:!> ]/g, '');
  t = t.split('\\placeholder{}').join('');
  // Subscripts: R_{2}, R_2.
  t = t.replace(/_\{\s*(\d+)\s*\}/g, '$1').replace(/_(\d)/g, '$1');
  // Fractions: \frac12, \frac{1}{2}, \frac{R_2}{2}.
  t = t.replace(/\\[dt]?frac(\d)(\d)/g, '($1)/($2)');
  for (let k = 0; k < 6; k++) {
    const u = t.replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)');
    if (u === t) break;
    t = u;
  }
  t = t.replace(/[{}\s]/g, '');
  t = t.replace(/^step\d*[:.)]?/, '');
  t = t.replace(/row/g, 'r');
  t = t.replace(/;|&|and/g, ',');
  // Arrows, longest first: <-> swaps; <-, := and : put the right side into
  // the row on the left; -> and => the left side into the row on the right.
  t = t.replace(/<->|<=>/g, '#').replace(/<-|:=|<=|:/g, '<').replace(/->|=>/g, '>');
  // Brackets round a lone number, a lone fraction or a lone row, and the
  // signs they leave: R2 + (−2)R1 is R2 − 2R1.
  for (let k = 0; k < 6; k++) {
    let u = t.replace(new RegExp(`\\(([+-]?${NUM}(?:/${NUM})?)\\)`, 'g'), '$1');
    u = u.replace(/\((r\d+)\)/g, '$1');
    u = u.replace(/\+-|-\+/g, '-').replace(/--/g, '+').replace(/\+\+/g, '+');
    if (u === t) break;
    t = u;
  }
  return t;
}

/** A side as a combination of rows, { row: coefficient }, or null. */
function combination(side) {
  if (!side) return null;
  const c = {};
  let s = side;
  let terms = 0;
  while (s) {
    const m = TERM.exec(s);
    if (!m) return null;
    // A second term must start with its sign.
    if (terms > 0 && !m[2]) return null;
    let v = m[2] === '-' ? -1 : 1;
    if (m[3] !== undefined) v *= Number(m[3]);
    if (m[4] !== undefined) { const d = Number(m[4]); if (d === 0) return null; v /= d; }
    if (m[6] !== undefined) { const d = Number(m[6]); if (d === 0) return null; v /= d; }
    const k = Number(m[5]);
    c[k] = (c[k] || 0) + v;
    s = s.slice(m[1].length);
    terms++;
  }
  return c;
}

/** One operation, normalised: { swap: [i, j] } or { t, c }, or null. */
function parseOne(seg) {
  if (seg.includes('#')) {
    const p = seg.split('#');
    if (p.length !== 2) return null;
    const a = LONE.exec(p[0]), b = LONE.exec(p[1]);
    return a && b ? { swap: [Number(a[1]), Number(b[1])] } : null;
  }
  const arrows = seg.replace(/[^<>=]/g, '');
  if (arrows.length !== 1) return null;
  const [L, R] = seg.split(arrows);
  // The row that changes is the side that is a row alone; the arrow only
  // breaks a tie (R2 = R3 is no row operation either way).
  const order = arrows === '>' ? [[R, L], [L, R]] : [[L, R], [R, L]];
  for (const [target, expr] of order) {
    const lone = LONE.exec(target);
    if (!lone) continue;
    const t = Number(lone[1]);
    const c = combination(expr);
    if (!c || !(Math.abs(c[t] || 0) > 1e-12)) continue;
    return { t, c };
  }
  return null;
}

/**
 * rowops_parse(): the operations a line holds, in order — [] for a blank
 * line, null for one that cannot be read as row operations.
 */
export function parseRowOps(text) {
  const t = rowOpsNormal(text);
  if (!t) return [];
  if (/[^0-9.r+*/()<>=#,-]/.test(t)) return null;
  const segs = t.split(',').filter(Boolean);
  if (!segs.length) return [];
  // More operations on one line than any step needs is not read.
  if (segs.length > MAX_OPS_PER_LINE) return null;
  const ops = [];
  for (const s of segs) {
    const op = parseOne(s);
    if (!op) return null;
    ops.push(op);
  }
  return ops;
}

/**
 * rowops_apply(): the operations done to a matrix of numbers, one after
 * another or (simultaneous) each from the matrix before the step. null when
 * an operation names a row the matrix does not have, or, done all at once,
 * when the step swaps rows.
 */
export function applyRowOps(M, ops, simultaneous = false) {
  const n = M.length;
  const A = M.map(r => r.slice());
  for (const op of ops) {
    if (op.swap) {
      if (simultaneous) return null;
      const [i, j] = op.swap;
      if (i < 1 || i > n || j < 1 || j > n) return null;
      const tmp = A[i - 1]; A[i - 1] = A[j - 1]; A[j - 1] = tmp;
      continue;
    }
    const src = simultaneous ? M : A;
    if (op.t < 1 || op.t > n) return null;
    const rows = Object.keys(op.c).map(Number).sort((a, b) => a - b);
    if (rows.some(k => k < 1 || k > n)) return null;
    A[op.t - 1] = src[0].map((_, col) => rows.reduce((s, k) => s + op.c[k] * src[k - 1][col], 0));
  }
  return A;
}

/** Two numbers alike, as matrix_entry_equal() compares them. */
const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** rowops_same(): two matrices of numbers the same size and entry by entry alike. */
export function sameNumbers(A, B) {
  return !!A && !!B && A.length === B.length
    && A.every((r, i) => r.length === B[i].length && r.every((v, j) => near(v, B[i][j])));
}

/** The cells of a matrix as numbers; null when any is not one. */
export function numbersOf(cells) {
  if (!cells) return null;
  const out = cells.map(r => r.map(matrixEntryNumber));
  return out.some(r => r.some(v => v === null)) ? null : out;
}

/** Is the left n × n block of an n × m matrix the identity? */
function leftIsI(M) {
  const n = M.length;
  return M.every((r, i) => r.length >= n && r.slice(0, n).every((v, j) => near(v, i === j ? 1 : 0)));
}

/**
 * Is the left n × n block in row echelon form with one solution: every entry
 * below the main diagonal 0 and none on it 0 (sql/186)? A pivot need not be 1
 * for back substitution to work.
 */
function leftIsEchelon(M) {
  const n = M.length;
  return M.every((r, i) => r.length >= n && !near(r[i], 0) && r.slice(0, i).every(v => near(v, 0)));
}

/**
 * A start n × (n + 1) — [A | B] — is a system to solve (sql/186): done at
 * row echelon form, answered by the column of unknowns. Any other start is
 * [A | I], done at I, answered by A⁻¹.
 */
export function isSystemStart(n, m) {
  return n >= 2 && m === n + 1;
}

const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;

/**
 * mark_rowops(): { marks, of, steps, stepsRight, ops, opsRight, reached,
 * entriesRight, entries, reason, lineSteps }. `marks` is what the item is worth.
 * lineSteps[i] is the step a non-blank line belongs to when that step is
 * right (or, for a right A⁻¹, one past the last step), else null.
 */
export function markRowOps(lines, rubric, marks) {
  const of = Math.max(Number(marks) || 0, 0);
  const work = (Array.isArray(lines) ? lines : []).map(l => String(l ?? '')).filter(l => l.trim() !== '');
  const lineSteps = work.map(() => null);
  if (work.length === 0) return { marks: 0, of, reason: 'Nothing was written.', lineSteps };
  if (work.length > MAX_LINES) return { marks: 0, of, reason: `There are more than ${MAX_LINES} lines to mark.`, lineSteps };
  const start = numbersOf(matrixCells(rubric?.start));
  const keySteps = Array.isArray(rubric?.steps) ? rubric.steps : [];
  const key = numbersOf(matrixCells(keySteps[keySteps.length - 1]?.latex));
  if (!start || !key) return { marks: 0, of, reason: 'This question has no row-reduction key.', lineSteps };
  const n = start.length, m = start[0].length;
  const answerMarks = Math.min(Math.max(typeof rubric?.answer_marks === 'number' ? rubric.answer_marks : 0, 0), of);
  const workMarks = of - answerMarks;
  const least = Math.max(1, Math.floor(typeof rubric?.min_ops === 'number' ? rubric.min_ops : 1));
  const system = isSystemStart(n, m);
  const noun = system ? 'solution' : 'inverse';

  // What each line is.
  const kinds = work.map((l, i) => {
    const c = matrixCells(l);
    if (!c) return 'op';
    if (i === work.length - 1) {
      // The last line, a column (or a single row) of unknowns: the solution.
      if (system && (c.every(r => r.length === 1) || c.length === 1)) return 'answer';
      // The last line, square, and not as wide as a step: the inverse.
      if (!system && c.every(r => r.length === c.length) && c.length !== m) return 'answer';
    }
    return 'matrix';
  });
  const steps = [];
  let pending = -1;
  kinds.forEach((k, i) => {
    if (k === 'op') {
      if (pending >= 0) steps.push({ op: pending, mat: -1 });
      pending = i;
    } else if (k === 'matrix') {
      steps.push({ op: pending, mat: i });
      pending = -1;
    }
  });
  if (pending >= 0) steps.push({ op: pending, mat: -1 });

  let prev = start, written = 0, right = 0, opsWritten = 0, opsRight = 0, firstBad = null;
  for (const st of steps) {
    const cells = st.mat >= 0 ? matrixCells(work[st.mat]) : null;
    const M = cells && cells.length === n && cells.every(r => r.length === m) ? numbersOf(cells) : null;
    // A step with no operation whose matrix is the one before it: an unused step.
    if (st.op < 0 && M && sameNumbers(M, prev)) continue;
    written++;
    const ops = st.op >= 0 ? parseRowOps(work[st.op]) : null;
    const weight = ops && ops.length ? ops.length : 1;
    opsWritten += weight;
    let ok = false;
    if (ops && ops.length && M) {
      ok = sameNumbers(applyRowOps(prev, ops, false), M) || sameNumbers(applyRowOps(prev, ops, true), M);
    }
    if (ok) {
      right++;
      opsRight += weight;
      if (st.op >= 0) lineSteps[st.op] = written;
      lineSteps[st.mat] = written;
    } else if (firstBad === null) {
      firstBad = `step ${written} `
        + (st.op < 0 ? 'has no row operation'
          : !ops || !ops.length ? 'has a row operation that could not be read'
            : !M ? `has no ${n} × ${m} matrix of numbers`
              : 'does not follow from the matrix before it');
    }
    if (M) prev = M;
  }
  // Done: the left side at I (an inverse), or in row echelon form (a system).
  const reached = written > 0 && (system ? leftIsEchelon(prev) : leftIsI(prev));
  const complete = written > 0 && right === written && reached;
  const workEarned = complete ? workMarks
    : Math.floor((2 * workMarks * opsRight) / Math.max(opsWritten + (reached ? 0 : 1), least)) / 2;

  // The answer: the last line, or the right side of a finished working.
  let X = null, sized = true, given = false;
  if (kinds[kinds.length - 1] === 'answer') {
    given = true;
    X = matrixCells(work[work.length - 1]).map(r => r.map(matrixEntryNumber));
  } else if (reached && (!system || leftIsI(prev))) {
    // [I | A⁻¹], or [I | X] when a system was taken all the way.
    X = prev.map(r => r.slice(n));
  }
  let entriesRight = 0;
  const entries = key.length * (key[0]?.length || 0);
  if (X) {
    if (X.length !== key.length || X.some((r, i) => r.length !== key[i].length)) sized = false;
    else X.forEach((r, i) => r.forEach((v, j) => { if (v !== null && near(v, key[i][j])) entriesRight++; }));
  }
  const answerEarned = !X || !sized ? 0
    : entriesRight === entries ? answerMarks : Math.floor((2 * answerMarks * entriesRight) / entries) / 2;
  if (given && sized && entriesRight === entries) lineSteps[work.length - 1] = written + 1;

  const total = Math.min(of, workEarned + answerEarned);
  let reason;
  if (complete && X && sized && entriesRight === entries) {
    reason = 'Correct, with every row operation shown.';
  } else {
    reason = written === 0 ? 'No row operations were written.'
      : `${opsRight} of ${plural(opsWritten, 'row operation')} right${firstBad ? ` (${firstBad})` : ''}`
        + `${reached ? '' : `; the left side did not reach ${system ? 'row echelon form' : 'I'}`}.`;
    reason += !X ? ` The ${noun} was not given.`
      : !sized ? ` The ${noun} is not ${n} × ${system ? 1 : n}.`
        : entriesRight === entries ? ` The ${noun} is right.`
          : ` The ${noun}: ${entriesRight} of ${entries} entries right.`;
  }
  return { marks: total, of, steps: written, stepsRight: right, ops: opsWritten, opsRight, reached, entriesRight, entries, reason, lineSteps };
}

/** Mark a row-reduction item as markAnswer() reports. */
export function markRowOpsAnswer(lines, rubric) {
  const steps = Array.isArray(rubric?.steps) ? rubric.steps : [];
  const stated = Number(rubric?.marks);
  const total = Number.isFinite(stated) && stated > 0 ? stated : (Number(steps[steps.length - 1]?.marks) || 1);
  const work = (Array.isArray(lines) ? lines : []).map(l => String(l ?? '')).filter(l => l.trim() !== '');
  const m = markRowOps(work, rubric, total);
  const marks = Math.min(m.marks, total);
  return {
    marks, total, correct: marks >= total && total > 0, blank: work.length === 0,
    answer: work[work.length - 1] || '', reason: m.reason, lineSteps: m.lineSteps,
  };
}

// ── For the exam screen ────────────────────────────────────────────────────

/** A coefficient as the preview writes it: 2, \frac{1}{2}, 0.35. */
function coefTex(v) {
  const a = Math.abs(v);
  if (near(a, Math.round(a))) return String(Math.round(a));
  for (let d = 2; d <= 100; d++) {
    const nn = Math.round(a * d);
    if (near(a, nn / d)) return `\\frac{${nn}}{${d}}`;
  }
  return String(Number(a.toPrecision(6)));
}

/** How a line of row operations was read, as LaTeX: R_{2}\leftarrow R_{2}-2R_{1}. */
export function rowOpsTex(ops) {
  return (ops || []).map(op => {
    if (op.swap) return `R_{${op.swap[0]}}\\leftrightarrow R_{${op.swap[1]}}`;
    const rows = Object.keys(op.c).map(Number).filter(k => Math.abs(op.c[k]) > 1e-12)
      .sort((a, b) => (a === op.t ? -1 : b === op.t ? 1 : a - b));
    const terms = rows.map((k, i) => {
      const v = op.c[k];
      const mag = near(Math.abs(v), 1) ? '' : coefTex(v);
      const sign = v < 0 ? '-' : i === 0 ? '' : '+';
      return `${sign}${mag}R_{${k}}`;
    }).join('');
    return `R_{${op.t}}\\leftarrow ${terms}`;
  }).join(',\\quad ');
}

/** A matrix of cells as the maths keyboard writes it. */
export function cellsTex(cells) {
  return `\\begin{bmatrix}${cells.map(r => r.join(' & ')).join('\\\\ ')}\\end{bmatrix}`;
}

/**
 * The steps and answer a stored answer holds, for the exam screen (n × m
 * is the start's size: [A | I], or [A | B] for a system): the screen writes [op, matrix, op,
 * matrix, …, answer] with blanks kept, and a saved answer may have lost its
 * blanks, so a list that is not in that order is read line by line as the
 * marker reads it.
 */
export function rowOpsLayout(lines, m, n = 0) {
  const system = isSystemStart(n, m);
  const l = (Array.isArray(lines) ? lines : []).map(v => String(v ?? ''));
  const isM = s => !!matrixCells(s);
  const blank = s => !s.trim();
  if (l.length % 2 === 1
    && l.every((s, i) => blank(s) || (i === l.length - 1 ? isM(s) : i % 2 === 0 ? !isM(s) : isM(s)))) {
    const steps = [];
    for (let i = 0; i + 1 < l.length; i += 2) steps.push({ op: l[i], mat: l[i + 1] });
    return { steps, answer: l[l.length - 1] };
  }
  const work = l.filter(s => !blank(s));
  const steps = [];
  let answer = '';
  let pending = null;
  work.forEach((s, i) => {
    const c = matrixCells(s);
    if (!c) {
      if (pending !== null) steps.push({ op: pending, mat: '' });
      pending = s;
    } else if (i === work.length - 1 && (system
      ? c.every(r => r.length === 1) || c.length === 1
      : c.every(r => r.length === c.length) && c.length !== m)) {
      if (pending !== null) { steps.push({ op: pending, mat: '' }); pending = null; }
      answer = s;
    } else {
      steps.push({ op: pending ?? '', mat: s });
      pending = null;
    }
  });
  if (pending !== null) steps.push({ op: pending, mat: '' });
  return { steps, answer };
}

/** The lines the exam screen stores for its steps and answer. */
export function rowOpsLines(steps, answer) {
  return [...steps.flatMap(s => [s.op || '', s.mat || '']), answer || ''];
}
