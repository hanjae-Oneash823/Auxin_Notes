const FENCE = /^\s*(```|~~~)/;

/** Where each finished top-level block of `text` ends (an offset to slice to).
 *  A block ends at a blank line outside a code fence; the last block counts only
 *  when `isComplete`, so a paragraph still streaming in stays hidden. */
export function blockEnds(text: string, isComplete: boolean): number[] {
  const ends: number[] = [];
  let isInFence = false;
  let hasContent = false;
  let offset = 0;
  for (const line of text.split('\n')) {
    if (FENCE.test(line)) isInFence = !isInFence;
    if (!isInFence && line.trim() === '') {
      if (hasContent) ends.push(offset);
      hasContent = false;
    } else {
      hasContent = true;
    }
    offset += line.length + 1;
  }
  if (isComplete && hasContent) ends.push(text.length);
  return ends;
}
