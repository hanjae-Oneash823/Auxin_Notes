import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SearchHit } from './ragContext';

/** Characters of a chunk shown in the preview. */
const PREVIEW_CHARS = 600;
const CARD_WIDTH_PX = 320;
/** Space between the card and the column's edge, and from the window edges. */
const GAP_PX = 8;

export interface PreviewAnchor {
  hit: SearchHit;
  name: string;
  folder: string;
  color: string;
  /** Top of the hovered row, viewport px. */
  top: number;
  /** The message column's edges, viewport px: the card sits just left of it, or right when the left lacks room. */
  columnLeft: number;
  columnRight: number;
}

/** Left of the column when the card fits there (full view's margin, or outside the side pane);
 *  otherwise right of it; clamped to the window either way. */
function cardLeft({ columnLeft, columnRight }: PreviewAnchor): number {
  const leftSide = columnLeft - GAP_PX - CARD_WIDTH_PX;
  if (leftSide >= GAP_PX) return leftSide;
  const rightSide = columnRight + GAP_PX;
  return rightSide + CARD_WIDTH_PX + GAP_PX <= window.innerWidth ? rightSide : GAP_PX;
}

function matchParts(hit: SearchHit): string[] {
  return [
    hit.vectorRank !== null && `meaning #${hit.vectorRank}`,
    hit.similarity !== null && `similarity ${hit.similarity.toFixed(2)}`,
    hit.keywordRank !== null && `words #${hit.keywordRank}`,
  ].filter((part): part is string => typeof part === 'string');
}

/** A hovered source's card: file, folder, how it matched, and the excerpt Claude saw.
 *  Portaled and `fixed`, so it can sit outside the pane. Opens without delay. */
export function SourcePreview({ anchor }: { anchor: PreviewAnchor }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(anchor.top);

  // Keep the whole card on screen: a row near the bottom pushes it up.
  useLayoutEffect(() => {
    const height = cardRef.current?.offsetHeight ?? 0;
    setTop(Math.max(GAP_PX, Math.min(anchor.top, window.innerHeight - height - GAP_PX)));
  }, [anchor]);

  const { hit } = anchor;
  const excerpt = hit.text.length > PREVIEW_CHARS ? `${hit.text.slice(0, PREVIEW_CHARS).trimEnd()}…` : hit.text;
  return createPortal(
    <div
      ref={cardRef}
      role="tooltip"
      className="pointer-events-none fixed z-50 flex flex-col gap-2 rounded-chat border border-border-subtle bg-[var(--color-panel-bg)] p-3 shadow-[var(--shadow-float)]"
      style={{ top, left: cardLeft(anchor), width: CARD_WIDTH_PX, fontSize: 'var(--font-size-xs)' }}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: anchor.color }} />
        {/* The name keeps up to 60% of the line; a long heading path takes the rest and is cut, not pushed out of the card. */}
        <span className="min-w-0 max-w-[60%] shrink-0 truncate font-medium text-fg-prominent">{anchor.name}</span>
        {hit.locator && <span className="min-w-0 flex-1 truncate text-fg-faint">› {hit.locator}</span>}
      </div>
      {anchor.folder && <div className="-mt-1.5 truncate pl-4 font-mono text-fg-faint">{anchor.folder}</div>}
      <div className="flex flex-wrap gap-1">
        {matchParts(hit).map((part) => (
          <span key={part} className="rounded-full bg-[color-mix(in_srgb,var(--fg-faint)_14%,transparent)] px-1.5 py-px font-mono text-fg-muted">
            {part}
          </span>
        ))}
      </div>
      <p className="m-0 line-clamp-[10] whitespace-pre-wrap break-words border-l-2 border-border-subtle pl-2 leading-relaxed text-fg-muted">
        {excerpt}
      </p>
    </div>,
    document.body,
  );
}
