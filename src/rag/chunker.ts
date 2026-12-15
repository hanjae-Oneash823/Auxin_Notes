// Splits vault files into the chunks the RAG index embeds (see src-tauri/src/commands/rag.rs).
// Each chunk's text starts with where it came from (title › heading), so a chunk
// still makes sense to the embedding model, and to Claude, on its own.
import type { CanvasCardContent, CanvasDocument } from '../vault/canvasTypes';

export interface Chunk {
  /** Where in the source: heading path, `p.N`, `card:<id>`, `group:<id>`, or '' for the whole file. */
  locator: string;
  text: string;
}

/** Characters, not tokens: Korean takes far more tokens per character than English,
 *  and 800 keeps a Korean chunk under the model's 512-token limit. */
export const CHUNK_MAX_CHARS = 800;
export const CHUNK_OVERLAP_CHARS = 100;

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE = /^\s*(```|~~~)/;
const BREAKS = ['\n\n', '\n', '. ', '? ', '! ', '。', ' '];
const SEPARATOR = ' › ';
const GROUP_NAME_CHARS = 80;

/** Cuts at the last natural break in the second half of [start, end), else hard at `end`. */
function breakPoint(text: string, start: number, end: number): number {
  const window = text.slice(start, end);
  for (const separator of BREAKS) {
    const index = window.lastIndexOf(separator);
    if (index > window.length / 2) return start + index + separator.length;
  }
  return end;
}

/** Splits into pieces of at most `max` characters; each piece after the first
 *  repeats about `overlap` characters of the one before it. */
export function splitText(text: string, max = CHUNK_MAX_CHARS, overlap = CHUNK_OVERLAP_CHARS): string[] {
  const clean = text.trim();
  if (clean.length <= max) return clean ? [clean] : [];

  const pieces: string[] = [];
  let start = 0;
  for (;;) {
    const hardEnd = Math.min(start + max, clean.length);
    const end = hardEnd < clean.length ? breakPoint(clean, start, hardEnd) : hardEnd;
    pieces.push(clean.slice(start, end).trim());
    if (end >= clean.length) return pieces;
    // Back up by the overlap, then forward to a word start so no piece begins mid-word.
    const overlapStart = Math.max(end - overlap, start + 1);
    const wordStart = clean.slice(overlapStart, end).search(/\s/);
    start = wordStart >= 0 ? overlapStart + wordStart + 1 : overlapStart;
  }
}

function withHeader(header: string, locator: string, pieces: string[]): Chunk[] {
  return pieces.map((piece) => ({ locator, text: `${header}\n\n${piece}` }));
}

interface Section {
  path: string[];
  lines: string[];
}

/** One section per heading (headings inside code fences don't count). */
function markdownSections(body: string): Section[] {
  const sections: Section[] = [{ path: [], lines: [] }];
  let stack: { level: number; text: string }[] = [];
  let inFence = false;

  for (const line of body.split('\n')) {
    if (FENCE.test(line)) inFence = !inFence;
    const heading = inFence ? null : HEADING.exec(line);
    if (!heading) {
      sections[sections.length - 1].lines.push(line);
      continue;
    }
    const level = heading[1].length;
    stack = [...stack.filter((entry) => entry.level < level), { level, text: heading[2] }];
    sections.push({ path: stack.map((entry) => entry.text), lines: [] });
  }
  return sections;
}

export function chunkMarkdown(title: string, body: string): Chunk[] {
  return markdownSections(body).flatMap(({ path, lines }) =>
    withHeader([title, ...path].join(SEPARATOR), path.join(SEPARATOR), splitText(lines.join('\n'))),
  );
}

/** A plain-text source with no inner structure (an `.axdoc` document). */
export function chunkPlain(title: string, text: string): Chunk[] {
  return withHeader(title, '', splitText(text));
}

/** `pages[i]` is page i + 1's text. */
export function chunkPages(title: string, pages: string[]): Chunk[] {
  return pages.flatMap((page, index) => {
    const locator = `p.${index + 1}`;
    return withHeader(`${title}${SEPARATOR}${locator}`, locator, splitText(page));
  });
}

/** Text a card contributes. Note, PDF and canvas cards add nothing: those files are indexed themselves. */
function cardText(content: CanvasCardContent): string {
  switch (content.type) {
    case 'inline':
      return [content.title, content.body].filter(Boolean).join('\n');
    case 'title':
    case 'sticky':
    case 'warning':
      return content.text;
    case 'ghost':
      return content.title;
    case 'image':
      return content.caption ?? '';
    default:
      return '';
  }
}

export function chunkCanvas(title: string, doc: CanvasDocument): Chunk[] {
  const textById = new Map(doc.cards.map((card) => [card.id, cardText(card.content).trim()]));

  const cardChunks = doc.cards.flatMap((card) =>
    withHeader(title, `card:${card.id}`, splitText(textById.get(card.id) ?? '')),
  );
  const groupChunks = doc.groups.flatMap((group) => {
    const names = group.cardIds
      .map((id) => (textById.get(id) ?? '').split('\n')[0].slice(0, GROUP_NAME_CHARS))
      .filter(Boolean);
    const text = [group.label, names.join(', ')].filter(Boolean).join('\n');
    return withHeader(`${title}${SEPARATOR}${group.label}`, `group:${group.id}`, splitText(text));
  });
  return [...cardChunks, ...groupChunks];
}
