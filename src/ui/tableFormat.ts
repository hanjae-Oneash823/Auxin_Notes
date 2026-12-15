// Pure helpers for chat-table formatting: column alignment and cell tone.

export type ColumnAlign = 'left' | 'center' | 'right';
export type CellTone = 'yes' | 'no' | 'empty' | null;

/** `|:--|:-:|--:|---|` → ['left', 'center', 'right', null]; null = not specified. */
export function delimiterAligns(row: string): (ColumnAlign | null)[] {
  return row
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => {
      const spec = cell.trim();
      const isLeft = spec.startsWith(':');
      const isRight = spec.endsWith(':');
      if (isLeft && isRight) return 'center';
      if (isRight) return 'right';
      return isLeft ? 'left' : null;
    });
}

// Numbers with optional sign, currency, thousands separators, %, short units (ms, x, GB).
const NUMERIC = /^[+\-−~≈]?[$€£¥]?\d[\d,]*(\.\d+)?\s?(%|[a-zA-Zµ]{1,3})?$/;

export function isNumeric(text: string): boolean {
  return NUMERIC.test(text.trim());
}

/** Columns whose body cells are all numbers (blanks and dashes allowed, at least one number). */
export function numericColumns(rows: string[][]): Set<number> {
  const columns = new Set<number>();
  const width = Math.max(0, ...rows.map((row) => row.length));
  for (let column = 0; column < width; column++) {
    const cells = rows.map((row) => row[column] ?? '').filter((cell) => cellTone(cell) !== 'empty');
    if (cells.length > 0 && cells.every(isNumeric)) columns.add(column);
  }
  return columns;
}

const YES = new Set(['✓', '✔', '✅', '✔️', 'yes', 'y', 'true', 'pass', 'passed', 'ok', 'done']);
const NO = new Set(['✗', '✘', '❌', '×', 'no', 'n', 'false', 'fail', 'failed']);
const EMPTY = new Set(['', '-', '—', '–', 'n/a', 'na', 'none']);

/** A cell that is only a yes/no/blank marker gets a styled glyph instead of its text. */
export function cellTone(text: string): CellTone {
  const value = text.trim().toLowerCase();
  if (EMPTY.has(value)) return 'empty';
  if (YES.has(value)) return 'yes';
  if (NO.has(value)) return 'no';
  return null;
}
