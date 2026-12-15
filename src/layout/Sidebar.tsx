import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useHorizontalSwipe } from './useHorizontalSwipe';
import { ResizeHandle } from './ResizeHandle';
import { SIDEBAR_TOGGLE_EASING, SIDEBAR_TOGGLE_MS, usePanelLayoutStore } from './panelLayoutStore';
import { CHROME_STRIP_CLASS, hasWindowChrome } from './WindowChrome';

interface SidebarProps {
  side: 'left' | 'right';
  children: ReactNode;
  /** Fired once when a resize drag ends (not per-frame) — the caller
   *  persists it; the live width during drag is just a CSS var, no state. */
  onResizeEnd: (widthPx: number) => void;
  /** Two-finger horizontal trackpad swipe over the panel (+1 = swipe left). */
  onSwipe?: (direction: 1 | -1) => void;
  /** Replaces the panel grey (and the packets on it); undefined = default. */
  background?: string;
}

// Even 8px inset on both sides (top is set separately — it clears the window
// chrome on macOS).
const PANEL_PADDING_CLASSES = 'px-2 pb-2';

/** Pointer within this many px of the window's left edge peeks the hidden left panel. */
const PEEK_HOT_ZONE_PX = 6;
/** The peek hides once the pointer is this far right of the panel. */
const PEEK_EXIT_MARGIN_PX = 24;

/** True while a hidden panel should be shown temporarily because the pointer
 *  reached the window's left edge. Tested on every mousemove (a hover strip
 *  that thin gets jumped over), plus leaving the window leftward, which
 *  covers a flick past the edge of a non-fullscreen window. */
function useLeftEdgePeek(isEnabled: boolean, getPanelWidth: () => number): boolean {
  // In the store, not local state: WindowChrome widens its logo/settings/toggle cluster over the peek.
  const isPeeking = usePanelLayoutStore((state) => state.isLeftPeeking);
  const setIsPeeking = usePanelLayoutStore((state) => state.setLeftPeeking);
  useEffect(() => {
    // Not cleared here when disabled: pinning a peek open keeps the flag through the
    // open animation; the store clears it once the toggle settles.
    if (!isEnabled) return;
    function handleMove(event: MouseEvent) {
      if (event.clientX <= PEEK_HOT_ZONE_PX) setIsPeeking(true);
      else if (event.clientX > getPanelWidth() + PEEK_EXIT_MARGIN_PX) setIsPeeking(false);
    }
    function handleLeaveWindow(event: MouseEvent) {
      if (event.clientX <= PEEK_HOT_ZONE_PX) setIsPeeking(true);
    }
    const root = document.documentElement;
    window.addEventListener('mousemove', handleMove);
    root.addEventListener('mouseleave', handleLeaveWindow);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      root.removeEventListener('mouseleave', handleLeaveWindow);
    };
  }, [isEnabled, getPanelWidth, setIsPeeking]);
  return isPeeking;
}

/** Shared shell for the left and right panels: a grey column holding
 *  `SidebarPacket` cards. No border — the grey-vs-black tone step against
 *  the main content is the divider.
 *
 *  Width is a CSS var (`--width-sidebar-left`/`-right`, tokens.css), not a
 *  fixed Tailwind class — `ResizeHandle` mutates it live during a drag with
 *  no state lifted anywhere.
 *
 *  Where the window has no header (macOS overlay title bar, see
 *  `WindowChrome.tsx`) the panel runs to the top edge and reserves a blank
 *  strip there for the traffic lights and floating toggles; that strip is
 *  also a window-drag region.
 *
 *  `overflow-x-hidden` is required, not cosmetic: `ResizeHandle` sits a
 *  couple px past this box's own edge (see its comment), and `overflow-y:
 *  auto` alone would compute `overflow-x` to `auto` too, making the panel
 *  horizontally scrollable.
 *
 *  The panel stays mounted when hidden and slides via its wrapper's width,
 *  while the aside inside keeps its full width so content is clipped, not
 *  reflowed. Overflow is only clipped while animating or closed — otherwise
 *  it would cut off the outer half of the resize handle that straddles the
 *  edge. `visibility` flips after the close finishes so a hidden panel can't
 *  be tabbed into. */
