import { createPortal } from 'react-dom';
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';

const TOOLTIP_DELAY_MS = 150;
/** After a tooltip closes, the next one within this window opens instantly —
 *  sweeping along a row of buttons doesn't re-pay the delay on each. */
const TOOLTIP_WARM_WINDOW_MS = 400;
/** Shared across every tooltip, so warmth carries from one button to the next. */
let lastClosedAt = 0;
const TOOLTIP_GAP_PX = 6;
/** Room a label needs above its element; less than this and it flips below.
 *  Covers the 36px title bar (macOS traffic lights) plus the label itself. */
const TOOLTIP_MIN_ROOM_ABOVE_PX = 64;
/** Distance from a window edge inside which a centered label could overflow
 *  it, so the label aligns to the element's near side instead. */
const TOOLTIP_EDGE_MARGIN_PX = 80;

type TooltipAlign = 'start' | 'center' | 'end';

interface TooltipAnchor {
  x: number;
  y: number;
  isBelow: boolean;
  align: TooltipAlign;
}

function alignFor(rect: DOMRect): TooltipAlign {
  if (window.innerWidth - rect.right < TOOLTIP_EDGE_MARGIN_PX) return 'end';
  if (rect.left < TOOLTIP_EDGE_MARGIN_PX) return 'start';
  return 'center';
}

const ALIGN_X: Record<TooltipAlign, { translate: string; origin: string }> = {
  start: { translate: '0%', origin: 'left' },
  center: { translate: '-50%', origin: 'center' },
  end: { translate: '-100%', origin: 'right' },
};

interface HoverTooltip {
  /** Spread onto the element the tooltip describes. */
  hoverProps: {
    onMouseEnter: (event: ReactMouseEvent<Element>) => void;
    onMouseLeave: () => void;
  };
  /** Dismiss immediately (e.g. on click). */
  hide: () => void;
  /** Render this anywhere in the tree — it portals to <body> and positions itself with `fixed`. */
  tooltip: ReactNode;
}

/** Custom tooltip (instead of the native `title` bubble): a black-on-white
 *  label centered above the hovered element. It uses `position: fixed` with
 *  coordinates measured from the element on hover, so it escapes a sidebar's
 *  `overflow-x-hidden` scroll container and can draw over its edge instead
 *  of being clipped by it. Always mounted so close can transition too; only
 *  opacity/transform animate (never left/top), so repositioning while hidden
 *  doesn't slide. Open eases out with a slight rise + scale; close is a
 *  touch quicker. */
interface HoverTooltipOptions {
  /** Open below the element even when there's room above (e.g. toolbars under other chrome). */
  isBelowPreferred?: boolean;
}

export function useHoverTooltip(label: ReactNode, { isBelowPreferred = false }: HoverTooltipOptions = {}): HoverTooltip {
  const [anchor, setAnchor] = useState<TooltipAnchor>({ x: 0, y: 0, isBelow: false, align: 'center' });
  const [isOpen, setIsOpen] = useState(false);
  const timerRef = useRef<number | null>(null);

  function clearTimer() {
    if (timerRef.current === null) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
  }

  function show(event: ReactMouseEvent<Element>) {
    const rect = event.currentTarget.getBoundingClientRect();
    clearTimer();
    const isWarm = Date.now() - lastClosedAt < TOOLTIP_WARM_WINDOW_MS;
    timerRef.current = window.setTimeout(() => {
      const isBelow = isBelowPreferred || rect.top < TOOLTIP_MIN_ROOM_ABOVE_PX;
      const align = alignFor(rect);
      const x = { start: rect.left, center: rect.left + rect.width / 2, end: rect.right }[align];
      setAnchor({
        x,
        y: isBelow ? rect.bottom + TOOLTIP_GAP_PX : rect.top - TOOLTIP_GAP_PX,
        isBelow,
        align,
      });
      setIsOpen(true);
    }, isWarm ? 0 : TOOLTIP_DELAY_MS);
  }

  // The anchor is kept on close so the label can fade out in place.
  function hide() {
    clearTimer();
    if (isOpen) lastClosedAt = Date.now();
    setIsOpen(false);
  }

  useEffect(() => clearTimer, []);

  const translateX = ALIGN_X[anchor.align].translate;
  // Rests 4px toward its element while closed, then rises/settles into place.
  const restingY = anchor.isBelow ? '0px' : '-100%';
  const closedY = anchor.isBelow ? '-4px' : 'calc(-100% + 4px)';

  // Portaled to <body>: a transformed ancestor (e.g. the scaled weekly-timeline popup) would otherwise become `fixed`'s containing block.
  const tooltip = createPortal(
    <span
      role="tooltip"
      aria-hidden={!isOpen}
      className="pointer-events-none fixed z-50 whitespace-nowrap rounded-row bg-white px-2 py-1 text-black shadow-[var(--shadow-float)]"
      style={{
        left: anchor.x,
        top: anchor.y,
        transformOrigin: `${anchor.isBelow ? 'top' : 'bottom'} ${ALIGN_X[anchor.align].origin}`,
        transform: isOpen
          ? `translate(${translateX}, ${restingY}) scale(1)`
          : `translate(${translateX}, ${closedY}) scale(0.94)`,
        opacity: isOpen ? 1 : 0,
        transition: isOpen
          ? 'opacity 140ms cubic-bezier(0.22, 1, 0.36, 1), transform 140ms cubic-bezier(0.22, 1, 0.36, 1)'
          : 'opacity 90ms ease-in, transform 90ms ease-in',
        fontSize: 'var(--font-size-xs)',
        fontWeight: 500,
      }}
    >
      {label}
    </span>,
    document.body,
  );

  return { hoverProps: { onMouseEnter: show, onMouseLeave: hide }, hide, tooltip };
}
