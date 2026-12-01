import { richTextElements } from '../lib/richText';

// <b>, <i> and <u> in a question or a choice as bold, italic and underline.
// The text is never read as HTML (see src/lib/richText.js).
export default function RichText({ text }) {
  return <>{richTextElements(text)}</>;
}
