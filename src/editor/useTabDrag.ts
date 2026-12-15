import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';

/** Pointer travel before a press on a tab becomes a drag rather than a click. */
const DRAG_THRESHOLD_PX = 4;

/** Fill the active tab carries itself while the shared highlight is hidden (dragging or settling it). */
export const ACTIVE_TAB_FILL = 'var(--color-packet-active-bg)';
/** Fill under a dragged inactive tab, so its label stays readable as it passes over neighbours. */
const DRAGGED_INACTIVE_FILL = 'var(--border-subtle)';

interface DragSession {
  from: number;
  /** Slot the tab would drop into right now. */
  target: number;
  /** Where in the tab the pointer grabbed it, so the tab doesn't jump to centre under the cursor (y). */
  grabOffset: number;
  startY: number;
  /** In the tablist's own (scrolled) coordinates. */
  pointerY: number;
  isDragging: boolean;
  isActive: boolean;
  namesAtStart: readonly string[];
}

interface UseTabDragArgs {
  listRef: RefObject<HTMLDivElement | null>;
  tabRefs: RefObject<(HTMLDivElement | null)[]>;
  highlightRef: RefObject<HTMLDivElement | null>;
  names: readonly string[];
  activeIndex: number;
  isEnabled: boolean;
  /** Neighbour-shift and drop-settle duration. */
  durationMs: number;
  onReorder: (from: number, to: number) => void;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Drag-to-reorder for the note tab column (vertical). Manual pointer tracking (HTML5 drag-and-drop is unreliable in
 * Tauri's WKWebView, see layout/TabBar.tsx). Nothing is reordered until drop: during the drag, neighbours slide
 * aside with CSS transforms, then one `onReorder` commits and the transforms are cleared in the same frame, so
 * every tab is already where the new order puts it. All styling is imperative — no React render per move.
 */
export function useTabDrag({
  listRef,
  tabRefs,
  highlightRef,
  names,
  activeIndex,
  isEnabled,
  durationMs,
  onReorder,
}: UseTabDragArgs) {
  const sessionRef = useRef<DragSession | null>(null);
  const removeListenersRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);
  // Read from window listeners, which outlive the render that attached them.
  const latestRef = useRef({ activeIndex, onReorder, durationMs });
  latestRef.current = { activeIndex, onReorder, durationMs };

  const tabs = () => tabRefs.current ?? [];

  function toListY(clientY: number): number {
    const list = listRef.current;
    return list ? clientY - list.getBoundingClientRect().top + list.scrollTop : clientY;
  }

  /** How far tab `index` is pushed aside for the current target. */
  function shiftFor(session: DragSession, index: number): number {
    const dragged = tabs()[session.from];
    const list = listRef.current;
    if (!dragged || !list || index === session.from) return 0;
    const step = dragged.offsetHeight + (parseFloat(getComputedStyle(list).rowGap) || 0);
    if (session.from < index && index <= session.target) return -step;
    if (session.target <= index && index < session.from) return step;
    return 0;
  }

  /** The drop slot is how many other tabs' (unshifted) midpoints the dragged tab's centre has passed. */
  function targetFor(session: DragSession): number {
    const dragged = tabs()[session.from];
    if (!dragged) return session.from;
    const centre = session.pointerY - session.grabOffset + dragged.offsetHeight / 2;
    return tabs().filter((tab, index) => tab && index !== session.from && tab.offsetTop + tab.offsetHeight / 2 < centre)
      .length;
  }

  function paint(session: DragSession) {
    tabs().forEach((tab, index) => {
      if (!tab) return;
      tab.style.transform =
        index === session.from
          ? `translateY(${session.pointerY - session.grabOffset - tab.offsetTop}px)`
          : `translateY(${shiftFor(session, index)}px)`;
    });
    // An active neighbour's highlight slides with it (same transform transition as the tabs).
    const highlight = highlightRef.current;
    const activeTab = tabs()[latestRef.current.activeIndex];
    if (!session.isActive && highlight && activeTab) {
      highlight.style.transform = `translateY(${activeTab.offsetTop + shiftFor(session, latestRef.current.activeIndex)}px)`;
    }
  }

  function beginDrag(session: DragSession) {
    session.isDragging = true;
    const transition = `transform ${latestRef.current.durationMs}ms var(--ease-panel)`;
    tabs().forEach((tab, index) => {
      if (!tab) return;
      tab.style.transition = index === session.from ? 'none' : transition;
    });
    const dragged = tabs()[session.from];
    if (dragged) {
      dragged.style.zIndex = '10';
      dragged.style.background = session.isActive ? ACTIVE_TAB_FILL : DRAGGED_INACTIVE_FILL;
    }
    // The dragged active tab carries its own fill; the shared highlight would lag behind the pointer.
    const highlight = highlightRef.current;
    if (session.isActive && highlight) {
      highlight.style.transition = 'none';
      highlight.style.opacity = '0';
    }
  }

  /** Brings the shared highlight back without a fade, since the tab's own fill is vanishing at the same spot. */
  function restoreHighlight() {
    const highlight = highlightRef.current;
    if (!highlight) return;
    highlight.style.transition = 'none';
    highlight.style.opacity = '';
    void highlight.offsetHeight;
    highlight.style.transition = '';
  }

  function finish(shouldCommit: boolean) {
    removeListenersRef.current?.();
    removeListenersRef.current = null;
    const session = sessionRef.current;
    sessionRef.current = null;
    if (!session?.isDragging) return;

    suppressClickRef.current = true;
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);

    const to = shouldCommit ? session.target : session.from;
    const isMoved = to !== session.from;
    const droppedTop = session.pointerY - session.grabOffset;

    tabs().forEach((tab) => {
      if (!tab) return;
      // On commit the neighbours are already visually where the new order puts them: clear without sliding.
      // On cancel they slide back home on their existing transition.
      if (isMoved) tab.style.transition = 'none';
      tab.style.transform = '';
      tab.style.zIndex = '';
      tab.style.background = '';
    });
    if (isMoved) flushSync(() => latestRef.current.onReorder(session.from, to));
    // Hand the highlight back at the active tab's natural spot — the same value React's own style holds — so
    // its later renders and this stay in step. On cancel it slides there; on commit it's already there.
    const highlight = highlightRef.current;
    const activeTab = tabs()[latestRef.current.activeIndex];
    if (!session.isActive && highlight && activeTab) highlight.style.transform = `translateY(${activeTab.offsetTop}px)`;
    const clearTransitions = () =>
      tabs().forEach((tab) => {
        if (tab) tab.style.transition = '';
      });
    if (isMoved) {
      void listRef.current?.offsetHeight;
      clearTransitions();
    } else {
      // Dropping the transition in the same frame as the transform would snap the neighbours home.
      window.setTimeout(clearTransitions, latestRef.current.durationMs);
    }

    const landed = tabs()[to];
    if (!landed || prefersReducedMotion()) {
      restoreHighlight();
      return;
    }
    if (session.isActive) landed.style.background = ACTIVE_TAB_FILL;
    landed.style.zIndex = '10';
    const settle = landed.animate(
      [{ transform: `translateY(${droppedTop - landed.offsetTop}px)` }, { transform: 'none' }],
      { duration: latestRef.current.durationMs, easing: 'ease-out' },
    );
    settle.finished
      .catch(() => undefined)
      .then(() => {
        if (sessionRef.current?.isDragging) return; // A new drag picked this tab up mid-settle; it owns the styles now.
        landed.style.background = '';
        landed.style.zIndex = '';
        if (session.isActive) restoreHighlight();
      });
  }

