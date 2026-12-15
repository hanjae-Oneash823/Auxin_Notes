import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion, type Transition } from 'framer-motion';
import { DotsThree, Play } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { ContextMenu, type ContextMenuItem } from '../ui/ContextMenu';
import type { PlannerNode, Pool } from '../db/queries/planner/types';
import { NodeDetailPanel } from './NodeDetailPanel';
import { MOVE_BUTTONS, POOL_STYLES } from './dashboardPools';
import { dueLabel, todayKey } from './nodeDerived';
import { CARD_DRAG_BACKGROUND, CARD_SURFACE_CLASS } from './plannerStyles';
import { PANEL_EASE } from './plannerMotion';
import { usePlannerStore } from './plannerStore';
import { selectActiveSession, useSessionStore } from './sessionStore';
import { DOING_TINT, DoingChip, DoingRing } from './DoingIndicator';

const SPRING = { type: 'spring', stiffness: 520, damping: 38 } as const;
/** How long a new row takes to open up, so the list grows while its flying card arrives. */
export const GROW_S = 0.35;
export const NO_ARC_COLOR = '#9a9a9a';
const META_STYLE = { fontSize: 'var(--font-size-xs)' };
/** Finishing plays in place (check draws, title strikes through) for this long before the task is saved as done and leaves. */
const FINISH_HOLD_MS = 620;
const CHECK_DRAW = { duration: 0.32, ease: PANEL_EASE } as const;
const STRIKE = { duration: 0.38, delay: 0.12, ease: PANEL_EASE } as const;
/** The check circle's squeeze-and-release as it fills. */
const CHECK_POP = { scale: [1, 0.78, 1.12, 1] };
const CHECK_POP_TRANSITION: Transition = { duration: 0.42, times: [0, 0.3, 0.7, 1], ease: 'easeOut' };
/** Leaving: lift, shrink and fade while popLayout lets the cards behind slide into the gap at the same time. */
const CARD_EXIT = { opacity: 0, scale: 0.94, y: -6, filter: 'blur(2px)', transition: { duration: 0.3, ease: PANEL_EASE } } as const;
const ICON_BUTTON = 'flex h-6 w-6 items-center justify-center rounded-row text-fg-faint transition-colors duration-panel ease-panel hover:bg-border-subtle hover:text-fg-prominent';

interface TaskRowProps {
  /** AnimatePresence's popLayout measures the leaving card through this. */
  ref?: React.Ref<HTMLDivElement>;
  task: PlannerNode;
  /** 1-based position, shown for Now rows (the list is a ranking). */
  rank?: number;
  /** True while this new task's card is still flying in: the row opens up but stays invisible until the card lands on it. */
  isArriving: boolean;
  /** Selected rows expand in place to their details. */
  isSelected: boolean;
  onSelect: () => void;
  onToggle: () => void;
  onMove: (to: Pool) => void;
  onEdit: () => void;
  onDelete: () => void;
  onKeyDown: (event: React.KeyboardEvent) => void;
  onDrag: (x: number, y: number) => void;
  onDrop: (x: number, y: number) => void;
}

/** One task as a quiet list row: check, title, then only the meta that applies (arc, subtasks, due).
 *  Hover shows Do now and a ⋯ menu; a click expands the row to its details; a double-click renames. */
