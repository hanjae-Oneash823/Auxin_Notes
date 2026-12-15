import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { ArrowsOut, BookOpenText } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { useVaultStore } from '../vault/vaultStore';
import { TOPIC_FILE_PATH } from './labFormat';
import { useLabStore } from './labStore';
import { TEXT_BUTTON } from './labUi';
import { findTopic } from './LabWiki';
import { LabWikiEditor } from './LabWikiEditor';

const PEEK_WIDTH_PX = 380;
const PEEK_MAX_HEIGHT_PX = 340;
const ANCHOR_GAP_PX = 6;
const EDGE_MARGIN_PX = 8;
const PEEK_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
/** Grows out of the link (scale from its corner) and shrinks back into it on close. */
const PEEK_OPEN = { duration: 0.22, ease: PEEK_EASE };
const PEEK_CLOSE = { duration: 0.14, ease: 'easeIn' } as const;

export interface TopicPeekTarget {
  ref: string;
  /** Where the clicked link sat on screen; the popup opens under it (or above, near the bottom edge). */
  anchor: DOMRect;
}

interface LabTopicPeekProps {
  target: TopicPeekTarget;
  onClose: () => void;
  /** Opens the full wiki page for `ref`. */
  onMaximize: (ref: string) => void;
}

/** A read-only mini page of a wiki topic, at the link that opened it. Esc, an outside click or scrolling closes it. */
export function LabTopicPeek({ target, onClose, onMaximize }: LabTopicPeekProps) {
  const vaultRoot = useVaultStore((state) => state.vaultRoot);
  const topics = useLabStore((state) => state.topics);
  const file = findTopic(topics, target.ref);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const isOutside = (event: Event) => !boxRef.current?.contains(event.target as Node);
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    const onPointer = (event: MouseEvent) => isOutside(event) && onClose();
    // The anchor rect goes stale once the page under it scrolls; scrolling inside the popup is fine.
    const onScroll = (event: Event) => isOutside(event) && onClose();
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [onClose]);

  const { anchor } = target;
  const left = Math.max(EDGE_MARGIN_PX, Math.min(anchor.left, window.innerWidth - PEEK_WIDTH_PX - EDGE_MARGIN_PX));
  const fitsBelow = anchor.bottom + ANCHOR_GAP_PX + PEEK_MAX_HEIGHT_PX <= window.innerHeight - EDGE_MARGIN_PX;
  const position = fitsBelow ? { top: anchor.bottom + ANCHOR_GAP_PX } : { bottom: window.innerHeight - anchor.top + ANCHOR_GAP_PX };
  const name = file?.topic.name ?? target.ref;
  // Scale from the corner nearest the link, so the popup visibly comes out of it.
  const originX = Math.max(0, Math.min(PEEK_WIDTH_PX, anchor.left + anchor.width / 2 - left));
  const transformOrigin = `${originX}px ${fitsBelow ? '0%' : '100%'}`;
  const offsetY = fitsBelow ? -8 : 8;

  return createPortal(
    <motion.div
      ref={boxRef}
      role="dialog"
      aria-label={`${name} preview`}
      initial={{ opacity: 0, scale: 0.9, y: offsetY }}
      animate={{ opacity: 1, scale: 1, y: 0, transition: PEEK_OPEN }}
      exit={{ opacity: 0, scale: 0.94, y: offsetY / 2, transition: PEEK_CLOSE }}
      className="fixed z-50 flex flex-col overflow-hidden rounded-tab border border-border bg-bg shadow-2xl"
      style={{ left, width: PEEK_WIDTH_PX, maxHeight: PEEK_MAX_HEIGHT_PX, fontSize: 'var(--font-size-md)', transformOrigin, ...position }}
    >
      <header className="flex items-center gap-2 border-b border-border-subtle px-3 py-2">
        <BookOpenText size={ICON_SIZE.md} className="shrink-0 text-fg-faint" />
        <span className="min-w-0 flex-1 truncate font-semibold text-fg-prominent">{name}</span>
        <button type="button" onClick={() => onMaximize(file?.slug ?? target.ref)} className={TEXT_BUTTON} aria-label={`Open ${name} as a full page`} title="Open full page">
          <ArrowsOut size={ICON_SIZE.md} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-auto px-7 py-4">
        {!file ? (
          <p className="text-fg-faint">No topic yet. Open the full page to start it.</p>
        ) : !file.topic.body ? (
          <p className="text-fg-faint">Empty.</p>
        ) : (
          vaultRoot && (
            <LabWikiEditor
              key={file.slug}
              vaultRoot={vaultRoot}
              value={file.topic.body}
              readOnly
              onNavigate={(path) => {
                const slug = path.match(TOPIC_FILE_PATH)?.[1];
                if (slug) onMaximize(slug);
              }}
            />
          )
        )}
      </div>
    </motion.div>,
    document.body,
  );
}
