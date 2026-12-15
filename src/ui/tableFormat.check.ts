// Runnable check: `node --experimental-strip-types src/ui/tableFormat.check.ts`
import { cellTone, delimiterAligns, isNumeric, numericColumns } from './tableFormat.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`tableFormat check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

equal(delimiterAligns('|:--|:-:|--:|---|'), ['left', 'center', 'right', null], 'aligns from delimiter');
equal(delimiterAligns(':--- | ---:'), ['left', 'right'], 'aligns without outer pipes');
equal(['12', '-3.5', '1,024', '$40', '87%', '120 ms', '3x'].every(isNumeric), true, 'numbers');
equal(['v1.2', 'abc', '12 apples', '2024-01-01'].some(isNumeric), false, 'not numbers');
equal([...numericColumns([['a', '1', 'x'], ['b', '—', '2'], ['c', '3', 'y']])], [1], 'numeric column skips blanks');
equal([...numericColumns([['a', '—']])], [], 'all-blank column is not numeric');
equal([cellTone('✅'), cellTone('No'), cellTone(' — '), cellTone('maybe')], ['yes', 'no', 'empty', null], 'tones');

console.log('tableFormat check passed');
