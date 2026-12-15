import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { motion, useReducedMotion, type Transition } from 'framer-motion';

/** Same curve as the app's floating chrome (global.css `layer-enter`, `menu-flyout`). */
const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const POP_TRANSITION: Transition = { duration: 0.16, ease: EASE_OUT };

/** Dropdown/menu: fades and drops a few pixels from its anchor. Use inside <AnimatePresence>. */
export const POP_MOTION = {
  initial: { opacity: 0, y: -4, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -4, scale: 0.98 },
  transition: POP_TRANSITION,
} as const;

/**
 * A log entry: new ones rise in while their neighbours glide aside (`layout`). Render lists of these
 * inside <AnimatePresence initial={false}> so only entries added later animate, not the whole list on open.
 */
export const ENTRY_ENTER_MOTION = {
  layout: 'position',
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.32, ease: EASE_OUT },
} as const;

/** Within this many px of the bottom counts as "at the latest entry". */
const PIN_SLACK_PX = 24;

/**
 * Keeps `scrollRef` at the bottom while `isActive`: jumps there whenever `resetKey` changes, then glides
 * down as content grows (a new entry, a loaded image, the composer resizing). Scrolling up lets go;
 * scrolling back to the bottom re-pins.
 */
export function useStickToBottom(scrollRef: RefObject<HTMLElement | null>, isActive: boolean, resetKey: string) {
  const isPinned = useRef(true);

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!isActive || !scroller) return;
    isPinned.current = true;
    scroller.scrollTop = scroller.scrollHeight;
  }, [scrollRef, isActive, resetKey]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!isActive || !scroller) return;
    let lastTop = scroller.scrollTop;
    // Only an upward scroll unpins, so our own smooth scroll (always downward) never does.
    const onScroll = () => {
      const isAtBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < PIN_SLACK_PX;
      if (isAtBottom) isPinned.current = true;
      else if (scroller.scrollTop < lastTop) isPinned.current = false;
      lastTop = scroller.scrollTop;
    };
    const observer = new ResizeObserver(() => {
      if (isPinned.current) scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
    });
    observer.observe(scroller);
    for (const child of scroller.children) observer.observe(child);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', onScroll);
    };
  }, [scrollRef, isActive, resetKey]);
}

const HEIGHT_TRANSITION: Transition = { duration: 0.22, ease: EASE_OUT };

/**
 * Eases its own height to follow its content's. Clips only while moving, so popovers inside
 * (e.g. a drop-up list) can still overflow once it has settled.
 */
export function AutoHeight({ className, children }: { className: string; children: ReactNode }) {
  const innerRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | 'auto'>('auto');
  const [isMoving, setIsMoving] = useState(false);
  const isReduced = useReducedMotion();

  useEffect(() => {
    const inner = innerRef.current;
    if (!inner) return;
    const observer = new ResizeObserver(() => setHeight(inner.offsetHeight));
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  return (
    <motion.div
      initial={false}
      animate={{ height }}
      transition={isReduced ? { duration: 0 } : HEIGHT_TRANSITION}
      onAnimationStart={() => setIsMoving(true)}
      onAnimationComplete={() => setIsMoving(false)}
      style={{ overflow: isMoving ? 'hidden' : 'visible' }}
    >
      <div ref={innerRef} className={className}>{children}</div>
    </motion.div>
  );
}

interface LabModalProps {
  label: string;
  onClose: () => void;
  /** Width and layout classes for the dialog box. */
  className: string;
  children: ReactNode;
}

/** Backdrop + dialog for the lab forms. Fades the backdrop, lifts the dialog in; mount inside <AnimatePresence> to animate out too. */
export function LabModal({ label, onClose, className, children }: LabModalProps) {
  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onMouseDown={onClose}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
    >
      <motion.div
        role="dialog"
        aria-label={label}
        onMouseDown={(event) => event.stopPropagation()}
        className={`rounded-tab border border-border bg-bg shadow-2xl ${className}`}
        style={{ fontSize: 'var(--font-size-md)' }}
        initial={{ opacity: 0, y: 12, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.98 }}
        transition={{ duration: 0.22, ease: EASE_OUT }}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}
