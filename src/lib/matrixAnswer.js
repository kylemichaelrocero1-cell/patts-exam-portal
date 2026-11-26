// A matrix typed as the answer (sql/167): read into rows of entries and
// marked entry by entry. This is the JS twin of matrix_cells(),
// matrix_entry_number(), matrix_entry_equal() and mark_matrix(). The
// dashboard re-marks a script with it when the script is opened, and saving
// there overwrites the database's mark, so the two must agree;
// sql/test/matrix_answers.test.mjs runs both over the same answers.
//
// A rubric in this mode is
//   { mode: 'matrix', steps: [{ latex: '\\begin{bmatrix}…\\end{bmatrix}', marks }],
//     accept: [...], partial?: true }
// The answer is the last line written, read after its last "=", and must
// be one matrix of the key's size. Each entry is compared by value when both
// are numbers (1/2, \frac{1}{2} and 0.5 are one entry) and otherwise as any
// typed answer is. Every entry right earns the item's points; with partial,
// some right earn their share of them, rounded down to the half point, so a
// matrix with an entry wrong never earns full marks.
import { mathAsNumber, normalizeMath, unbracket, closeOf } from './mathNormalize.js';

/** Is a rubric marked as a matrix? */
export function isMatrix(rubric) {
  return rubric?.mode === 'matrix';
}

const ROW = '\u0001';
const MATRIX = /^(?:\[|\(|\\lbrack)?\\begin\{(matrix|pmatrix|bmatrix|Bmatrix|smallmatrix)\}(.*)\\end\{\1\}(?:\]|\)|\\rbrack)?$/s;
const ARRAY = /^(?:\[|\(|\\lbrack)?\\begin\{(array)\}\{[^{}]*\}(.*)\\end\{array\}(?:\]|\)|\\rbrack)?$/s;

/**
 * matrix_cells(): the rows of the matrix a line ends with, each a list of its
 * entries as typed (spaces gone), or null when the answer is not one matrix.
 */
export function matrixCells(text) {
  let t = String(text ?? '').split('−').join('-');
  // What follows the last "=": a label in front is not marked.
  t = t.replace(/^[\s\S]*=/, '');
  // An empty cell, as the keyboard leaves it.
  t = t.split('\\placeholder{}').join('');
  // Rows break at \\ (or \cr), taken out first: the space the keyboard writes
  // after \\ would otherwise read as the LaTeX space "\ ".
  t = t.split('\\\\').join(ROW);
  t = t.replace(/\\cr(?![a-zA-Z])/g, ROW);
  t = t.replace(/\\(left|right)(?![a-zA-Z])/g, '');
  t = t.replace(/\\[,;:!> ]|\\q?quad(?![a-zA-Z])|\s+/g, '');
  const m = MATRIX.exec(t) || ARRAY.exec(t);
  if (!m || m[2].includes('\\begin')) return null;
  const rows = m[2].split(ROW);
  // A \\ at the very end starts no row.
  while (rows.length && rows[rows.length - 1] === '') rows.pop();
  if (rows.length === 0) return null;
  return rows.map(r => r.split('&'));
}

/** matrix_entry_number(): an entry as a number — 6, -6, (-6), 4.5, \frac{9}{2}, 9/2 — or null. */
export function matrixEntryNumber(p) {
  let t = String(p ?? '').trim();
  if (!t) return null;
  if (t[0] === '(' && closeOf(t, 0) === t.length - 1) t = t.slice(1, -1);
  const n = mathAsNumber(t);
  if (n !== null) return n;
  const m = /^(-?)([0-9]+(?:\.[0-9]+)?)\/([0-9]+(?:\.[0-9]+)?)$/.exec(t);
  if (m && Number(m[3]) !== 0) return (m[1] === '-' ? -1 : 1) * Number(m[2]) / Number(m[3]);
  return null;
}

/** matrix_entry_equal(): one entry against the key's. A blank entry is never right. */
export function matrixEntryEqual(typed, key) {
  if (!String(typed ?? '').trim() || !String(key ?? '').trim()) return false;
  const a = matrixEntryNumber(typed), b = matrixEntryNumber(key);
  if (a !== null && b !== null) return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  if ((a === null) !== (b === null)) return false;
  return unbracket(normalizeMath(typed)) === unbracket(normalizeMath(key));
}

/** The forms a matrix item accepts: its key, then its accept list (accepted_answers(), 032). */
function acceptedOf(rubric) {
  const steps = Array.isArray(rubric?.steps) ? rubric.steps : [];
  const all = [steps[steps.length - 1]?.latex, ...(Array.isArray(rubric?.accept) ? rubric.accept : [])]
    .map(v => String(v ?? '')).filter(v => v.trim() !== '');
  return [...new Set(all)];
}

/**
 * mark_matrix(): { marks, of, entriesRight, entries, reason }. `marks` is
 * what the item is worth. The reason counts entries; it never names one or
 * quotes the key.
 */
export function markMatrix(lines, rubric, marks) {
  const of = Math.max(Number(marks) || 0, 0);
  const work = (Array.isArray(lines) ? lines : []).map(l => String(l ?? '')).filter(l => l.trim() !== '');
  if (work.length === 0) return { marks: 0, of, reason: 'Nothing was written.' };
  const typed = matrixCells(work[work.length - 1]);
  if (!typed) {
    return { marks: 0, of, reason: 'Not written as a matrix. Make one with the matrix keys, then type each entry.' };
  }
  const partial = rubric?.partial === true;
  let best = -1, bestRight = 0, bestCells = 0, keyed = false, sized = false;
  for (const acc of acceptedOf(rubric)) {
    const key = matrixCells(acc);
    if (!key) continue;
    keyed = true;
    if (key.length !== typed.length || key.some((row, i) => row.length !== typed[i].length)) continue;
    sized = true;
    let right = 0, cells = 0;
    key.forEach((row, i) => row.forEach((k, j) => {
      cells++;
      if (matrixEntryEqual(typed[i][j], k)) right++;
    }));
    // A share of the points, rounded down to the half point (2·of·right is
    // whole, so the division is as exact as the database's).
    const m = right === cells ? of : partial ? Math.floor((2 * of * right) / cells) / 2 : 0;
    if (m > best || (m === best && right > bestRight)) { best = m; bestRight = right; bestCells = cells; }
  }
  if (!keyed) return { marks: 0, of, reason: 'This question has no matrix in its answer key.' };
  if (!sized) return { marks: 0, of, reason: 'The matrix is not the right size.' };
  return {
    marks: best, of, entriesRight: bestRight, entries: bestCells,
    reason: bestRight === bestCells ? 'Correct answer.' : `${bestRight} of ${bestCells} entries right.`,
  };
}

/** Mark a matrix item as markAnswer() reports. */
export function markMatrixAnswer(lines, rubric) {
  const steps = Array.isArray(rubric?.steps) ? rubric.steps : [];
  const stated = Number(rubric?.marks);
  const total = Number.isFinite(stated) && stated > 0 ? stated : (Number(steps[steps.length - 1]?.marks) || 1);
  const work = (Array.isArray(lines) ? lines : []).map(l => String(l ?? '')).filter(l => l.trim() !== '');
  const m = markMatrix(work, rubric, total);
  const marks = Math.min(m.marks, total);
  return {
    marks, total, correct: marks >= total && total > 0, blank: work.length === 0,
    answer: work[work.length - 1] || '', reason: m.reason,
  };
}
