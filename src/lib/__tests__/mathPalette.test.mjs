// Accepted-answer suggestions. These go straight into a rubric, so a wrong
// suggestion hands out marks for a wrong answer and a malformed one puts
// garbage in the database — both worse than suggesting nothing.
//
//   npm run test:palette

import { fracToSlash, suggestVariants, MATH_PALETTE, FUNCTION_PALETTE, LOGIC_PALETTE, MATRIX_PALETTE, PALETTES, paletteFor } from '../mathPalette.js';
import { normalizeMath } from '../mathNormalize.js';

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log('=== a fraction written as a slash ===');
check('the simple case', fracToSlash('\\frac{x}{y}') === 'x/y');
check('a leading minus stays outside', fracToSlash('-\\frac{x}{y}') === '-x/y');
check('a sum in the numerator gets brackets',
  fracToSlash('\\frac{x+1}{y}') === '(x+1)/y', fracToSlash('\\frac{x+1}{y}'));
check('nested braces are read whole, not cut at the first closing brace',
  fracToSlash('\\frac{x^{2}+1}{y}') === '(x^{2}+1)/y', fracToSlash('\\frac{x^{2}+1}{y}'));
check('a command in the denominator survives',
  fracToSlash('\\frac{2}{\\sqrt{x}}') === '2/\\sqrt{x}', fracToSlash('\\frac{2}{\\sqrt{x}}'));
check('brackets in the denominator are kept',
  fracToSlash('\\frac{1}{(w+1)^2}') === '1/(w+1)^2', fracToSlash('\\frac{1}{(w+1)^2}'));
check('the limit definition converts',
  fracToSlash('\\frac{f(x+h)-f(x)}{h}') === '(f(x+h)-f(x))/h',
  fracToSlash('\\frac{f(x+h)-f(x)}{h}'));
check('something with no fraction is returned unchanged',
  fracToSlash('2x+3') === '2x+3' && fracToSlash('') === '');
check('a minus INSIDE a power does not trigger brackets',
  fracToSlash('\\frac{x^{-1}}{y}') === 'x^{-1}/y', fracToSlash('\\frac{x^{-1}}{y}'));

console.log('\n=== suggestions are never malformed ===');
const BALANCED = v =>
  (v.match(/\{/g) || []).length === (v.match(/\}/g) || []).length &&
  (v.match(/\(/g) || []).length === (v.match(/\)/g) || []).length;
const SAMPLES = [
  "y'=5", "y'=2x+3", "y'=\\frac{1}{x}", "q'(w)=\\frac{1}{(w+1)^2}",
  "f'(u)=3u^2-4u+1", "\\frac{dy}{dx}=-\\frac{x}{y}", "s'(t)=8(2t-1)^3",
  "g'(x)=\\frac{2}{\\sqrt{x}}", 'x=\\frac{1}{2}', "h''(2)=12",
];
for (const a of SAMPLES) {
  const v = suggestVariants(a);
  check(`${a} yields only balanced strings`, v.every(BALANCED), JSON.stringify(v.filter(x => !BALANCED(x))));
}
check('the denominator bug is gone — a + inside braces is not a term boundary',
  !suggestVariants("q'(w)=\\frac{1}{(w+1)^2}").some(v => v.includes('1)^2}+')),
  JSON.stringify(suggestVariants("q'(w)=\\frac{1}{(w+1)^2}")));

console.log('\n=== and they say the right thing ===');
check('a subject is offered with and without',
  suggestVariants("y'=5").includes('5'));
check('Leibniz for Lagrange', suggestVariants("y'=5").includes('\\frac{dy}{dx}=5'));
check('1/x for x^{-1}', suggestVariants("y'=x^{-1}").includes("y'=\\frac{1}{x}"));
check('and the slash form of a fraction',
  suggestVariants("y'=\\frac{1}{x}").includes('1/x'));
check('a two-term sum may be written the other way round',
  suggestVariants("y'=2x+3").includes('3+2x'));
check('a three-term sum is left alone rather than half-swapped',
  !suggestVariants("y'=x^2+2x+1").some(v => v.split('+').length !== 3),
  JSON.stringify(suggestVariants("y'=x^2+2x+1")));
check('a fraction of integers offers its decimal',
  suggestVariants('x=\\frac{1}{2}').includes('x=0.5'));
check('nothing is suggested for nothing', eq(suggestVariants(''), []) && eq(suggestVariants(null), []));
check('the answer itself is never suggested back',
  !suggestVariants("y'=5").includes("y'=5"));

console.log('\n=== the palette is still sane ===');
check('every entry has a label, an insertion and a title',
  MATH_PALETTE.every(s => s.label && s.insert && s.title));
