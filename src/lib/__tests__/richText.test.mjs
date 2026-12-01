// Bold, italic and underline in a question or a choice (src/lib/richText.js).
//
//   npm run test:rich-text
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseRichText, richTextElements, hasRichText, wrapSelection } from '../richText.js';
import { withLineBreaks } from '../questionCsv.js';

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { ok ? (pass++, console.log(`  PASS  ${name}`)) : (fail++, console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`)); };
const html = text => renderToStaticMarkup(createElement(Fragment, null, ...richTextElements(text)));
const same = (text, want) => { const got = html(text); return [got === want, `got ${got}`]; };

console.log('\n=== the three tags ===');
check('bold', ...same('Which is the <b>largest</b>?', 'Which is the <strong>largest</strong>?'));
check('italic', ...same('Solve for <i>x</i>.', 'Solve for <em>x</em>.'));
check('underline', ...same('The <u>a</u> in area', 'The <u>a</u> in area'));
check('one letter inside a word', ...same('ca<b>t</b>', 'ca<strong>t</strong>'));
check('capitals work too', ...same('<B>NOT</B> true', '<strong>NOT</strong> true'));
check('nested', ...same('<b><i>both</i></b>', '<strong><em>both</em></strong>'));
check('several runs', ...same('<b>a</b>, <i>b</i> and <u>c</u>', '<strong>a</strong>, <em>b</em> and <u>c</u>'));
check('plain text is left alone', JSON.stringify(parseRichText('No tags here.')) === '["No tags here."]');
check('empty and missing text draw nothing', html('') === '' && html(null) === '' && html(undefined) === '');

console.log('\n=== what is shown as typed ===');
check('a lone opening tag', ...same('a <b> b', 'a &lt;b&gt; b'));
check('a lone closing tag', ...same('a </u> b', 'a &lt;/u&gt; b'));
check('an inequality: a<b and b>c', ...same('Is a<b>c always true?', 'Is a&lt;b&gt;c always true?'));
check('x < y with spaces', ...same('If x < y and <i>y</i> > 0', 'If x &lt; y and <em>y</em> &gt; 0'));
check('crossed tags: the inner one left open is shown as typed',
  ...same('<b><i>x</b>', '<strong>&lt;i&gt;x</strong>'));
check('a closing with no opening of its kind', ...same('<b>x</i></b>', '<strong>x&lt;/i&gt;</strong>'));
check('tags other than b, i and u are text', ...same('<s>no</s> <em>no</em> <strong>no</strong>',
  '&lt;s&gt;no&lt;/s&gt; &lt;em&gt;no&lt;/em&gt; &lt;strong&gt;no&lt;/strong&gt;'));

console.log('\n=== never read as HTML ===');
check('a script tag is text', ...same('<script>alert(1)</script>', '&lt;script&gt;alert(1)&lt;/script&gt;'));
check('a tag with attributes is not a tag', ...same('<b onclick="x()">hi</b>', '&lt;b onclick=&quot;x()&quot;&gt;hi&lt;/b&gt;'));
check('an image inside bold stays text', ...same('<b><img src=x onerror=alert(1)></b>',
  '<strong>&lt;img src=x onerror=alert(1)&gt;</strong>'));
check('an entity is shown as typed', ...same('<b>&amp;</b>', '<strong>&amp;amp;</strong>'));

console.log('\n=== with line breaks ===');
const lines = withLineBreaks('Line <b>one</b><br>Line <i>two</i>');
check('<br> still breaks the line, the tags still format', ...same(lines, 'Line <strong>one</strong>\nLine <em>two</em>'));
check('bold across a line break', ...same(withLineBreaks('<b>one<br>two</b>'), '<strong>one\ntwo</strong>'));

console.log('\n=== hasRichText (whether the editor shows a preview) ===');
check('true with a pair', hasRichText('the <u>x</u>'));
check('false without one', !hasRichText('a<b>c') && !hasRichText('plain') && !hasRichText(''));

console.log('\n=== the B / I / U buttons ===');
let w = wrapSelection('Solve for x.', 10, 11, 'i');
check('wraps what is selected', w.value === 'Solve for <i>x</i>.', w.value);
check('and selects the same letters again', w.value.slice(w.start, w.end) === 'x', `${w.start}-${w.end}`);
w = wrapSelection('abc', 1, 1, 'b');
check('nothing selected: an empty pair, cursor inside', w.value === 'a<b></b>bc' && w.start === 4 && w.end === 4, JSON.stringify(w));
w = wrapSelection('abc', undefined, undefined, 'u');
check('no field to read: the pair goes at the end', w.value === 'abc<u></u>' && w.start === 6, JSON.stringify(w));
w = wrapSelection('abc', 5, 9, 'b');
check('a selection past the end is clamped', w.value === 'abc<b></b>', w.value);
w = wrapSelection('', 0, 0, 'b');
check('an empty field', w.value === '<b></b>' && w.start === 3);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
