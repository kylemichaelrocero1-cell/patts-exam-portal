import { createElement } from 'react';

// Bold, italic and underline in a question or a choice, written as
// <b>…</b>, <i>…</i> and <u>…</u> — the same way <br> is a line break.
//
// Only those three tags are read, and only when an opening tag has its
// closing one, so "a<b" in an inequality, or a lone <u>, is shown as typed.
// The text is never handed to the browser as HTML: it is read into a plain
// tree, and React builds each run as an element of its own, so nothing else
// written in a question can become markup. Drawn by src/components/RichText.jsx.

const TAG = /<(\/?)([biu])>/gi;

/** Split into text and tag tokens; every tag starts out unmatched. */
function tokenize(text) {
  const s = String(text ?? '');
  const tokens = [];
  let last = 0;
  for (const m of s.matchAll(TAG)) {
    if (m.index > last) tokens.push({ text: s.slice(last, m.index) });
    tokens.push({ raw: m[0], tag: m[2].toLowerCase(), close: m[1] === '/', pair: false });
    last = m.index + m[0].length;
  }
  if (last < s.length) tokens.push({ text: s.slice(last) });
  return tokens;
}

/**
 * Pair each closing tag with the nearest open one of its kind. Tags left
 * open in between (<b><i>x</b>) and closings with no opening stay unpaired,
 * and an unpaired tag is shown as the characters that were typed.
 */
function pairUp(tokens) {
  const open = [];
  tokens.forEach((t, i) => {
    if (!t.raw) return;
    if (!t.close) { open.push(i); return; }
    const at = open.map(j => tokens[j].tag).lastIndexOf(t.tag);
    if (at < 0) return;
    tokens[open[at]].pair = true;
    t.pair = true;
    open.length = at;
  });
  return tokens;
}

/**
 * The text as a tree: strings, and { tag: 'b' | 'i' | 'u', children } for
 * each formatted run. Text with nothing to format comes back as [text].
 */
export function parseRichText(text) {
  const root = [];
  const stack = [root];
  for (const t of pairUp(tokenize(text))) {
    const here = stack[stack.length - 1];
    const piece = t.raw && !t.pair ? t.raw : t.text;
    if (piece !== undefined) {
      // Neighbouring text, such as an unpaired tag and the words after it,
      // is kept as one string.
      if (typeof here[here.length - 1] === 'string') here[here.length - 1] += piece;
      else here.push(piece);
    } else if (!t.close) {
      const node = { tag: t.tag, children: [] };
      here.push(node);
      stack.push(node.children);
    } else {
      stack.pop();
    }
  }
  return root;
}

const ELEMENT = { b: 'strong', i: 'em', u: 'u' };

/** The text as React children: strings, and <strong>, <em> and <u>. */
export function richTextElements(text) {
  const draw = nodes => nodes.map((n, i) => (typeof n === 'string'
    ? n
    : createElement(ELEMENT[n.tag], { key: i }, ...draw(n.children))));
  return draw(parseRichText(text));
}

/** True when the text has a run of bold, italic or underline in it. */
export function hasRichText(text) {
  return parseRichText(text).some(n => typeof n !== 'string');
}

/**
 * Wrap the selected part of a field's value in a tag, for the B / I / U
 * buttons. Nothing selected inserts an empty pair with the cursor between.
 * Returns the new value and where the selection should be afterwards.
 */
export function wrapSelection(value, start, end, tag) {
  const v = String(value ?? '');
  const a = Math.max(0, Math.min(start ?? v.length, v.length));
  const b = Math.max(a, Math.min(end ?? a, v.length));
  const open = `<${tag}>`, close = `</${tag}>`;
  return {
    value: v.slice(0, a) + open + v.slice(a, b) + close + v.slice(b),
    start: a + open.length,
    end: b + open.length,
  };
}
