import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { POP_IN } from './plannerMotion';
import { formatDuration } from './sessionClock';

/** Minutes are all the chip shows, so it only needs to re-render a few times a minute. */
const TICK_MS = 15_000;
const MINUTE_MS = 60_000;
const CHIP_COLOR = 'var(--accent-neon-green)';
/** Same size as the check circle it stands in for; the radius keeps the stroke inside the box. */
const RING_PX = 16;
const RING_STROKE = 2;
const RING_RADIUS = (RING_PX - RING_STROKE) / 2;
/** The rest of the track: the chip's green sunk into the background. */
const TRACK_COLOR = 'color-mix(in srgb, var(--accent-neon-green) 22%, var(--color-bg))';

/** Elapsed time on the node the live session is working on: pulsing dot + "24m". */
export function DoingChip({ since }: { since: string | null }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  const startedMs = since ? Date.parse(since) : NaN;
  const label = Number.isNaN(startedMs) ? 'doing' : formatDuration(Math.max(0, nowMs - startedMs) / MINUTE_MS);
  return (
    <motion.span {...POP_IN} exit={{ opacity: 0, scale: 0.4 }} aria-label={`in session, ${label}`} className="flex shrink-0 items-center gap-1 px-1 font-semibold leading-tight tabular-nums text-black" style={{ fontSize: 'var(--font-size-xs)', background: CHIP_COLOR }}>
      <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-black motion-reduce:animate-none" />
      {label}
    </motion.span>
  );
}

/** Stands in for the check circle while in session: a dull track with a neon arc that grows and shrinks as it
 *  travels (keyframes in global.css). Place inside the (relative) check button, whose border goes transparent. */
export function DoingRing() {
  return (
    <svg
      aria-hidden
      width={RING_PX}
      height={RING_PX}
      viewBox={`0 0 ${RING_PX} ${RING_PX}`}
      className="doing-ring pointer-events-none absolute left-1/2 top-1/2"
      style={{ marginLeft: -RING_PX / 2, marginTop: -RING_PX / 2 }}
    >
      <circle cx={RING_PX / 2} cy={RING_PX / 2} r={RING_RADIUS} fill="none" stroke={TRACK_COLOR} strokeWidth={RING_STROKE} />
      <circle className="doing-ring-arc" cx={RING_PX / 2} cy={RING_PX / 2} r={RING_RADIUS} pathLength={100} fill="none" stroke={CHIP_COLOR} strokeWidth={RING_STROKE} strokeLinecap="round" />
    </svg>
  );
}

/** Green wash over an in-session card, layered as an image so it tints whatever the card's own background is (both themes). */
export const DOING_TINT = { '--doing-tint-base': 'color-mix(in srgb, var(--accent-neon-green) 35%, black)', backgroundImage: 'linear-gradient(color-mix(in srgb, var(--doing-tint-base) 30%, transparent), color-mix(in srgb, var(--doing-tint-base) 30%, transparent))' } as const;
