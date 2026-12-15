/**
 * Highlights in log entries are stored as `==text==` (Obsidian's syntax, yellow) or `=={red}text==` for the
 * other colours, so they survive as plain markdown. A selection on the rendered entry is mapped back to the
 * source by its text and which occurrence it is: rendering drops markup (`[[…]]`, `==`) but never reorders
 * text, so the n-th match on screen is the n-th in source.
 */

export type HighlightColor = 'yellow' | 'red' | 'green' | 'blue';

/** Picker order, with what each colour means. Yellow is the default and needs no tag. */
export const HIGHLIGHT_COLORS: readonly { color: HighlightColor; meaning: string }[] = [
  { color: 'yellow', meaning: 'emphasize' },
  { color: 'red', meaning: 'issue / risk' },
  { color: 'green', meaning: 'positive result' },
  { color: 'blue', meaning: 'idea' },
];

/** Splits text into plain and highlighted runs; odd indexes are `==…==` runs. */
export const HIGHLIGHT_SPLIT = /(==[^=\n]+==)/;

const TAGGED_RUN = /^==\{(red|green|blue)\}([\s\S]*)==$/;

/** Reads a `==…==` run from HIGHLIGHT_SPLIT into its colour and visible text. */
export function parseHighlight(run: string): { color: HighlightColor; inner: string } {
  const tagged = run.match(TAGGED_RUN);
  return tagged ? { color: tagged[1] as HighlightColor, inner: tagged[2] } : { color: 'yellow', inner: run.slice(2, -2) };
}

const markup = (inner: string, color: HighlightColor) => `==${color === 'yellow' ? '' : `{${color}}`}${inner}==`;

/** Index of the `occurrence`-th (0-based) match of `needle` in `haystack`, or -1. */
function nthIndexOf(haystack: string, needle: string, occurrence: number): number {
  let index = -1;
  for (let seen = 0; seen <= occurrence; seen += 1) {
    index = haystack.indexOf(needle, index + 1);
    if (index === -1) return -1;
  }
  return index;
}

/** How many times `needle` appears in `text` (non-overlapping). */
export function countOccurrences(text: string, needle: string): number {
  return needle ? text.split(needle).length - 1 : 0;
}

/**
 * Wraps the `occurrence`-th match of `selected` in a `color` highlight; a selection over several lines is
 * highlighted line by line. Returns null when the text can't be found as-is in the source (e.g. it spans a link).
 */
export function addHighlight(source: string, selected: string, occurrence: number, color: HighlightColor): string | null {
  const target = selected.trim();
  if (!target) return null;
  const at = nthIndexOf(source, target, occurrence);
  if (at === -1) return null;
  const wrapped = target.split('\n').map((line) => {
    const [, lead, text, trail] = line.match(/^(\s*)(.*?)(\s*)$/) ?? ['', '', line, ''];
    return text ? `${lead}${markup(text, color)}${trail}` : line;
  }).join('\n');
  return `${source.slice(0, at)}${wrapped}${source.slice(at + target.length)}`;
}

/** Recolours the `occurrence`-th `color` highlight of `inner`, or unwraps it when `to` is null. Null when it isn't there. */
export function changeHighlight(source: string, inner: string, color: HighlightColor, occurrence: number, to: HighlightColor | null): string | null {
  const marked = markup(inner, color);
  const at = nthIndexOf(source, marked, occurrence);
  if (at === -1) return null;
  return `${source.slice(0, at)}${to ? markup(inner, to) : inner}${source.slice(at + marked.length)}`;
}
