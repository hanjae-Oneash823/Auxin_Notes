// Runnable check: `node --experimental-strip-types src/editor/extensions/tableOps.check.ts`
import { cellAtPos } from './tableOps.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`tableOps check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

// "| a | b |\n| --- | --- |\n| c |  |" — header cells at 2,6; body at 26 and an empty cell at 30; padding at -1.
const rows = [[{ from: 2 }, { from: 6 }], [{ from: 26 }, { from: 30 }, { from: -1 }]];
equal(cellAtPos(rows, 0), { r: 0, c: 0 }, 'table start enters the first header cell');
equal(cellAtPos(rows, 7), { r: 0, c: 1 }, 'caret inside a cell picks that cell');
equal(cellAtPos(rows, 15), { r: 0, c: 1 }, 'alignment row maps to the last header cell');
equal(cellAtPos(rows, 32), { r: 1, c: 1 }, 'table end enters the last real cell, not padding');
console.log('tableOps check passed');
