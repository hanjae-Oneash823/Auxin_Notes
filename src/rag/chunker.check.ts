// Runnable check: `node --experimental-strip-types src/rag/chunker.check.ts`
import { chunkCanvas, chunkMarkdown, chunkPages, splitText } from './chunker.ts';
import type { CanvasDocument } from '../vault/canvasTypes.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`chunker check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

// splitText: short text is one piece, empty text none.
equal(splitText('  hello  '), ['hello'], 'short text stays whole');
equal(splitText('   '), [], 'blank text yields nothing');

// Long text: every piece fits, the pieces cover the text, and neighbours overlap.
const words = Array.from({ length: 400 }, (_, i) => `word${i}`).join(' ');
const pieces = splitText(words, 200, 40);
equal(pieces.every((piece) => piece.length <= 200), true, 'pieces respect the max');
equal(pieces[0].startsWith('word0 '), true, 'first piece starts at the start');
equal(pieces[pieces.length - 1].endsWith('word399'), true, 'last piece reaches the end');
const firstTail = pieces[0].split(' ').pop() ?? '';
equal(pieces[1].includes(firstTail), true, 'next piece repeats the previous tail');
equal(pieces.every((piece) => /^word\d+/.test(piece)), true, 'no piece starts mid-word');

// Korean text with no spaces still splits (hard cut) and terminates.
const korean = '식물호르몬옥신'.repeat(300);
equal(splitText(korean, 500, 50).every((piece) => piece.length <= 500), true, 'unspaced Korean splits');

// Markdown: heading paths, nesting, and headings inside code fences ignored.
const note = [
  'Intro line.',
  '# Auxin',
  'Moves to the shaded side.',
  '## 굴광성',
  '빛 반대쪽으로 이동한다.',
  '```',
  '# not a heading',
  '```',
  '# Empty',
  '# Cytokinin',
  'Cell division.',
].join('\n');
equal(
  chunkMarkdown('Plants', note).map((chunk) => chunk.locator),
  ['', 'Auxin', 'Auxin › 굴광성', 'Cytokinin'],
  'one chunk per non-empty section with its heading path',
);
equal(
  chunkMarkdown('Plants', note)[2].text,
  'Plants › Auxin › 굴광성\n\n빛 반대쪽으로 이동한다.\n```\n# not a heading\n```',
  'chunk text carries title and heading path; fenced # stays body text',
);

// PDFs: one locator per page, blank pages skipped.
equal(
  chunkPages('Paper', ['Abstract text', '  ', 'Results']).map((chunk) => [chunk.locator, chunk.text]),
  [
    ['p.1', 'Paper › p.1\n\nAbstract text'],
    ['p.3', 'Paper › p.3\n\nResults'],
  ],
  'pdf pages keep their page numbers',
);

// Canvases: text cards and labelled groups; file cards contribute nothing.
const canvas: CanvasDocument = {
  version: 1,
  cards: [
    { id: 'a', x: 0, y: 0, w: 1, h: 1, content: { type: 'inline', title: 'Light', body: 'Phototropism' } },
    { id: 'b', x: 0, y: 0, w: 1, h: 1, content: { type: 'note', path: 'notes/auxin.md' } },
    { id: 'c', x: 0, y: 0, w: 1, h: 1, content: { type: 'sticky', text: '확인 필요' } },
  ],
  groups: [{ id: 'g', label: 'Hormones', cardIds: ['a', 'b', 'c'] }],
  arrows: [],
};
equal(
  chunkCanvas('Board', canvas).map((chunk) => [chunk.locator, chunk.text]),
  [
    ['card:a', 'Board\n\nLight\nPhototropism'],
    ['card:c', 'Board\n\n확인 필요'],
    ['group:g', 'Board › Hormones\n\nHormones\nLight, 확인 필요'],
  ],
  'canvas cards and groups become chunks',
);

console.log('chunker check passed');
