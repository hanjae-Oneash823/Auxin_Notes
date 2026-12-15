// Math for the 24-hour dial: midnight at the top, time running clockwise.

const DAY_MS = 86_400_000;
const FULL_TURN = Math.PI * 2;
/** A closed ring can't be one SVG arc (start = end), so a full-day wedge stops just short. */
const FULL_RING_GAP = 1e-4;

export interface Point {
  x: number;
  y: number;
}

/** Radians from the top, clockwise, for an instant in the day that starts at `dayStartMs`.
 *  ponytail: assumes a 24h day, so the dial is off by an hour on DST-change days. */
export function angleFor(ms: number, dayStartMs: number): number {
  return ((ms - dayStartMs) / DAY_MS) * FULL_TURN;
}

/** The point at `radius` from `center` in the direction `angle` (0 = up, clockwise). */
export function pointAt(center: Point, radius: number, angle: number): Point {
  return { x: center.x + radius * Math.sin(angle), y: center.y - radius * Math.cos(angle) };
}

/** An SVG path for the ring sector between `inner` and `outer` radius, from angle `from` to `to`. */
export function wedgePath(center: Point, inner: number, outer: number, from: number, to: number): string {
  const end = Math.min(to, from + FULL_TURN - FULL_RING_GAP);
  const largeArc = end - from > Math.PI ? 1 : 0;
  const outerStart = pointAt(center, outer, from);
  const outerEnd = pointAt(center, outer, end);
  const innerEnd = pointAt(center, inner, end);
  const innerStart = pointAt(center, inner, from);
  const f = (n: number) => n.toFixed(3);
  return [
    `M ${f(outerStart.x)} ${f(outerStart.y)}`,
    `A ${outer} ${outer} 0 ${largeArc} 1 ${f(outerEnd.x)} ${f(outerEnd.y)}`,
    `L ${f(innerEnd.x)} ${f(innerEnd.y)}`,
    `A ${inner} ${inner} 0 ${largeArc} 0 ${f(innerStart.x)} ${f(innerStart.y)}`,
    'Z',
  ].join(' ');
}
