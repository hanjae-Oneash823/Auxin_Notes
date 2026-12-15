import { useEffect, useMemo, useState } from 'react';
import { useHoverTooltip } from '../ui/HoverTooltip';
import { usePlannerStore } from '../planner/plannerStore';
import { useSessionStore } from '../planner/sessionStore';
import { useSleepStore } from '../health/sleepStore';
import { clockBlocks, type ClockBlock, type ClockLane } from './clockBlocks';
import {
  FINISHED_SEGMENT_PERCENT, LIVE_SESSION_BORDER, SESSION_BODY, SESSION_BORDER, UNFINISHED_SEGMENT_PERCENT, darkened, segmentColor,
} from './ClockBlockView';
import { angleFor, pointAt, wedgePath } from './dialGeometry';

const SIZE = 220;
const CENTER = { x: SIZE / 2, y: SIZE / 2 };
/** Slot for the date chip under the time, in viewBox units relative to CENTER (wide enough for any locale's short date). */
const DATE_BOX = { top: 3, width: 80, height: 11 };
/** The rings, outermost first: planned nodes, then work sessions; sleep spans both (as on the strip). */
const RING: Record<ClockLane, { inner: number; outer: number }> = {
  planned: { inner: 84, outer: 102 },
  actual: { inner: 65, outer: 83 },
  sleep: { inner: 65, outer: 102 },
};
/** Per-node bars inside a session wedge: a thinner band centered in the session ring. */
const SEGMENT_INSET = 5;
const HOUR_LABEL_RADIUS = 44;
const LABELED_HOURS = [0, 6, 12, 18];
const HOURS_IN_DAY = 24;
const TICK_LENGTH = 4;
const CLOCK_TICK_MS = 15_000;
const DAY_MS = 86_400_000;
/** Same tones as the strip, which is black in both themes. */
const DIAL_BG = '#000';
// Darker than the planner's --color-bg (#0e0e10), a step above the #000 dial.
const TRACK_COLOR = '#040405';
const DIAL_BORDER = 'rgba(255, 255, 255, 0.06)';
const TICK_COLOR = 'rgba(255, 255, 255, 0.18)';
const LABEL_COLOR = 'rgba(255, 255, 255, 0.45)';
const NOW_COLOR = 'var(--accent-link)';

const startOfDay = (ms: number): number => new Date(ms).setHours(0, 0, 0, 0);

interface WedgeProps {
  block: ClockBlock;
  dayStartMs: number;
  nowMs: number;
}

/** One block as a wedge, colored by the strip's rules: arc color (darkened once past), dark session body with arc-colored node bars, sleep. */
function Wedge({ block, dayStartMs, nowMs }: WedgeProps) {
  const { hoverProps, tooltip } = useHoverTooltip(block.label);
  const dayEndMs = dayStartMs + DAY_MS;
  const clip = (ms: number) => angleFor(Math.min(dayEndMs, Math.max(dayStartMs, ms)), dayStartMs);
  const { inner, outer } = RING[block.lane];
  const isSession = block.lane === 'actual';
  const isPast = block.endMs < nowMs;
  return (
    <>
      <g {...hoverProps} role="img" aria-label={block.label} className="hover:brightness-125">
        <path
          d={wedgePath(CENTER, inner, outer, clip(block.startMs), clip(block.endMs))}
          fill={isSession ? SESSION_BODY : isPast ? darkened(block.color) : block.color}
          stroke={isSession ? (block.isLive ? LIVE_SESSION_BORDER : SESSION_BORDER) : '#000'}
          strokeWidth={isSession ? 1.5 : 1}
        />
        {block.segments.map((segment) => (
          <path
            key={segment.id}
            d={wedgePath(CENTER, inner + SEGMENT_INSET, outer - SEGMENT_INSET, clip(segment.startMs), clip(segment.endMs))}
            fill={segmentColor(segment.color, segment.isFinished ? FINISHED_SEGMENT_PERCENT : UNFINISHED_SEGMENT_PERCENT)}
            className="pointer-events-none"
          />
        ))}
      </g>
      {tooltip}
    </>
  );
}