export function TaskRow({ ref, task, rank, isArriving, isSelected, onSelect, onToggle, onMove, onEdit, onDelete, onKeyDown, onDrag, onDrop }: TaskRowProps) {
  const { arcs, projects, editNode } = usePlannerStore();
  const project = projects.find((candidate) => candidate.id === task.projectId);
  const arc = arcs.find((candidate) => candidate.id === (task.arcId ?? project?.arcId));
  const color = arc?.colorHex ?? NO_ARC_COLOR;
  const isSomeday = task.pool === 'someday';
  /** Releasing a drag also fires a click; that one must not select the row. */
  const didDrag = useRef(false);
  /** While held, the row follows the pointer alone: layout tracking would re-measure it on every move and creep it upward. */
  const [isDragging, setIsDragging] = useState(false);
  const [draftTitle, setDraftTitle] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  /** Set the moment the check is clicked: the row shows itself done and plays the finish, then actually completes. */
  const [isFinishing, setIsFinishing] = useState(false);
  const finishTimer = useRef<number | undefined>(undefined);
  const prefersReducedMotion = useReducedMotion();
  useEffect(() => () => window.clearTimeout(finishTimer.current), []);
  const isDone = task.isCompleted || isFinishing;

  function toggle() {
    if (task.isCompleted || prefersReducedMotion) { onToggle(); return; }
    if (isFinishing) return;
    setIsFinishing(true);
    finishTimer.current = window.setTimeout(onToggle, FINISH_HOLD_MS);
  }
  const sessions = useSessionStore((state) => state.sessions);
  const sessionNodes = useSessionStore((state) => state.sessionNodes);
  const doNow = useSessionStore((state) => state.doNow);
  const active = selectActiveSession({ sessions });
  const doingEntry = active ? sessionNodes.find((entry) => entry.sessionId === active.id && entry.nodeId === task.id && entry.status === 'in_progress') : undefined;
  const isDoing = doingEntry !== undefined;
  /** A session works on one node at a time, so while any node is in progress nothing else can be started. */
  const isSessionBusy = active !== null && sessionNodes.some((entry) => entry.sessionId === active.id && entry.status === 'in_progress');
  const canDoNow = active !== null && !isSessionBusy && !task.isCompleted;

  const menuItems: ContextMenuItem[] = [
    { label: 'Move to', submenu: MOVE_BUTTONS[task.pool].map((pool) => ({ label: POOL_STYLES[pool].label, onSelect: () => onMove(pool) })) },
    { label: 'Rename', onSelect: () => setDraftTitle(task.title) },
    { label: 'Edit…', onSelect: onEdit },
    { label: 'Delete', danger: true, onSelect: onDelete },
  ];

  function commitTitle() {
    const title = draftTitle?.trim();
    setDraftTitle(null);
    if (title && title !== task.title) void editNode(task.id, { title });
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter') { event.preventDefault(); onSelect(); return; }
    if (event.key === 'x') { event.preventDefault(); toggle(); return; }
    onKeyDown(event);
  }

  return (
    <motion.div
      ref={ref}
      layoutId={task.id}
      exit={CARD_EXIT}
      layout={isArriving ? 'position' : !isDragging}
      initial={isArriving ? { height: 0 } : undefined}
      animate={isArriving ? { height: 'auto' } : undefined}
      drag={draftTitle === null}
      dragSnapToOrigin
      dragMomentum={false}
      dragElastic={0.15}
      whileDrag={{ scale: 1.02, zIndex: 50, boxShadow: '0 10px 28px rgba(0,0,0,0.45)', cursor: 'grabbing', backgroundColor: CARD_DRAG_BACKGROUND }}
      transition={isArriving ? { ...SPRING, height: { duration: GROW_S, ease: 'easeOut' } } : SPRING}
      onDragStart={() => { didDrag.current = true; setIsDragging(true); }}
      onDrag={(event) => onDrag((event as PointerEvent).clientX, (event as PointerEvent).clientY)}
      onDragEnd={(event) => {
        setIsDragging(false);
        onDrop((event as PointerEvent).clientX, (event as PointerEvent).clientY);
      }}
      data-task-id={task.id}
      style={{ visibility: isArriving ? 'hidden' : undefined, ...(isDoing && !isDone ? DOING_TINT : undefined) }}
      className={`${CARD_SURFACE_CLASS} transition-colors duration-panel ease-panel`}
    >
      <div
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onClick={() => {
          if (didDrag.current) didDrag.current = false;
          else onSelect();
        }}
        onContextMenu={(event) => { event.preventDefault(); setMenu({ x: event.clientX, y: event.clientY }); }}
        className={`group relative flex cursor-grab items-center gap-3 rounded-[7px] px-2.5 outline-none focus-visible:ring-1 focus-visible:ring-border-strong py-2 ${isSelected ? 'bg-border-subtle' : 'hover:bg-border-subtle'}`}
      >
        {rank !== undefined && <span className="w-4 shrink-0 text-right tabular-nums text-fg-faint" style={META_STYLE}>{rank}</span>}
        <motion.button
          type="button"
          aria-label={task.isCompleted ? 'mark not done' : 'mark done'}
          onClick={(event) => { event.stopPropagation(); toggle(); }}
          animate={isFinishing ? CHECK_POP : undefined}
          transition={CHECK_POP_TRANSITION}
          className="relative flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors duration-200 ease-out"
          style={{ borderColor: isDoing && !isDone ? 'transparent' : color, background: isDone ? color : 'transparent' }}
        >
          {isDoing && !isDone && <DoingRing />}
          {isDone && (
            <svg aria-hidden viewBox="0 0 12 12" className="h-2.5 w-2.5">
              <motion.path d="M2.5 6.4 L5 8.8 L9.6 3.6" fill="none" stroke="#000" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: isFinishing ? 0 : 1 }} animate={{ pathLength: 1 }} transition={CHECK_DRAW} />
            </svg>
          )}
        </motion.button>

        {/* Two lines: title, then meta (arc, subtasks, due, live timer). */}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {draftTitle !== null ? (
          <input
            autoFocus
            value={draftTitle}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setDraftTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitTitle();
              if (event.key === 'Escape') setDraftTitle(null);
            }}
            onBlur={commitTitle}
            onClick={(event) => event.stopPropagation()}
            aria-label="Task title"
            className="min-w-0 border-b border-border-strong bg-transparent text-fg-prominent outline-none"
          />
        ) : (
          <span
            onDoubleClick={(event) => { event.stopPropagation(); setDraftTitle(task.title); }}
            className={`relative min-w-0 truncate transition-colors duration-300 ease-out ${isDone ? 'text-fg-faint' : isSomeday ? 'text-fg-muted' : 'text-fg-prominent'}`}
          >
            {task.title}
            {isDone && <motion.span aria-hidden className="pointer-events-none absolute left-0 right-0 top-1/2 h-px origin-left bg-current" initial={{ scaleX: isFinishing ? 0 : 1 }} animate={{ scaleX: 1 }} transition={STRIKE} />}
            {task.importanceLevel === 1 && <span className="ml-1.5 text-accent-warning" aria-label="important">★</span>}
          </span>
        )}
        {/* Always rendered, so every card is two lines tall and the grid rows line up. */}
        <div className="flex min-h-[1.25em] min-w-0 items-center gap-2.5" style={META_STYLE}>
          {arc
            ? (
              <span className="flex min-w-0 shrink items-center gap-1.5 text-fg-muted">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: arc.colorHex }} />
                <span className="truncate">{arc.name}</span>
              </span>
            )
            : <span className="text-fg-faint">no arc</span>}
          {task.subTotal > 0 && <span className="shrink-0 tabular-nums text-fg-faint">{task.subDone}/{task.subTotal}</span>}
          {task.dueAt && <span className="shrink-0 text-fg-faint">{dueLabel(task.dueAt, todayKey())}</span>}
          <AnimatePresence initial={false}>{doingEntry && <DoingChip key="doing" since={doingEntry.timeStarted} />}</AnimatePresence>
        </div>
        </div>

        {/* Always takes its space, so showing on hover never shifts or covers the title. */}
        <span className="flex shrink-0 items-center opacity-0 transition-opacity duration-panel ease-panel focus-within:opacity-100 group-hover:opacity-100">
          {canDoNow && (
            <button type="button" aria-label="do now" title="add to the live session and start it" onClick={(event) => { event.stopPropagation(); void doNow(task.id); }} className={ICON_BUTTON}>
              <Play size={ICON_SIZE.sm} weight="fill" style={{ color: 'var(--accent-status-dot)' }} />
            </button>
          )}
          <button
            type="button"
            aria-label="task actions"
            onClick={(event) => {
              event.stopPropagation();
              const rect = event.currentTarget.getBoundingClientRect();
              setMenu({ x: rect.left, y: rect.bottom });
            }}
            className={ICON_BUTTON}
          >
            <DotsThree size={ICON_SIZE.md} weight="bold" />
          </button>
        </span>

      </div>

      <AnimatePresence initial={false}>
        {isSelected && (
          <motion.div
            key="details"
            data-keep-selection
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onPointerDown={(event) => event.stopPropagation()}
            className="cursor-default overflow-hidden"
          >
            <div className="px-2.5 pb-2.5 pl-9">
              <NodeDetailPanel node={task} isInline onEdit={onEdit} onClose={onSelect} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />}
    </motion.div>
  );
}
