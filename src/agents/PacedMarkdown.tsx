import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { MarkdownContent } from '../ui/MarkdownContent';
import { blockEnds } from './paragraphs';

/** Gap between paragraphs as a reply comes in. */
const PARAGRAPH_MS = 260;

/** How many paragraphs each reply has shown, keyed by its first paragraph. A reply
 *  streams in one element and lands in another (the finished row), and the count
 *  carries over so the shown paragraphs don't replay. */
export type RevealMemory = Map<string, number>;

interface PacedMarkdownProps {
  text: string;
  /** False while streaming: the last paragraph waits until it is finished. */
  isComplete: boolean;
  memory: RevealMemory;
  onOpenWikilink?: (target: string) => void;
  /** Shown once the whole reply is out (the TL;DR box). */
  footer?: ReactNode;
}

/** A reply shown paragraph by paragraph; the newest paragraph fades in (`.chat-reveal`). */
export function PacedMarkdown({ text, isComplete, memory, onOpenWikilink, footer }: PacedMarkdownProps) {
  const ends = useMemo(() => blockEnds(text, isComplete), [text, isComplete]);
  const memoryKey = ends.length > 0 ? text.slice(0, ends[0]) : '';
  const [shown, setShown] = useState(() => memory.get(memoryKey) ?? 0);

  useEffect(() => {
    if (memoryKey) memory.set(memoryKey, shown);
  }, [memory, memoryKey, shown]);

  useEffect(() => {
    if (shown >= ends.length) return;
    const timer = window.setTimeout(() => setShown((count) => count + 1), shown === 0 ? 0 : PARAGRAPH_MS);
    return () => window.clearTimeout(timer);
  }, [shown, ends.length]);

  const visible = Math.min(shown, ends.length);
  const isDone = isComplete && shown >= ends.length;
  return (
    <>
      {visible > 0 && (
        <div className="chat-reveal">
          <MarkdownContent text={text.slice(0, ends[visible - 1])} onOpenWikilink={onOpenWikilink} />
        </div>
      )}
      {isDone && footer}
    </>
  );
}
