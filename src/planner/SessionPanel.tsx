import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { CaretDown, Check, Play, SkipForward, Stop, Timer } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { ContextMenu, type ContextMenuItem } from '../ui/ContextMenu';
import { PacketIconButton } from '../layout/SidebarPacket';
import { COLLAPSE, PANEL_EASE } from './plannerMotion';
import { EndSessionPopover } from './EndSessionPopover';
import { formatDuration, formatTimer, lastActivityMs, LONG_SESSION_MS, sessionElapsedMs } from './sessionClock';
import { NO_ARC_COLOR } from '../clock/clockBlocks';
import { selectActiveSession, useSessionStore } from './sessionStore';
import type { SessionNode } from '../db/queries/planner/types';

const TICK_MS = 1000;
const RUNNING_COLOR = 'var(--accent-status-dot)';
const WARNING_COLOR = 'var(--accent-warning)';

/** The Planner area's session controls: a location picker and Start button
 *  when idle, and the live session's title, timer, node progress and
 *  stop once started. Shares its state with the On the clock tab. */
function SessionPanelBody() {
  const { locations, sessionNodes, start, end, finishNode, markIncomplete } = useSessionStore();
  const sessions = useSessionStore((state) => state.sessions);
  const active = selectActiveSession({ sessions });
  const [locationId, setLocationId] = useState<string | null>(null);
  /** Where the location menu opens (under the picker); null = closed. */
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  /** Where the "end at…" popover opens; null = closed. */
  const [endMenuAt, setEndMenuAt] = useState<{ x: number; y: number; yAbove: number } | null>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const [nowMs, setNowMs] = useState(Date.now);
  const isRunning = active !== null;

  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [isRunning]);

  if (!active) {
    const selected = locations.find((location) => location.id === locationId);
    const locationItems: ContextMenuItem[] = locations.map((location) => ({
      label: location.name,
      icon: location.id === locationId ? <Check size={ICON_SIZE.sm} /> : <span className="w-3" />,
      onSelect: () => setLocationId(location.id),
    }));
    return (
      <div className="flex items-center gap-1 px-1 pt-1">
        <Timer size={ICON_SIZE.lg} className="ml-1 shrink-0 text-fg-muted" aria-hidden />
        <button
          type="button"
          disabled={locations.length === 0}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setMenuAt({ x: box.left, y: box.bottom + 2 });
          }}
          title="session location"
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-tab px-2 py-1 text-left text-fg-muted transition-colors duration-panel ease-panel enabled:hover:bg-border-subtle enabled:hover:text-fg-prominent disabled:opacity-50"
          style={{ fontSize: 'var(--font-size-md)' }}
        >
          <span className="min-w-0 flex-1 truncate">
            new session{selected ? <span className="text-fg-prominent"> @{selected.name}</span> : locations.length === 0 ? ' · no locations' : ''}
          </span>
          <CaretDown size={ICON_SIZE.xs} weight="bold" className="shrink-0" />
        </button>
        {menuAt && (
          <ContextMenu
            x={menuAt.x}
            y={menuAt.y}
            items={locationItems}
            onClose={() => setMenuAt(null)}
          />
        )}
        <PacketIconButton
          title={selected ? `start session @${selected.name}` : 'pick a location to start'}
          onClick={() => { if (selected) { void start(selected.id); setLocationId(null); } }}
          isDisabled={!selected}
          color={RUNNING_COLOR}
        >
          <Play size={ICON_SIZE.md} weight="fill" />
        </PacketIconButton>
      </div>
    );
  }

  const mine = sessionNodes.filter((node) => node.sessionId === active.id);
  const doing = mine.filter((node) => node.status === 'in_progress');
  const doneCount = mine.filter((node) => node.status === 'done').length;
  const wallMs = active.actualStart ? Date.now() - Date.parse(active.actualStart) : 0;
  const isLong = wallMs > LONG_SESSION_MS;
  /** Opens the end-at popover under the stop buttons. */
  const openEndMenu = () => {
    const box = controlsRef.current?.getBoundingClientRect();
    if (box) setEndMenuAt({ x: box.right - 220, y: box.bottom + 4, yAbove: box.top - 4 });
  };

  return (
    <div className="mt-1.5 flex flex-col gap-1.5 border-t border-border-subtle px-2 pb-1.5 pt-2">
      <div className="flex items-baseline gap-1.5">
        <span className="min-w-0 flex-1 truncate font-semibold text-fg-prominent" style={{ fontSize: 'var(--font-size-xs)' }} title={active.title}>
          {active.title}
        </span>
      </div>

      <div className="flex items-center justify-between">
        {/* Seven-segment readout: a faint all-8s ghost behind the digits, like the unlit segments of an LCD. */}
        <span
          className="relative leading-none"
          // Tinted toward the live-status green, like a backlit LCD.
          style={{ color: 'color-mix(in srgb, var(--fg-prominent) 75%, var(--accent-status-dot))', fontFamily: 'var(--font-family-clock)', fontSize: 'calc(var(--font-size-xl) * 1.2)', fontWeight: 400 }}
        >
          <span aria-hidden className="absolute inset-0 opacity-[0.12]">
            {formatTimer(sessionElapsedMs(active, nowMs)).replace(/\d/g, '8')}
          </span>
          <span className="relative">{formatTimer(sessionElapsedMs(active, nowMs))}</span>
        </span>
        <div ref={controlsRef} className="flex items-center gap-0.5">
          <PacketIconButton title="end session now" onClick={() => void end('completed')}>
            <Stop size={ICON_SIZE.md} weight="fill" />
          </PacketIconButton>
          <PacketIconButton title="end session at…" onClick={openEndMenu}>
            <CaretDown size={ICON_SIZE.xs} weight="bold" />
          </PacketIconButton>
        </div>
      </div>

      {isLong && (
        <button
          type="button"
          onClick={openEndMenu}
          className="rounded-row px-2 py-1 text-left transition-colors duration-panel ease-panel hover:bg-border-subtle"
          style={{ fontSize: 'var(--font-size-xs)', color: WARNING_COLOR }}
        >
          Running {formatDuration(wallMs / 60_000)} — did you stop earlier?
        </button>
      )}
      {endMenuAt && active.actualStart && (
        <EndSessionPopover
          x={endMenuAt.x}
          y={endMenuAt.y}
          yAbove={endMenuAt.yAbove}
          startIso={active.actualStart}
          lastActivityMs={lastActivityMs(mine)}
          onEnd={(endTime) => { setEndMenuAt(null); void end('completed', endTime); }}
          onClose={() => setEndMenuAt(null)}
        />
      )}

      <AnimatePresence initial={false}>
      {doing.map((node, index) => (
        <motion.div key={node.nodeId} {...COLLAPSE} className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: node.arcColor ?? NO_ARC_COLOR }} />
          <span className="min-w-0 flex-1 truncate text-fg-prominent" style={{ fontSize: 'var(--font-size-sm)' }} title={node.title}>{node.title}</span>
          <PacketIconButton title="finish node" color={RUNNING_COLOR} onClick={() => void finishNode(active.id, node.nodeId)}>
            <Check size={ICON_SIZE.md} weight="bold" />
          </PacketIconButton>
          <PacketIconButton title="skip node (mark incomplete)" onClick={() => void markIncomplete(active.id, node.nodeId)}>
            <SkipForward size={ICON_SIZE.md} weight="fill" />
          </PacketIconButton>
          {/* The progress bar ends the first current task's line, after its buttons. */}
          {index === 0 && <SegmentedProgress nodes={mine} doneCount={doneCount} className="ml-1 w-16 shrink-0" />}
        </motion.div>
      ))}
      </AnimatePresence>

      {/* No current task: the bar gets its own full-width line. */}
      <AnimatePresence initial={false}>
        {doing.length === 0 && mine.length > 0 && (
          <motion.div key="progress" {...COLLAPSE} className="pt-1.5">
            <SegmentedProgress nodes={mine} doneCount={doneCount} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface SegmentedProgressProps {
  nodes: readonly Pick<SessionNode, 'nodeId' | 'title' | 'status'>[];
  doneCount: number;
  className?: string;
}

/** One segment per node: done = running color, in progress = a faint wash
 *  of it, the rest empty. The count reads off the bar itself. */
function SegmentedProgress({ nodes, doneCount, className = '' }: SegmentedProgressProps) {
  return (
    <div className={`flex gap-0.5 ${className}`} role="img" aria-label={`${doneCount} of ${nodes.length} nodes done`}>
      {nodes.map((node) => (
        <span
          key={node.nodeId}
          title={node.title}
          className="h-1 min-w-0 flex-1 rounded-full transition-colors duration-panel ease-panel"
          style={{
            background:
              node.status === 'done'
                ? RUNNING_COLOR
                : node.status === 'in_progress'
                  ? `color-mix(in srgb, ${RUNNING_COLOR} 35%, var(--border-subtle))`
                  : 'var(--border-subtle)',
          }}
        />
      ))}
    </div>
  );
}

/** Fades the idle picker and the live session into each other when a session starts or ends. */
export function SessionPanel() {
  const isLive = useSessionStore((state) => selectActiveSession({ sessions: state.sessions }) !== null);
  return (
    <MotionConfig reducedMotion="user">
      <motion.div key={isLive ? 'live' : 'idle'} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: PANEL_EASE }}>
        <SessionPanelBody />
      </motion.div>
    </MotionConfig>
  );
}