/** Today as a 24-hour dial, midnight at the top: the clock strip's blocks bent into rings. */
export function ClockDial() {
  const [nowMs, setNowMs] = useState(Date.now);
  const nodes = usePlannerStore((state) => state.nodes);
  const arcs = usePlannerStore((state) => state.arcs);
  const projects = usePlannerStore((state) => state.projects);
  const sessions = useSessionStore((state) => state.sessions);
  const sessionNodes = useSessionStore((state) => state.sessionNodes);
  const sleepEntries = useSleepStore((state) => state.entries);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const dayStartMs = startOfDay(nowMs);
  const blocks = useMemo(
    () => clockBlocks({ nodes, sessions, sessionNodes, sleepEntries, arcs, projects }, dayStartMs, dayStartMs + DAY_MS, nowMs),
    [nodes, sessions, sessionNodes, sleepEntries, arcs, projects, dayStartMs, nowMs],
  );
  const nowAngle = angleFor(nowMs, dayStartMs);
  const handStart = pointAt(CENTER, RING.actual.inner - 2, nowAngle);
  const handEnd = pointAt(CENTER, RING.planned.outer + 4, nowAngle);
  const time = new Date(nowMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const date = new Date(nowMs).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });

  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="block h-full w-full font-mono" role="img" aria-label={`Today's 24-hour clock, ${time}`}>
      <circle cx={CENTER.x} cy={CENTER.y} r={SIZE / 2 - 0.4} fill={DIAL_BG} stroke={DIAL_BORDER} strokeWidth={0.8} />
      <path d={wedgePath(CENTER, RING.planned.inner, RING.planned.outer, 0, Math.PI * 2)} fill={TRACK_COLOR} />
      <path d={wedgePath(CENTER, RING.actual.inner, RING.actual.outer, 0, Math.PI * 2)} fill={TRACK_COLOR} />

      {Array.from({ length: HOURS_IN_DAY }, (_, hour) => {
        const angle = (hour / HOURS_IN_DAY) * Math.PI * 2;
        const from = pointAt(CENTER, RING.actual.inner - 1, angle);
        const to = pointAt(CENTER, RING.actual.inner - 1 - TICK_LENGTH, angle);
        return <line key={hour} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={TICK_COLOR} />;
      })}
      {LABELED_HOURS.map((hour) => {
        const at = pointAt(CENTER, HOUR_LABEL_RADIUS, (hour / HOURS_IN_DAY) * Math.PI * 2);
        return <text key={hour} x={at.x} y={at.y} fill={LABEL_COLOR} fontSize={9} textAnchor="middle" dominantBaseline="central">{hour}</text>;
      })}

      {blocks.map((block) => <Wedge key={block.id} block={block} dayStartMs={dayStartMs} nowMs={nowMs} />)}

      <line x1={handStart.x} y1={handStart.y} x2={handEnd.x} y2={handEnd.y} stroke={NOW_COLOR} strokeWidth={2} strokeLinecap="round" className="pointer-events-none" />
      <text x={CENTER.x} y={CENTER.y - 3} fill="#fff" fontSize={18} fontWeight={600} textAnchor="middle" className="tabular-nums">{time}</text>
      {/* HTML in a foreignObject so the yellow box hugs whatever width the date text has. */}
      <foreignObject x={CENTER.x - DATE_BOX.width / 2} y={CENTER.y + DATE_BOX.top} width={DATE_BOX.width} height={DATE_BOX.height} className="pointer-events-none">
        <div className="flex h-full items-center justify-center">
          <span className="px-[2px] font-semibold leading-tight text-black" style={{ fontSize: 8, background: 'var(--accent-warning)' }}>{date}</span>
        </div>
      </foreignObject>
    </svg>
  );
}