  function startDrag(index: number, event: ReactPointerEvent<HTMLDivElement>) {
    const tab = tabs()[index];
    if (!isEnabled || event.button !== 0 || sessionRef.current || !tab) return;
    if ((event.target as HTMLElement).closest('button, input')) return;
    const pointerY = toListY(event.clientY);
    const session: DragSession = {
      from: index,
      target: index,
      grabOffset: pointerY - tab.offsetTop,
      startY: pointerY,
      pointerY,
      isDragging: false,
      isActive: index === activeIndex,
      namesAtStart: names,
    };
    sessionRef.current = session;

    const handleMove = (moveEvent: PointerEvent) => {
      session.pointerY = toListY(moveEvent.clientY);
      if (!session.isDragging) {
        if (Math.abs(session.pointerY - session.startY) < DRAG_THRESHOLD_PX) return;
        beginDrag(session);
      }
      session.target = targetFor(session);
      paint(session);
    };
    const handleUp = () => finish(true);
    const handleCancel = () => finish(false);
    const handleKey = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== 'Escape' || !session.isDragging) return;
      keyEvent.preventDefault();
      finish(false);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
    window.addEventListener('keydown', handleKey, true);
    removeListenersRef.current = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      window.removeEventListener('keydown', handleKey, true);
    };
  }

  // The tabs changed under a live drag (the note was rewritten on disk): its indices no longer mean anything.
  useEffect(() => {
    if (sessionRef.current && sessionRef.current.namesAtStart !== names) finish(false);
  }, [names]);

  useEffect(() => () => removeListenersRef.current?.(), []);

  return {
    startDrag,
    /** True for the click the browser fires right after a drag's pointerup. */
    shouldSuppressClick: () => suppressClickRef.current,
  };
}
