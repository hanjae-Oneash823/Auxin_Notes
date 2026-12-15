// Pieces shared by the source cards (WebCard, DatabaseCard). Same frame as the vault card
// (rag/SearchTrace.tsx): 1.5px border, packet background, mono caption, shimmer while working.
// See docs/agents/sources-plan.md and the "All three sources side by side" board.
import { useEffect, useState, type ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';

export const SMALL_STYLE = { fontSize: 'var(--font-size-xs)' };
/** Read pages and finished plan steps. */
export const DONE_INK = 'var(--accent-tag)';

interface SourceFrameProps {
  /** For screen readers: what this card is (the cards have no visible title). */
  label: string;
  children: ReactNode;
}

export function SourceFrame({ label, children }: SourceFrameProps) {
  return (
    <section
      aria-label={label}
      data-source-card
      className="mx-9 my-1.5 flex shrink-0 flex-col overflow-hidden rounded-chat border-[1.5px] border-[color-mix(in_srgb,var(--border-strong)_40%,transparent)] bg-[var(--tool-card-bg)] px-2.5 py-1.5 font-mono text-fg-faint"
      style={SMALL_STYLE}
    >
      {children}
    </section>
  );
}

export type StepState = 'active' | 'done' | 'idle';

/** A step's 7px ring: filled in `ink` while active, green once done, hollow otherwise. */
export function StepDot({ state, ink }: { state: StepState; ink: string }) {
  const color = state === 'done' ? DONE_INK : state === 'active' ? ink : 'var(--border-strong)';
  return (
    <span
      aria-hidden
      className="h-[7px] w-[7px] shrink-0 rounded-full border-[1.5px]"
      style={{ borderColor: color, background: state === 'idle' ? 'transparent' : color }}
    />
  );
}

/** The hairline between a card's parts. */
export function Rule() {
  return <div className="my-1.5 border-t border-[color-mix(in_srgb,var(--fg-full)_7%,transparent)]" />;
}

/** How many of `total` items are shown: one more per `stepMs` while `isLive`, all at once
 *  otherwise (a reopened chat, reduced motion). `total` may grow as results arrive. */
export function useReveal(total: number, stepMs: number, isLive: boolean): number {
  const isReduced = useReducedMotion() ?? false;
  const isAnimated = isLive && !isReduced;
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!isAnimated || count >= total) return;
    const timer = window.setTimeout(() => setCount((current) => current + 1), count === 0 ? 0 : stepMs);
    return () => window.clearTimeout(timer);
  }, [isAnimated, count, total, stepMs]);
  return isAnimated ? Math.min(count, total) : total;
}

const COUNT_MS = 700;

interface CountUpProps {
  value: number;
  isLive: boolean;
  delayMs?: number;
}

/** A number that counts up from 0 (ease-out) when it arrives live; keeps the value's decimals. */
export function CountUp({ value, isLive, delayMs = 0 }: CountUpProps) {
  const isReduced = useReducedMotion() ?? false;
  const isAnimated = isLive && !isReduced;
  const [shown, setShown] = useState(isAnimated ? 0 : value);
  useEffect(() => {
    if (!isAnimated) {
      setShown(value);
      return;
    }
    const decimals = Math.min(6, (String(value).split('.')[1] ?? '').length);
    const startsAt = performance.now() + delayMs;
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - startsAt) / COUNT_MS));
      setShown(Number((value * (1 - (1 - progress) ** 3)).toFixed(decimals)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, delayMs, isAnimated]);
  return <>{shown.toLocaleString()}</>;
}
