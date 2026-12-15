// Line diff for showing an agent's edits. Pure, for `lineDiff.check.ts`.

export interface DiffLine {
  kind: 'same' | 'add' | 'remove';
  text: string;
}

/** Above this many cells the LCS table is too costly; show remove-all/add-all. */
const MAX_LCS_CELLS = 250_000;

/** Longest-common-subsequence line diff of `before` → `after`. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before ? before.split('\n') : [];
  const b = after ? after.split('\n') : [];
  if (a.length * b.length > MAX_LCS_CELLS) {
    return [...a.map((text): DiffLine => ({ kind: 'remove', text })), ...b.map((text): DiffLine => ({ kind: 'add', text }))];
  }
  // lengths[i][j] = LCS length of a[i:] and b[j:].
  const lengths = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lengths[i][j] = a[i] === b[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push({ kind: 'same', text: a[i] });
      i++;
      j++;
    } else if (i < a.length && (j === b.length || lengths[i + 1][j] >= lengths[i][j + 1])) {
      // Ties go to removal so a changed line reads `- old` then `+ new`.
      lines.push({ kind: 'remove', text: a[i++] });
    } else {
      lines.push({ kind: 'add', text: b[j++] });
    }
  }
  return lines;
}
