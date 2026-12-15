// Runnable check: `node --experimental-strip-types src/rag/searchGrid.check.ts`
import { CELL_COUNT, hitCells, cellPosition, receiptCaption, searchingCaption } from './searchGrid.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`searchGrid check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const cells = hitCells([1, 2, 3, 4, 5, 6, 7, 8]);
equal(new Set(cells).size, 8, 'every hit gets its own cell');
equal(cells.every((cell) => cell !== null && cell >= 0 && cell < CELL_COUNT), true, 'cells stay inside the grid');
equal(hitCells([1, 2, 3]), hitCells([1, 2, 3]), 'stable for the same ids');

const many = hitCells(Array.from({ length: CELL_COUNT + 3 }, (_, i) => i * CELL_COUNT));
equal(new Set(many.filter((cell) => cell !== null)).size, CELL_COUNT, 'colliding ids probe to free cells until full');
equal(many.slice(CELL_COUNT), [null, null, null], 'hits past a full grid get no cell');

equal(cellPosition(9), { x: 6, y: 6 }, 'second row, second column');
equal(searchingCaption(400), 'Searching your vault', 'fast wait');
equal(searchingCaption(2000), 'Still searching', 'slow wait');
equal(receiptCaption(1, 640), '1 source · 0.6 s', 'singular receipt');
equal(receiptCaption(8, 2600), '8 sources · 2.6 s', 'plural receipt');
equal(receiptCaption(8, 600, 3), '3 files · 8 passages · 0.6 s', 'grouped receipt');

console.log('searchGrid check passed');
