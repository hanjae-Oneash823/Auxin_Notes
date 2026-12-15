// Inline syntax beyond GFM for chat replies (the TL;DR box asks for it, agents/tldr.ts):
// `==highlight==` (may hold other formatting) and `{green|colored text}` (plain text only).
import type { MarkdownConfig } from '@lezer/markdown';

const EQUALS = 61; // '='
const OPEN_BRACE = 123; // '{'
const SPACE_OR_EDGE = /\s|^$/;

export const TEXT_COLORS: Record<string, string> = {
  red: 'var(--accent-link-broken)',
  orange: 'var(--accent-trash)',
  yellow: 'var(--accent-warning)',
  green: 'var(--accent-tag)',
  blue: 'var(--accent-link)',
  purple: 'var(--accent-lab)',
};

const COLOR_SPAN = new RegExp(`^\\{(${Object.keys(TEXT_COLORS).join('|')})\\|([^{}\\n]+)\\}`);

const HighlightDelimiter = { resolve: 'Highlight', mark: 'HighlightMark' };

/** `==text==`, delimited like GFM's `~~strikethrough~~`. */
export const Highlight: MarkdownConfig = {
  defineNodes: ['Highlight', 'HighlightMark'],
  parseInline: [
    {
      name: 'Highlight',
      after: 'Emphasis',
      parse(cx, next, pos) {
        if (next !== EQUALS || cx.char(pos + 1) !== EQUALS || cx.char(pos + 2) === EQUALS) return -1;
        const canOpen = !SPACE_OR_EDGE.test(cx.slice(pos + 2, pos + 3));
        const canClose = !SPACE_OR_EDGE.test(cx.slice(pos - 1, pos));
        return cx.addDelimiter(HighlightDelimiter, pos, pos + 2, canOpen, canClose);
      },
    },
  ],
};

/** `{color|text}` as one node. */
export const ColorText: MarkdownConfig = {
  defineNodes: ['ColorText'],
  parseInline: [
    {
      name: 'ColorText',
      parse(cx, next, pos) {
        if (next !== OPEN_BRACE) return -1;
        const match = COLOR_SPAN.exec(cx.slice(pos, cx.end));
        return match ? cx.addElement(cx.elt('ColorText', pos, pos + match[0].length)) : -1;
      },
    },
  ],
};

/** The color and text of a `ColorText` node's source. */
export function colorTextParts(source: string): { color: string; text: string } | null {
  const match = COLOR_SPAN.exec(source);
  return match ? { color: TEXT_COLORS[match[1]], text: match[2] } : null;
}
