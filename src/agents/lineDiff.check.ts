// Runnable check: `node --experimental-strip-types src/agents/lineDiff.check.ts`
import { lineDiff } from './lineDiff.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`lineDiff check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const marks = (before: string, after: string) =>
  lineDiff(before, after).map((line) => `${{ same: ' ', add: '+', remove: '-' }[line.kind]}${line.text}`);

equal(marks('a\nb\nc', 'a\nB\nc'), [' a', '-b', '+B', ' c'], 'changed middle line');
equal(marks('', 'new\nfile'), ['+new', '+file'], 'new file is all additions');
equal(marks('gone', ''), ['-gone'], 'deleted text is all removals');
equal(marks('x\ny', 'x\ny\nz'), [' x', ' y', '+z'], 'appended line');

console.log('lineDiff check passed');
