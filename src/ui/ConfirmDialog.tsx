import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** Gap between the anchor and the card, and the card's minimum distance from the window edge. */
const ANCHOR_GAP_PX = 6;
const VIEWPORT_MARGIN_PX = 8;

interface ConfirmDialogProps {
  message: string;
  confirmLabel?: string;
  /** Optional safer third choice (e.g. "keep note") — takes initial focus. */
  alternate?: { label: string; onSelect: () => void };
  onConfirm: () => void;
  onCancel: () => void;
  /** The control that opened it (e.g. a close button): the card drops down from it instead of centering on screen, and a click outside cancels. */
  anchor?: DOMRect;
}

/**
 * Small centered confirmation card for irreversible actions (deleting a note
 * or folder) — matches the app's own floating-card chrome (see
 * `ContextMenu.tsx` and the disambiguation/preview cards in
 * `linkChipWidget.ts`) instead of the browser's native `window.confirm`,
 * which can't be restyled and looks out of place next to everything else.
 * Escape cancels. Centered, there's no outside-click dismissal since a
 * destructive confirmation should require a deliberate choice; anchored
 * (`anchor`), it reads as a popover, so an outside click cancels — the
 * safe outcome.
 */
export function ConfirmDialog({ message, confirmLabel = 'delete', alternate, onConfirm, onCancel, anchor }: ConfirmDialogProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  /** Anchored placement: under the anchor, right edges aligned, clamped into the window. */
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!anchor || !card) return;
    const maxLeft = window.innerWidth - card.offsetWidth - VIEWPORT_MARGIN_PX;
    const below = anchor.bottom + ANCHOR_GAP_PX;
    const fitsBelow = below + card.offsetHeight <= window.innerHeight - VIEWPORT_MARGIN_PX;
    setPosition({
      left: Math.max(VIEWPORT_MARGIN_PX, Math.min(anchor.right - card.offsetWidth, maxLeft)),
      top: fitsBelow ? below : Math.max(VIEWPORT_MARGIN_PX, anchor.top - ANCHOR_GAP_PX - card.offsetHeight),
    });
  }, [anchor]);
  const alternateRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    (alternateRef.current ?? confirmRef.current)?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onCancel();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  return (
    <div
      className={`fixed inset-0 z-50 ${anchor ? '' : 'flex items-center justify-center bg-black/50'}`}
      onMouseDown={anchor ? (event) => { if (event.target === event.currentTarget) onCancel(); } : undefined}
    >
      <div
        ref={cardRef}
        role="alertdialog"
        aria-label={message}
        className={`w-[280px] border border-border bg-bg p-3 ${anchor ? 'fixed shadow-lg' : ''}`}
        style={{
          fontFamily: 'var(--font-family)',
          fontSize: 'var(--font-size-sm)',
          // Hidden until measured, so it never flashes at the corner.
          ...(anchor ? { left: position?.left ?? 0, top: position?.top ?? 0, visibility: position ? 'visible' : 'hidden' } : {}),
        }}
      >
        <p className="text-fg-prominent">{message}</p>
        <div className="mt-3 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="border border-border px-2 py-1 text-fg-muted transition-colors duration-panel ease-panel hover:border-border-strong hover:text-fg-prominent"
          >
            cancel
          </button>
          {alternate && (
            <button
              ref={alternateRef}
              type="button"
              onClick={alternate.onSelect}
              className="border border-border-strong px-2 py-1 text-fg-prominent transition-colors duration-panel ease-panel hover:bg-border-default"
            >
              {alternate.label}
            </button>
          )}
          <button
            ref={confirmRef}
            type="button"
            onClick={onConfirm}
            className="border border-accent-link-broken px-2 py-1 text-accent-link-broken transition-colors duration-panel ease-panel hover:bg-accent-link-broken hover:text-black"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
