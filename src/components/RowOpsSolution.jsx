import { useMemo, useState } from 'react';
import MathField, { MathStatic } from './MathField.jsx';
import { MATRIX_PALETTE, ROWOPS_PALETTE, insertIntoFocusedField, runInFocusedField } from '../lib/mathPalette.js';
import { matrixCells } from '../lib/matrixAnswer.js';
import { parseRowOps, rowOpsTex, rowOpsLayout, rowOpsLines, cellsTex, isSystemStart } from '../lib/rowOperations.js';

// A matrix row-reduced step by step (work_mode 'rowops', sql/182): each step
// is a row operation and the matrix it gives, and last the inverse — or, for
// a system [A | B] (sql/186), the column of unknowns.
//
// The Given holds the start, [A | I]. A new step starts as a copy of the
// matrix above it, so a student changes only the row the operation changes,
// as on paper. Under each row operation the screen says how it was read —
// "R₂ ← R₂ − 2R₁" — or that it could not be read, so a spelling the marker
// would not take is caught while there is time to fix it. Whether a step is
// RIGHT is never shown here: that is worked out in the database at submit.
//
// Stored as { lines: [op, matrix, op, matrix, …, "A^{-1}=" + matrix] }, blanks
// kept while the paper is open (they are dropped when it is saved, and
// rowOpsLayout reads either back).

const PALETTES = {
  rowops: { name: 'Row operations', symbols: ROWOPS_PALETTE },
  matrix: { name: 'Matrix', symbols: MATRIX_PALETTE },
};

let keyCounter = 0;
const nextKey = () => `rs-${keyCounter++}`;