check('it offers a limit, a fraction and a prime',
  MATH_PALETTE.some(s => s.label.includes('lim'))
  && MATH_PALETTE.some(s => s.label.includes('frac'))
  && MATH_PALETTE.some(s => s.title.toLowerCase().includes('prime')));

console.log('\n=== the logic strip ===');
check('every entry has a label, an insertion and a title',
  LOGIC_PALETTE.every(s => s.label && s.insert && s.title));
check('titles are unique in each strip, and across all four (the editor shows them all, keyed by title)',
  new Set([...MATH_PALETTE, ...FUNCTION_PALETTE, ...LOGIC_PALETTE, ...MATRIX_PALETTE].map(s => s.title)).size
    === MATH_PALETTE.length + FUNCTION_PALETTE.length + LOGIC_PALETTE.length + MATRIX_PALETTE.length);
check('it offers and, or, not, if-then and iff',
  ['\\land', '\\lor', '\\sim', '\\to', '\\leftrightarrow'].every(c => LOGIC_PALETTE.some(s => s.insert.trim() === c.replace('\\\\', '\\'))));
check('all four strips are offered', eq(Object.keys(PALETTES), ['calculus', 'functions', 'logic', 'matrix']));

console.log('\n=== the matrix strip ===');
check('every entry has a label, a title and an insertion or a command (never both)',
  MATRIX_PALETTE.every(s => s.label && s.title && (!!s.insert !== !!s.command)));
check('the sizes come first, each an empty bracketed matrix with a slot in every entry',
  MATRIX_PALETTE.filter(s => s.insert).every(s => /^\\begin\{bmatrix\}.*\\end\{bmatrix\}$/.test(s.insert) && !s.insert.includes('#0')));
check('a question that mentions a matrix still opens on Calculus — only a matrix item opens on Matrix',
  paletteFor('Find the matrix A + B.') === 'calculus');

console.log('\n=== the functions strip ===');
check('every entry has a label, an insertion and a title',
  FUNCTION_PALETTE.every(s => s.label && s.insert && s.title));
check('it offers all six hyperbolic functions and e',
  ['sinh', 'cosh', 'tanh', 'sech', 'csch', 'coth'].every(n => FUNCTION_PALETTE.some(s => s.insert.includes(n)))
  && FUNCTION_PALETTE.some(s => s.insert.startsWith('e^')));
// What a button writes must read as the function the marker knows (sql/081).
const filled = s => s.insert.replace('#0', 'x').replace('#?', '2');
check('sech and csch from the strip read as the marker reads any other spelling',
  normalizeMath(filled(FUNCTION_PALETTE.find(s => s.title === 'Hyperbolic secant'))) === normalizeMath('\\operatorname{\\mathrm{sech}}(x)')
  && normalizeMath(filled(FUNCTION_PALETTE.find(s => s.title === 'Hyperbolic cosecant'))) === normalizeMath('cs\\operatorname{\\mathrm{ch}}(x)'));

console.log('\n=== which strip a question opens on ===');
const logicQs = [
  'Evaluate: "2 < 5 and 7 is an even number." Use the ∧ ∨ ~ → ↔ buttons.',
  'Write in symbols. Use ∧ for and.',
  'Simplify \\neg(p \\land q).',
  'Which is equivalent to p ↔ q?',
];
const calcQs = [
  'Differentiate with respect to x.',
  'Evaluate the limit.',
  'Find the slope of the tangent line → at x = 2.',   // a lone arrow is not logic
  'If y is a function of x, write the derivative.',
  '', null,
];
for (const t of logicQs) check(`logic: ${t}`, paletteFor(t) === 'logic');
for (const t of calcQs) check(`calculus: ${String(t)}`, paletteFor(t) === 'calculus');
check('\\leftarrow is not \\land-family', paletteFor('\\leftarrow') === 'calculus');
check('a hyperbolic given opens on Functions', paletteFor('Differentiate.', 'y=2\\sinh(5x)') === 'functions'
  && paletteFor('Find the derivative of the hyperbolic secant.') === 'functions'
  && paletteFor('Differentiate.', 'y=\\operatorname{sech}(x)') === 'functions');
check('a trig or exponential given stays on Calculus', paletteFor('Differentiate.', 'y=\\sin(5x)') === 'calculus'
  && paletteFor('Differentiate.', 'y=e^{2x}') === 'calculus' && paletteFor('Differentiate.', null) === 'calculus');
check('a logic question is logic, whatever the given', paletteFor('Simplify p ∧ q.', 'y=\\sinh(x)') === 'logic');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
