// Runnable check for the format toolbar's text edits:
//   node --experimental-strip-types --no-warnings src/editor/formatText.check.ts
import { BLOCK_PREFIX, HEADING_PREFIX, toggleInlineMark, toggleLinePrefix } from './formatText.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`formatText check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const apply = (doc: string, from: number, to: number, mark: string) => {
  const edit = toggleInlineMark(doc, from, to, mark);
  const { from: f, to: t, insert } = edit.changes[0];
  return { text: doc.slice(0, f) + insert + doc.slice(t), selection: edit.selection };
};

equal(apply('a word b', 2, 6, '**'), { text: 'a **word** b', selection: { anchor: 4, head: 8 } }, 'wraps a selection');
equal(apply('a **word** b', 4, 8, '**'), { text: 'a word b', selection: { anchor: 2, head: 6 } }, 'unwraps marks just outside the selection');
equal(apply('a **word** b', 2, 10, '**'), { text: 'a word b', selection: { anchor: 2, head: 6 } }, 'unwraps marks inside the selection');
equal(apply('ab', 1, 1, '`'), { text: 'a``b', selection: { anchor: 2, head: 2 } }, 'empty selection drops the cursor between the marks');
equal(apply('**', 0, 0, '**'), { text: '******', selection: { anchor: 2, head: 2 } }, 'no out-of-range unwrap at the document start');

const bullet = () => '- ';
equal(toggleLinePrefix(['one', '  two'], bullet, BLOCK_PREFIX), ['- one', '  - two'], 'adds a bullet, keeping indentation');
equal(toggleLinePrefix(['- one', '- two'], bullet, BLOCK_PREFIX), ['one', 'two'], 'same prefix twice removes it');
equal(toggleLinePrefix(['- one', '- two'], (i) => `${i + 1}. `, BLOCK_PREFIX), ['1. one', '2. two'], 'bullets become a numbered list');
equal(toggleLinePrefix(['- [ ] task'], bullet, BLOCK_PREFIX), ['- task'], 'task marker is replaced whole, not left half-matched');
equal(toggleLinePrefix(['## title'], () => '# ', HEADING_PREFIX), ['# title'], 'heading levels swap');
equal(toggleLinePrefix(['# title', 'body'], () => '# ', HEADING_PREFIX), ['# title', '# body'], 'mixed lines all get the prefix');

console.log('formatText check ok');
