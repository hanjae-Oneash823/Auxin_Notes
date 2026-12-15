import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ulid } from 'ulid';
import { CalendarBlank, ListChecks, type Icon } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import type { PlannerNode, Pool } from '../db/queries/planner/types';
import { ConfirmModal } from './ConfirmModal';
import { NodeRow } from './NodeRow';
import { NewNodeButton } from './NewNodeButton';
import { DashboardQuickInput, type QuickCapture, type SprintRequest } from './DashboardQuickInput';
import { FlyingCard, type FlightRect } from './FlyingCard';
import { KEY_TARGETS, POOL_ORDER, POOL_STYLES, type MoveKey } from './dashboardPools';
import { currentEvents, poolNodes } from './hotLogic';
import { MISSED_COLOR, OVERDUE_COLOR, isOverdue, plannedDateOf, todayKey } from './nodeDerived';
import { usePlannerStore } from './plannerStore';
import { NO_ARC_COLOR, TaskRow } from './TaskRow';
import { TWO_UP_GRID_STYLE } from './plannerStyles';
import { NodeDetailPanel } from './NodeDetailPanel';

const UNDO_MS = 5000;

/** A section title in the same style as the Sprints header: bold icon, title, faint count. */
function SectionHeader({ Icon, title, count }: { Icon: Icon; title: string; count: number }) {
  return (
    <header className="flex items-center gap-2 px-1 pb-1">
      <Icon size={ICON_SIZE.lg} weight="bold" className="text-fg-prominent" />
      <h3 className="font-semibold text-fg-prominent" style={{ fontSize: 'var(--font-size-md)' }}>{title}</h3>
      <span className="text-fg-faint tabular-nums" style={{ fontSize: 'var(--font-size-sm)' }}>({count})</span>
    </header>
  );
}
/** The big task count on each bin button. */
/** Floor for a bin's share of the proportion bar, so an empty bin stays readable and droppable. */
const BIN_MIN_WIDTH_PX = 88;
/** A new task's card flying from the quick input to its real row; `id` is that row's (pre-generated) node id. */
interface Flight {
  id: string;
  title: string;
  pool: Pool;
  arcId: string | null;
  from: FlightRect;
}

/** Until the real row exists, the card heads for just under the target pool's header. */
const LANDING_OFFSET_PX = 46;
const LANDING_MARGIN_PX = 16;
/** How far the insertion line sits off the row edge it marks. */
const SLOT_LINE_GAP_PX = 3;
const SLOT_LINE_PX = 2;
/** Where a dragged task would land in Now, and the drop marker's box relative to the list. */
interface NowSlot { index: number; left: number; top: number; width: number; height: number }
/** Gap under the bar when the target pool's panel can't be found. */
const HIDDEN_POOL_DROP_PX = 28;

interface LastMove {
  /** Only keys the toast animation. */
  id: string;
  title: string;
  from: Pool;
  to: Pool;
}

/** The dashboard: a quick input over the three pools, backed by the planner store. Type `@later`, drag a row across, press ↑ / ↓, or use the row buttons to move tasks. */
interface DashboardViewProps {
  selectedId: string | null;
  onSelect: (id: string) => void;
  onNewNode: () => void;
  /** Opens the full edit form for a node. */
  onEdit: (node: PlannerNode) => void;
  /** Where the quick-add row is rendered: PlannerView's pinned header, so it stays put while the page scrolls. */
  toolbarSlot: HTMLElement | null;
  /** Set when a sprint is clicked in the sprint box, to start typing a task into it. */
  sprintRequest: SprintRequest | null;
}