export default function RowOpsSolution({ question, value, onChange, readOnly = false, showPalette = true }) {
  const given = question?.work_given || '';
  const marks = Number(question?.marks) || 1;
  const start = useMemo(() => matrixCells(given), [given]);
  const n = start?.length || 0;
  const m = start?.[0]?.length || 0;
  // [A | B], one column more than A: a system, answered by its unknowns.
  const system = isSystemStart(n, m);
  // The names in "[A | I] =" or "[A | B] =" in the Given.
  const names = /([A-Z])\s*\\mid\s*([A-Z])/.exec(given);
  const name = names?.[1] || 'A';
  const startName = `[${name} | ${names?.[2] || (system ? 'B' : 'I')}]`;
  const unknowns = system
    ? (n <= 4 ? ['x', 'y', 'z', 'w'].slice(0, n) : Array.from({ length: n }, (_, i) => `x_{${i + 1}}`))
    : [];
  // Stored before the answer, so the marker reads the matrix after it.
  const label = system ? 'X=' : `${name}^{-1}=`;
  const answerTex = system ? `X=\\begin{bmatrix}${unknowns.join('\\\\ ')}\\end{bmatrix}` : `${name}^{-1}`;
  const answerWords = system ? `X, the column of ${unknowns.join(', ')}` : `${name} inverse`;

  const { steps, answer } = useMemo(
    () => rowOpsLayout(Array.isArray(value?.lines) ? value.lines : [], m, n), [value, m, n]);
  const answerField = answer.replace(/^[\s\S]*=/, '');

  const [palette, setPalette] = useState('rowops');
  // Stable keys, so removing step 2 does not hand step 3's fields step 2's
  // caret and contents for a render.
  const [keys, setKeys] = useState(() => steps.map(() => nextKey()));
  const keyAt = i => (keys.length === steps.length ? keys[i] : `pos-${i}`);
  const [focusReq, setFocusReq] = useState({ i: null, what: null, n: 0 });
  const focus = (i, what) => setFocusReq(f => ({ i, what, n: f.n + 1 }));

  const write = (nextSteps, nextAnswer = answerField) => onChange?.({
    ...(value || {}),
    lines: rowOpsLines(nextSteps, String(nextAnswer || '').trim() ? `${label}${nextAnswer}` : ''),
  });
  const setStep = (i, patch) => write(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const addStep = () => {
    const last = steps[steps.length - 1];
    const copy = last && matrixCells(last.mat) ? last.mat : start ? cellsTex(start) : '';
    setKeys(k => [...(k.length === steps.length ? k : steps.map(() => nextKey())), nextKey()]);
    write([...steps, { op: '', mat: copy }]);
    focus(steps.length, 'op');
  };
  const removeStep = i => {
    setKeys(k => (k.length === steps.length ? k : steps.map(() => nextKey())).filter((_, j) => j !== i));
    write(steps.filter((_, j) => j !== i));
  };

  if (!start) {
    return (
      <div className="worked-solution">
        <p className="ws-hint" style={{ marginLeft: 0 }}>This question has no starting matrix. Tell your instructor.</p>
      </div>
    );
  }

  return (
    <div className="worked-solution ws-rowops">
      <div className="ws-given">
        <span className="ws-given-label">Start</span>
        <MathStatic latex={given} ariaLabel="The matrix to start from" />
      </div>

      <span className="ws-answer-label">Your solution: each step is a row operation, then the matrix it gives</span>
      {steps.length > 0 && (
        <ol className="ws-rowops-steps">
          {steps.map((st, i) => {
            const ops = parseRowOps(st.op);
            const typedOp = String(st.op || '').trim() !== '';
            return (
              <li key={keyAt(i)} className="ws-rowops-step">
                <div className="ws-rowops-head">
                  <span className="ws-rowops-no">Step {i + 1}</span>
                  {!readOnly && (
                    <button type="button" className="ws-remove" onClick={() => removeStep(i)}
                      aria-label={`Remove step ${i + 1}`} title="Remove this step">×</button>
                  )}
                </div>
                <span className="ws-rowops-label">Row operation</span>
                <MathField
                  value={st.op}
                  onChange={v => setStep(i, { op: v })}
                  onEnter={() => focus(i, 'mat')}
                  readOnly={readOnly}
                  keyboard="rowops"
                  focus={focusReq.i === i && focusReq.what === 'op' ? focusReq.n : 0}
                  ariaLabel={`Row operation for step ${i + 1}`}
                  placeholder="e.g. R₂ ← R₂ − 2R₁"
                />
                <div className="ws-rowops-read" aria-live="polite">
                  {!typedOp ? null : ops && ops.length ? (
                    <><span className="ws-rowops-read-label">Read as</span> <MathStatic latex={rowOpsTex(ops)} ariaLabel="How the row operation was read" /></>
                  ) : (
                    <span className="ws-rowops-bad">
                      Not readable as a row operation yet. Write it like <span className="ws-nowrap">R₂ ← R₂ − 2R₁</span>,{' '}
                      <span className="ws-nowrap">R₃ ← −R₃</span> or <span className="ws-nowrap">R₁ ↔ R₃</span>,
                      with a comma between two.
                    </span>
                  )}
                </div>
                <span className="ws-rowops-label">Matrix after it</span>
                <MathField
                  value={st.mat}
                  onChange={v => setStep(i, { mat: v })}
                  readOnly={readOnly}
                  keyboard="matrix"
                  focus={focusReq.i === i && focusReq.what === 'mat' ? focusReq.n : 0}
                  ariaLabel={`Matrix after step ${i + 1}`}
                  placeholder={`The ${n} × ${m} matrix…`}
                />
              </li>
            );
          })}
        </ol>
      )}
      {!readOnly && (
        <div className="ws-actions">
          <button type="button" className="ws-add" onClick={addStep}>
            {steps.length ? `+ Step ${steps.length + 1}` : '+ Step 1'}
          </button>
          <span className="ws-count">
            {steps.length
              ? `${steps.length} step${steps.length === 1 ? '' : 's'} · a new step copies the matrix above it`
              : `Step 1 starts as a copy of ${startName}`}
          </span>
        </div>
      )}

      <span className="ws-answer-label" style={{ marginTop: 16 }}>
        Your answer: <MathStatic latex={answerTex} ariaLabel={answerWords} /> =
      </span>
      <div className="ws-answer">
        <MathField
          value={answerField}
          onChange={v => write(steps, v)}
          readOnly={readOnly}
          keyboard="matrix"
          ariaLabel={`Your answer, ${answerWords}`}
          placeholder={`Pick ${n} × ${system ? 1 : n} from the Matrix buttons…`}
        />
      </div>

      {!readOnly && showPalette && (
        <>
          <div className="ws-palette-tabs" role="tablist" aria-label="Symbol set">
            {Object.entries(PALETTES).map(([id, p]) => (
              <button key={id} type="button" role="tab" aria-selected={palette === id}
                className={`ws-palette-tab${palette === id ? ' is-active' : ''}`}
                onMouseDown={e => e.preventDefault()} onClick={() => setPalette(id)}>
                {p.name}
              </button>
            ))}
          </div>
          <div className="ws-palette" role="toolbar" aria-label={`${PALETTES[palette].name} symbols`}>
            {PALETTES[palette].symbols.map(sym => (
              <button key={sym.title} type="button" className={`ws-sym${sym.wide ? ' ws-sym-wide' : ''}`}
                title={sym.title} aria-label={sym.title}
                onPointerDown={e => e.preventDefault()}
                onClick={() => (sym.command ? runInFocusedField(sym.command) : insertIntoFocusedField(sym.insert))}>
                <MathStatic latex={sym.label} ariaLabel={sym.title} />
              </button>
            ))}
          </div>
        </>
      )}

      <p className="ws-hint">
        Tap <strong>+ Step</strong>, type the row operation — <strong>R₂ ← R₂ − 2R₁</strong> adds −2 times
        row 1 to row 2, <strong>R₃ ← −R₃</strong> changes a row's sign, <strong>R₁ ↔ R₃</strong> swaps two
        rows — then change the matrix below it to what that operation gives. The new step starts as a copy
        of the matrix above, so change only the row that changes, every entry of it, both sides of the bar.
        On a phone, R₁ R₂ R₃ and the arrows are on the <strong>R</strong> tab of the maths keyboard.
      </p>
      <p className="ws-hint">
        {system
          ? <>Keep going until the left side is in row echelon form — every entry below the main diagonal 0 —
            then back-substitute, and type {unknowns.join(', ')} as a column ({n} × 1), {unknowns[0]} at the top, in
            the answer box. This question is worth{' '}</>
          : <>Keep going until the left side is I, then type {name}⁻¹ in the answer box. This question is worth{' '}</>}
        <strong>{marks} point{marks === 1 ? '' : 's'}</strong>, most of them for the steps. Each step is
        checked from your own matrix before it, so any correct order of row operations counts and a slip
        costs only the step it is in.
      </p>
    </div>
  );
}
