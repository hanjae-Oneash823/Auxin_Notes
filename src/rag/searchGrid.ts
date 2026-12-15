// Layout and wording for the vault-search indicator (rag/SearchTrace.tsx): a small
// grid standing for the index, where each hit lights the cell its chunk hashes to.
// See docs/rag/search-animation-plan.md.

export const GRID_COLS = 8;
export const GRID_ROWS = 3;
export const CELL_COUNT = GRID_COLS * GRID_ROWS;
/** Px between cell origins; cells are 4 px, so 2 px gaps. */
export const CELL_PITCH = 6;
export const CELL_SIZE = 4;
/** After this long the caption admits the search is slow. */
export const SLOW_SEARCH_MS = 1500;
/** Knuth's multiplicative hash spreads sequential chunk ids across the grid. */
const HASH_MULTIPLIER = 2654435761n;

/** A distinct cell for each hit id, stable across renders; null once the grid is full. */
export function hitCells(ids: readonly number[]): (number | null)[] {
  const taken = new Set<number>();
  return ids.map((id) => {
    if (taken.size >= CELL_COUNT) return null;
    let cell = Number((BigInt(Math.abs(Math.trunc(id))) * HASH_MULTIPLIER) % BigInt(CELL_COUNT));
    while (taken.has(cell)) cell = (cell + 1) % CELL_COUNT;
    taken.add(cell);
    return cell;
  });
}

export function cellPosition(cell: number): { x: number; y: number } {
  return { x: (cell % GRID_COLS) * CELL_PITCH, y: Math.floor(cell / GRID_COLS) * CELL_PITCH };
}

/** When a cell's turn comes in the waiting wave, in seconds: a diagonal sweep. */
export function waveDelay(cell: number): number {
  return ((cell % GRID_COLS) + Math.floor(cell / GRID_COLS) * 0.7) * 0.1;
}

export function searchingCaption(elapsedMs: number): string {
  return elapsedMs < SLOW_SEARCH_MS ? 'Searching your vault' : 'Still searching';
}

export function receiptCaption(hitCount: number, elapsedMs: number, fileCount = hitCount): string {
  const time = `${(elapsedMs / 1000).toFixed(1)} s`;
  if (fileCount < hitCount) return `${fileCount} ${fileCount === 1 ? 'file' : 'files'} · ${hitCount} passages · ${time}`;
  const sources = `${hitCount} ${hitCount === 1 ? 'source' : 'sources'}`;
  return `${sources} · ${time}`;
}