export function Sidebar({ side, children, onResizeEnd, onSwipe, background }: SidebarProps) {
  const handleWheel = useHorizontalSwipe(onSwipe);
  const isOpen = usePanelLayoutStore((state) => (side === 'left' ? state.isLeftSidebarOpen : state.isRightSidebarOpen));
  const isToggling = usePanelLayoutStore((state) => state.isToggling);
  const cssVar = side === 'left' ? '--width-sidebar-left' : '--width-sidebar-right';
  const asideRef = useRef<HTMLElement>(null);
  // Hidden and at rest (left panel only): the aside floats off-screen and can peek in over the content.
  const isPeekMode = side === 'left' && !isOpen && !isToggling;
  const [getAsideWidth] = useState(() => () => asideRef.current?.getBoundingClientRect().width ?? 0);
  const isPeeking = useLeftEdgePeek(isPeekMode, getAsideWidth);
  // Animate the slide only once a peek has happened: entering peek mode right after a
  // close must snap off-screen, not visibly slide out over the content.
  const hasPeekedRef = useRef(false);
  if (!isPeekMode) hasPeekedRef.current = false;
  else if (isPeeking) hasPeekedRef.current = true;
  // Pinned open from a peek: the panel is already fully on screen, so it skips the
  // clip-in and stays layered over the content while the content slides aside.
  const isOpeningFromPeek = side === 'left' && isOpen && isToggling && isPeeking;
  const isClipping = !isPeekMode && !isOpeningFromPeek && (isToggling || !isOpen);
  // Only the left panel needs the reserved top strip (traffic lights + its
  // toggle). The right panel's toggle lives in its own icon bar, and the
  // floating one only appears once the panel is hidden.
  const hasChrome = hasWindowChrome() && side === 'left';

  return (
    <div
      aria-hidden={!isOpen && !isPeeking}
      className="relative shrink-0"
      style={{
        width: isOpen ? `var(${cssVar})` : '0px',
        overflow: isClipping ? 'hidden' : 'visible',
        visibility: isOpen || isPeekMode ? 'visible' : 'hidden',
        transition: isToggling
          ? `width ${SIDEBAR_TOGGLE_MS}ms ${SIDEBAR_TOGGLE_EASING}, visibility 0s linear ${
              isOpen ? '0ms' : `${SIDEBAR_TOGGLE_MS}ms`
            }`
          : 'none',
      }}
    >
      {hasChrome && <div data-tauri-drag-region className={`absolute inset-x-0 top-0 z-10 ${CHROME_STRIP_CLASS}`} />}
      <aside
        ref={asideRef}
        onWheel={handleWheel}
        inert={isPeekMode && !isPeeking}
        style={{
          width: `var(${cssVar})`,
          ...(isOpeningFromPeek && { zIndex: 35 }),
          ...(isPeekMode && {
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            zIndex: 35,
            transform: isPeeking ? 'translateX(0)' : 'translateX(-100%)',
            transition: hasPeekedRef.current ? `transform ${SIDEBAR_TOGGLE_MS}ms ${SIDEBAR_TOGGLE_EASING}` : 'none',
            boxShadow: isPeeking ? '4px 0 24px rgba(0, 0, 0, 0.45)' : 'none',
          }),
          // Packets and the scrollbar track resolve these vars, so they follow the tint.
          ...(background && ({ '--color-packet-bg': background, '--scrollbar-track': background, backgroundColor: background } as CSSProperties)),
        }}
        // The right sidebar never scrolls as a whole (its header stays put); each layer scrolls itself.
        className={`relative flex h-full shrink-0 flex-col gap-2 ${side === 'right' ? 'overflow-hidden' : 'overflow-y-auto overflow-x-hidden'} bg-bg-panel transition-colors duration-panel ease-panel ${
          side === 'left' ? 'border-r border-border-subtle' : 'border-l border-border-subtle'
        } ${
          hasChrome ? 'pt-9' : side === 'right' ? 'pt-0' : 'pt-2'
        } ${PANEL_PADDING_CLASSES}`}
      >
        {children}
        <ResizeHandle side={side} cssVar={cssVar} onResizeEnd={onResizeEnd} />
      </aside>
    </div>
  );
}
