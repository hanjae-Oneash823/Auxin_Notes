import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { POP_MOTION } from './labMotion';
import { HIGHLIGHT_COLORS, addHighlight, changeHighlight, countOccurrences, type HighlightColor } from './labHighlight';
import { HIGHLIGHT_FILL } from './labUi';

interface LabHighlighterProps {
  /** The entry's stored text; highlights are written into it as `==…==`. */
  source: string;
  onChange: (source: string) => void;
  onDoubleClick: (event: MouseEvent<HTMLDivElement>) => void;
  className: string;
  children: ReactNode;
}

/** What the picker would act on: new text to highlight, or an existing highlight to recolour/remove. */
type Target =
  | { kind: 'text'; selected: string; occurrence: number }
  | { kind: 'mark'; inner: string; color: HighlightColor; occurrence: number };

interface Pick {
  left: number;
  top: number;
  target: Target;
}

/** Gap between the selection and the picker above it. */
const PICKER_GAP_PX = 6;

const markOf = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest('mark') ?? null;

/** Maps the current selection inside `box` to what the picker would act on, or null when it can't be placed in source. */
function readPick(box: HTMLElement, source: string): Pick | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!box.contains(range.commonAncestorContainer)) return null;
  const rect = range.getBoundingClientRect();
  const place = { left: rect.left + rect.width / 2, top: rect.top };

  // Inside one highlight: act on it. Count same-text, same-colour marks before it to find the right one in source.
  const mark = markOf(range.startContainer);
  if (mark && mark === markOf(range.endContainer)) {
    const inner = mark.textContent ?? '';
    const color = (mark.dataset.color ?? 'yellow') as HighlightColor;
    const occurrence = Array.from(box.querySelectorAll('mark'))
      .filter((other) => other.textContent === inner && (other.dataset.color ?? 'yellow') === color)
      .indexOf(mark);
    const target: Target = { kind: 'mark', inner, color, occurrence };
    return changeHighlight(source, inner, color, occurrence, null) === null ? null : { ...place, target };
  }

  const selected = selection.toString().trim();
  const before = document.createRange();
  before.setStart(box, 0);
  before.setEnd(range.startContainer, range.startOffset);
  const target: Target = { kind: 'text', selected, occurrence: countOccurrences(before.toString(), selected) };
  return addHighlight(source, selected, target.occurrence, 'yellow') === null ? null : { ...place, target };
}

/** The source after applying `color` (null = remove) to `target`. */
function edit(source: string, target: Target, color: HighlightColor | null): string | null {
  if (target.kind === 'mark') return changeHighlight(source, target.inner, target.color, target.occurrence, color);
  return color ? addHighlight(source, target.selected, target.occurrence, color) : null;
}

/** Wraps a rendered entry body: select text and a colour picker appears above it (with "remove" inside a highlight). */
export function LabHighlighter({ source, onChange, onDoubleClick, className, children }: LabHighlighterProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [pick, setPick] = useState<Pick | null>(null);

  // The picker follows the selection's life: gone once it collapses, or the page scrolls out from under it.
  useEffect(() => {
    if (!pick) return;
    const onSelectionChange = () => window.getSelection()?.isCollapsed && setPick(null);
    const onScroll = () => setPick(null);
    document.addEventListener('selectionchange', onSelectionChange);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [pick]);

  function apply(color: HighlightColor | null) {
    if (!pick) return;
    const next = edit(source, pick.target, color);
    if (next !== null && next !== source) onChange(next);
    window.getSelection()?.removeAllRanges();
    setPick(null);
  }

  const current = pick?.target.kind === 'mark' ? pick.target.color : null;
  return (
    <div ref={boxRef} onMouseUp={() => boxRef.current && setPick(readPick(boxRef.current, source))} onDoubleClick={onDoubleClick} className={`select-text ${className}`}>
      {children}
      {/* Portalled: entries sit in animated (transformed) wrappers that would trap a fixed-position layer. */}
      {createPortal(
        <AnimatePresence>
          {pick && (
            <motion.div
              key="highlight"
              role="toolbar"
              aria-label="Highlight"
              {...POP_MOTION}
              onMouseDown={(event) => event.preventDefault()} // keep the selection
              className="fixed z-50 flex items-center gap-0.5 border border-border bg-bg p-1 shadow-xl"
              style={{ left: pick.left, top: pick.top - PICKER_GAP_PX, translateX: '-50%', translateY: '-100%', fontSize: 'var(--font-size-sm)' }}
            >
              {HIGHLIGHT_COLORS.map(({ color, meaning }) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => apply(color)}
                  aria-pressed={current === color}
                  className={`flex items-center gap-1.5 px-2 py-1 transition-colors duration-panel ease-panel hover:bg-border-subtle ${current === color ? 'text-fg-prominent' : 'text-fg-muted hover:text-fg-prominent'}`}
                >
                  <span className="h-3 w-3" style={{ background: HIGHLIGHT_FILL[color], outline: current === color ? '1.5px solid var(--fg-prominent)' : undefined, outlineOffset: 1 }} />
                  {meaning}
                </button>
              ))}
              {current && (
                <button type="button" onClick={() => apply(null)} aria-label="Remove highlight" className="ml-0.5 flex items-center border-l border-border-subtle px-2 py-1 text-fg-muted hover:text-fg-prominent">
                  <X size={ICON_SIZE.sm} />
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}
