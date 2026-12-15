// Runnable check: `node --experimental-strip-types src/ui/richInline.check.ts`
import { GFM, parser } from '@lezer/markdown';
import { ColorText, Highlight, colorTextParts } from './richInline.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`richInline check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const markdown = parser.configure([GFM, Highlight, ColorText]);
function names(source: string): string[] {
  const found: string[] = [];
  markdown.parse(source).iterate({ enter: (node) => void found.push(node.name) });
  return found;
}

equal(names('a ==b **c**== d').filter((n) => n === 'Highlight' || n === 'StrongEmphasis'), ['Highlight', 'StrongEmphasis'], 'highlight holds bold');
equal(names('a == b == c').includes('Highlight'), false, 'spaced == is not a highlight');
equal(names('x === y').includes('Highlight'), false, 'triple = is not a highlight');
equal(names('**{green|done}** now').filter((n) => n === 'ColorText' || n === 'StrongEmphasis'), ['StrongEmphasis', 'ColorText'], 'color inside bold');
equal(names('{pink|nope} {red|}').includes('ColorText'), false, 'unknown color or empty text is plain');
equal(colorTextParts('{blue|a b}'), { color: 'var(--accent-link)', text: 'a b' }, 'parts');
console.log('richInline check passed');