export function DashboardView({ selectedId, onSelect, onNewNode, onEdit, toolbarSlot, sprintRequest }: DashboardViewProps) {
  const { nodes, arcs, addNode, editNode, setCompleted, removeNode, reorderNodes } = usePlannerStore();
  /** Where a card dragged over Now would be inserted: its index among the other Now rows, and the line's top offset in the panel. */
  const [nowSlot, setNowSlot] = useState<NowSlot | null>(null);
  const shouldReduceMotion = useReducedMotion();
  const [flights, setFlights] = useState<readonly Flight[]>([]);
  /** The bin whose tasks the list shows. */
  const [activePool, setActivePool] = useState<Pool>('now');
  const [pendingDelete, setPendingDelete] = useState<PlannerNode | null>(null);
  const [dragPool, setDragPool] = useState<Pool | null>(null);
  const [previewPool, setPreviewPool] = useState<Pool | null>(null);
  const [lastMove, setLastMove] = useState<LastMove | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  /** The bin buttons (drop targets, and where a new card lands when its bin isn't showing) and the visible list. */
  const binRefs = useRef<Partial<Record<Pool, HTMLElement | null>>>({});
  const listRef = useRef<HTMLElement | null>(null);
  const toastCount = useRef(0);

  // Auto-dismiss the undo toast.
  useEffect(() => {
    if (!lastMove) return;
    const timer = window.setTimeout(() => setLastMove(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [lastMove]);

  // Keep keyboard focus on a row after it jumps columns.
  useEffect(() => {
    if (!focusId) return;
    document.querySelector<HTMLElement>(`[data-task-id="${focusId}"]`)?.focus();
    setFocusId(null);
  }, [focusId, nodes]);

  const isInside = (element: HTMLElement | null | undefined, x: number, y: number) => {
    const rect = element?.getBoundingClientRect();
    return rect !== undefined && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  };
  const isOverList = (x: number, y: number) => isInside(listRef.current, x, y);

  /** The bin under the pointer: a bin button, or the showing list (its own bin). */
  function poolAt(x: number, y: number): Pool | null {
    return POOL_ORDER.find((pool) => isInside(binRefs.current[pool], x, y)) ?? (isOverList(x, y) ? activePool : null);
  }

  const nowIds = () => poolNodes(nodes, 'now').map((node) => node.id);

  /** Where a card released at screen height `y` would slot into Now, ignoring the card itself. */
  function nowSlotAt(x: number, y: number, draggedId: string): NowSlot | null {
    const panel = listRef.current;
    if (!panel) return null;
    const box = panel.getBoundingClientRect();
    const rects = [...panel.querySelectorAll<HTMLElement>('[data-task-id]')]
      .filter((row) => row.dataset.taskId !== draggedId)
      .map((row) => row.getBoundingClientRect());
    if (rects.length === 0) return { index: 0, left: 0, top: LANDING_OFFSET_PX, width: box.width, height: SLOT_LINE_PX };
    // Reading order: the slot is before the first card on a lower line, or left of the pointer's x on its own line.
    const found = rects.findIndex((rect) => y < rect.top || (y <= rect.bottom && x < rect.left + rect.width / 2));
    const index = found === -1 ? rects.length : found;
    const isSingleColumn = rects.every((rect) => rect.left === rects[0].left);
    const target = rects[Math.min(index, rects.length - 1)];
    const isAfter = index === rects.length;
    if (isSingleColumn) {
      const edge = isAfter ? target.bottom + SLOT_LINE_GAP_PX : target.top - SLOT_LINE_GAP_PX;
      return { index, left: 0, top: edge - box.top, width: box.width, height: SLOT_LINE_PX };
    }
    // Two-up grid: a vertical bar in the gap beside the card the task would land before (or after the last).
    const edge = isAfter ? target.right + SLOT_LINE_GAP_PX : target.left - SLOT_LINE_GAP_PX;
    return { index, left: edge - box.left - SLOT_LINE_PX / 2, top: target.top - box.top, width: SLOT_LINE_PX, height: target.height };
  }

  /** Puts a task in Now at `index` among the others (past the end appends) and saves the whole ranking. */
  async function placeInNow(task: PlannerNode, index: number) {
    const others = nowIds().filter((id) => id !== task.id);
    const ordered = [...others.slice(0, index), task.id, ...others.slice(index)];
    if (task.pool === 'now' && ordered.join() === nowIds().join()) return;
    if (task.pool !== 'now') {
      await editNode(task.id, { pool: 'now' });
      setLastMove({ id: task.id, title: task.title, from: task.pool, to: 'now' });
    }
    await reorderNodes(ordered);
  }

  function moveTask(task: PlannerNode, to: Pool) {
    if (task.pool === to) return;
    if (to === 'now') {
      void placeInNow(task, Infinity);
      return;
    }
    void editNode(task.id, { pool: to });
    setLastMove({ id: task.id, title: task.title, from: task.pool, to });
  }

  /** Alt+↑/↓ on a Now card: one rank up or down. */
  function nudgeInNow(task: PlannerNode, step: -1 | 1) {
    const ids = nowIds();
    const from = ids.indexOf(task.id);
    const to = from + step;
    if (from === -1 || to < 0 || to >= ids.length) return;
    const ordered = [...ids];
    [ordered[from], ordered[to]] = [ordered[to], ordered[from]];
    void reorderNodes(ordered);
    setFocusId(task.id);
  }

  function undo() {
    if (!lastMove) return;
    void editNode(lastMove.id, { pool: lastMove.from });
    setLastMove(null);
  }

  function onKeyDown(event: React.KeyboardEvent, task: PlannerNode) {
    if (event.target !== event.currentTarget) return;
    if (event.altKey && task.pool === 'now' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      nudgeInNow(task, event.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    const target = KEY_TARGETS[task.pool][event.key as MoveKey];
    if (!target) return;
    event.preventDefault();
    moveTask(task, target);
    setFocusId(task.id);
  }

  function saveCapture({ title, pool, arcId, projectId, sprintId }: QuickCapture, id: string = ulid()) {
    toastCount.current += 1;
    setActivePool(pool);
    const rankedIds = nowIds();
    void (async () => {
      await addNode({ id, title, pool, arcId, projectId, sprintId });
      if (pool === 'now') await reorderNodes([...rankedIds, id]);
    })();
    setLastMove({ id: `added-${toastCount.current}`, title, from: pool, to: pool });
  }

  /** Saves right away under a known id and sends a card from the bar to that row, which opens up in its pool as the card arrives. */
  function capture(input: QuickCapture) {
    const { fromRect, pool, title, arcId } = input;
    if (!fromRect || shouldReduceMotion) {
      saveCapture(input);
      return;
    }
    const id = ulid();
    // Show the bin it goes to, so the card lands on its real row.
    setActivePool(pool);
    const from = { x: fromRect.left, y: fromRect.top, w: fromRect.width, h: fromRect.height };
    setFlights((current) => [...current, { id, title, pool, arcId, from }]);
    saveCapture(input, id);
  }

  /** Where a card heads before its real row exists. */
  function fallbackRect({ pool, from }: Flight): FlightRect {
    const panel = (pool === activePool ? listRef.current : binRefs.current[pool])?.getBoundingClientRect();
    const target = panel
      ? { x: panel.left + 12, y: panel.top + LANDING_OFFSET_PX, w: Math.min(panel.width - 24, from.w), h: from.h }
      : { x: from.x, y: from.y + from.h + HIDDEN_POOL_DROP_PX, w: from.w, h: from.h };
    return { ...target, y: Math.max(LANDING_MARGIN_PX, Math.min(target.y, window.innerHeight - from.h - LANDING_MARGIN_PX)) };
  }

  const land = (id: string) => setFlights((current) => current.filter((flight) => flight.id !== id));
  const arrivingIds = new Set(flights.map((flight) => flight.id));

  const litPool = dragPool ?? previewPool;
  const events = currentEvents(nodes);
  const activeItems = poolNodes(nodes, activePool);
  const activeStyle = POOL_STYLES[activePool];
  const totalCount = POOL_ORDER.reduce((sum, pool) => sum + poolNodes(nodes, pool).length, 0);

  /** One segment of the proportion bar: width tracks its share of all tasks (floored at BIN_MIN_WIDTH_PX); switches the list to that bin and takes dropped cards. */
  function renderBin(pool: Pool) {
    const { label, color } = POOL_STYLES[pool];
    const isActive = pool === activePool;
    const isLit = litPool === pool && !isActive;
    const count = poolNodes(nodes, pool).length;
    return (
      <button
        key={pool}
        ref={(element) => { binRefs.current[pool] = element; }}
        type="button"
        aria-pressed={isActive}
        onClick={() => setActivePool(pool)}
        className={`flex h-6 items-center gap-1.5 truncate px-2 text-left first:rounded-l-[6px] last:rounded-r-[6px] transition-[flex-grow,opacity,background-color] duration-panel ease-panel ${isActive || isLit ? 'opacity-100' : 'opacity-60 hover:opacity-90'}`}
        style={{
          flexGrow: totalCount === 0 ? 1 : count, flexShrink: 1, flexBasis: 0, minWidth: BIN_MIN_WIDTH_PX, fontSize: 'var(--font-size-xs)',
          // Filled bar: black text on the full color; on the dim tint, a brightened color reads instead.
          background: isActive || isLit ? color : `color-mix(in srgb, ${color} 30%, transparent)`,
          color: isActive || isLit ? '#000' : `color-mix(in srgb, ${color} 75%, white)`,
        }}
      >
        <span className="font-semibold uppercase tracking-[0.14em]">{label}</span>
        <span className="tabular-nums opacity-70">{count}</span>
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {toolbarSlot &&
        createPortal(
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <DashboardQuickInput onCommit={capture} onPreviewPool={setPreviewPool} sprintRequest={sprintRequest} />
            </div>
            <NewNodeButton onClick={onNewNode} />
          </div>,
          toolbarSlot,
        )}

      {events.length > 0 && (
        <section className="flex flex-col gap-1.5 px-3.5">
          <SectionHeader Icon={CalendarBlank} title="Events" count={events.length} />
          <AnimatePresence initial={false}>
            {events.map((node) => (
              <div key={node.id} className="flex flex-col gap-1.5">
                <NodeRow
                  node={node}
                  badge={(plannedDateOf(node) ?? '') < todayKey() ? { label: plannedDateOf(node) ?? '', color: isOverdue(node) ? OVERDUE_COLOR : MISSED_COLOR } : undefined}
                  isSelected={node.id === selectedId}
                  onSelect={() => onSelect(node.id)}
                  onToggle={() => void setCompleted(node.id, !node.isCompleted)}
                />
                {node.id === selectedId && (
                  <div data-keep-selection className="pb-2 pl-9 pr-2.5">
                    <NodeDetailPanel node={node} isInline onEdit={() => onEdit(node)} onClose={() => onSelect(node.id)} />
                  </div>
                )}
              </div>
            ))}
          </AnimatePresence>
        </section>
      )}

      <section className="flex flex-col">
      <div className="px-3.5">
        <SectionHeader Icon={ListChecks} title="Tasks" count={totalCount} />
      </div>

      {/* Pinned under the tab bar: the bin scoreboard stays put while the list scrolls. */}
      <nav aria-label="Bins" className="sticky top-[var(--planner-header-h,0px)] z-20 flex gap-1 bg-bg px-3.5 pb-3 pt-1.5">
        {POOL_ORDER.map(renderBin)}
      </nav>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={activePool}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.14, ease: 'easeOut' }}
          className="flex flex-col gap-3 px-3.5"
        >
          <section ref={listRef} className="relative grid items-start gap-1.5" style={TWO_UP_GRID_STYLE}>
            {activePool === 'now' && nowSlot && (
              <div aria-hidden className="pointer-events-none absolute z-10 rounded-full" style={{ left: nowSlot.left, top: nowSlot.top, width: nowSlot.width, height: nowSlot.height, background: activeStyle.color }} />
            )}
            {activeItems.length === 0 && <p className="col-span-full py-8 text-center text-fg-faint">{activeStyle.emptyText}</p>}
            <AnimatePresence initial={false} mode="popLayout">
              {activeItems.map((task, index) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  rank={activePool === 'now' ? index + 1 : undefined}
                  isArriving={arrivingIds.has(task.id)}
                  isSelected={task.id === selectedId}
                  onSelect={() => onSelect(task.id)}
                  onToggle={() => void setCompleted(task.id, !task.isCompleted)}
                  onMove={(to) => moveTask(task, to)}
                  onEdit={() => onEdit(task)}
                  onDelete={() => setPendingDelete(task)}
                  onKeyDown={(event) => onKeyDown(event, task)}
                  onDrag={(x, y) => {
                    const over = poolAt(x, y);
                    setDragPool(over);
                    const slot = over === 'now' && activePool === 'now' && isOverList(x, y) ? nowSlotAt(x, y, task.id) : null;
                    setNowSlot((current) => (current?.index === slot?.index && current?.left === slot?.left && current?.top === slot?.top ? current : slot));
                  }}
                  onDrop={(x, y) => {
                    setDragPool(null);
                    setNowSlot(null);
                    const target = poolAt(x, y);
                    if (target === 'now' && activePool === 'now' && isOverList(x, y)) void placeInNow(task, nowSlotAt(x, y, task.id)?.index ?? Infinity);
                    else if (target) moveTask(task, target);
                  }}
                />
              ))}
            </AnimatePresence>
          </section>
        </motion.div>
      </AnimatePresence>
      </section>

      {flights.map((flight) => (
        <FlyingCard
          key={flight.id}
          nodeId={flight.id}
          title={flight.title}
          dotColor={arcs.find((candidate) => candidate.id === flight.arcId)?.colorHex ?? NO_ARC_COLOR}
          from={flight.from}
          getFallback={() => fallbackRect(flight)}
          onDone={() => land(flight.id)}
        />
      ))}

      {pendingDelete && (
        <ConfirmModal
          title="Delete task?"
          body={`“${pendingDelete.title}” and its subtasks will be deleted for good.`}
          confirmLabel="Delete"
          isDanger
          onConfirm={() => {
            void removeNode(pendingDelete.id);
            setPendingDelete(null);
          }}
          onCancel={() => setPendingDelete(null)}
        />
      )}

      {createPortal(
      <AnimatePresence>
        {lastMove && (
          <motion.div
            key={lastMove.id + lastMove.to}
            initial={{ opacity: 0, x: '-50%', y: 12 }}
            animate={{ opacity: 1, x: '-50%', y: 0 }}
            exit={{ opacity: 0, x: '-50%', y: 8 }}
            className="fixed bottom-24 left-[var(--planner-center-x,50%)] z-50 flex items-center gap-3 rounded-tab border border-border-strong bg-bg px-4 py-2 text-fg-prominent shadow-lg"
          >
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: POOL_STYLES[lastMove.to].color }} />
            <span className="max-w-[20rem] truncate">
              {lastMove.from === lastMove.to ? 'Added' : 'Moved'} “{lastMove.title}” to {POOL_STYLES[lastMove.to].label}
            </span>
            {lastMove.from !== lastMove.to && <button type="button" onClick={undo} className="text-accent-link hover:text-fg-prominent">Undo</button>}
          </motion.div>
        )}
      </AnimatePresence>,
      document.body,
      )}
    </div>
  );
}
