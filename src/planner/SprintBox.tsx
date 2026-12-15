import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, PersonSimpleRun } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { ContextMenu } from '../ui/ContextMenu';
import type { Sprint } from '../db/queries/planner/types';
import { usePlannerStore } from './plannerStore';
import { PlannerSelect, type SelectGroup } from './PlannerSelect';
import { CARD_DRAG_BACKGROUND, CARD_SURFACE_CLASS, FIELD_CLASS, TWO_UP_GRID_STYLE } from './plannerStyles';
import { SPRINT_SOFT_LIMIT, activeSprints, scopeFromValue, sprintColor } from './sprintDerived';
import { sprintAgeDays, sprintOpenTrend } from './sprintTrend';
import { Sparkline } from './Sparkline';
import { todayKey } from './nodeDerived';

/** How long the end-sprint celebration plays before the sprint is actually ended and its row collapses. */
const END_CELEBRATION_MS = 750;

/** `ids` with `id` moved to position `index`. */
const moveTo = (ids: readonly string[], id: string, index: number): string[] => {
  const rest = ids.filter((candidate) => candidate !== id);
  return [...rest.slice(0, index), id, ...rest.slice(index)];
};

interface SprintBoxProps {
  /** Called when a sprint's name is clicked, to start typing a task into it. */
  onPick: (sprint: Sprint) => void;
}

/** The dashboard's box of active sprints: hand-ranked, with progress. Click a name to add a task to it. */
export function SprintBox({ onPick }: SprintBoxProps) {
  const { sprints, nodes, arcs, projects, addSprint, renameSprint, endSprint, reorderSprints } = usePlannerStore();
  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState('');
  const [scope, setScope] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; sprint: Sprint } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; draft: string } | null>(null);
  const [endingId, setEndingId] = useState<string | null>(null);
  const endTimer = useRef<number | undefined>(undefined);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => () => window.clearTimeout(endTimer.current), []);

  const active = activeSprints(sprints);
  const today = todayKey();
  const activeKey = active.map((sprint) => sprint.id).join();
  /** The ranking as shown: updated as soon as a card is dropped, and the saved order otherwise. */
  const [order, setOrder] = useState<string[]>(() => active.map((sprint) => sprint.id));
  useEffect(() => setOrder(activeKey ? activeKey.split(',') : []), [activeKey]);
  const shown = [...order.filter((id) => active.some((sprint) => sprint.id === id)), ...active.map((sprint) => sprint.id).filter((id) => !order.includes(id))];
  /** Drops the dragged card onto the slot of whichever other card is under the pointer. */
  const dropAt = (draggedId: string, point: { x: number; y: number }) => {
    const target = document
      .elementsFromPoint(point.x - window.scrollX, point.y - window.scrollY)
      .map((element) => element.closest<HTMLElement>('[data-sprint-id]')?.dataset.sprintId)
      .find((id) => id && id !== draggedId);
    if (!target) return;
    const next = moveTo(shown, draggedId, shown.indexOf(target));
    setOrder(next);
    void reorderSprints(next);
  };
  const scopeLabel = (sprint: Sprint) =>
    projects.find((project) => project.id === sprint.projectId)?.name ?? arcs.find((arc) => arc.id === sprint.arcId)?.name ?? null;

  /** Standalone, then each active arc with its active projects, then projects that sit in no arc. */
  const activeProjects = projects.filter((project) => project.status === 'active');
  const scopeGroups: SelectGroup[] = [
    { options: [{ value: '', label: 'Standalone' }] },
    ...arcs.filter((arc) => arc.status === 'active').map((arc): SelectGroup => ({
      label: arc.name,
      options: [
        { value: `arc:${arc.id}`, label: arc.name },
        ...activeProjects.filter((project) => project.arcId === arc.id).map((project) => ({ value: `project:${project.id}`, label: project.name })),
      ],
    })),
    ...(activeProjects.some((project) => !project.arcId)
      ? [{ label: 'No arc', options: activeProjects.filter((project) => !project.arcId).map((project) => ({ value: `project:${project.id}`, label: project.name })) }]
      : []),
  ];

  function commitRename(sprint: Sprint) {
    const name = renaming?.draft.trim();
    setRenaming(null);
    if (name && name !== sprint.name) void renameSprint(sprint.id, name);
  }

  /** Fills the bar and pops a check in place of the runner, then ends the sprint so the row collapses away. */
  function end(sprint: Sprint) {
    if (endingId) return;
    if (shouldReduceMotion) {
      void endSprint(sprint.id);
      return;
    }
    setEndingId(sprint.id);
    endTimer.current = window.setTimeout(() => {
      void endSprint(sprint.id);
      setEndingId(null);
    }, END_CELEBRATION_MS);
  }

  function create() {
    const trimmed = name.trim();
    if (!trimmed) return;
    void addSprint({ name: trimmed, ...scopeFromValue(scope, projects) });
    setName('');
    setScope('');
    setIsAdding(false);
  }

  return (
    <section data-keep-selection className="flex flex-col gap-1.5 px-3.5 pt-3.5">
      <header className="flex items-center gap-2 px-1 pb-1">
        <PersonSimpleRun size={ICON_SIZE.lg} weight="bold" className="text-fg-prominent" />
        <h3 className="font-semibold text-fg-prominent" style={{ fontSize: 'var(--font-size-md)' }}>Sprints</h3>
        <span className="text-fg-faint tabular-nums" style={{ fontSize: 'var(--font-size-sm)' }}>({active.length})</span>
        <button
          type="button"
          onClick={() => setIsAdding((value) => !value)}
          className="ml-auto text-fg-muted transition-colors duration-panel ease-panel hover:text-fg-prominent"
          style={{ fontSize: 'var(--font-size-sm)' }}
        >
          + New sprint
        </button>
      </header>

      {active.length > SPRINT_SOFT_LIMIT && (
        <p role="status" className="px-1 text-accent-warning" style={{ fontSize: 'var(--font-size-sm)' }}>
          {active.length} active sprints. Past {SPRINT_SOFT_LIMIT}, none of them stands out; consider ending some.
        </p>
      )}

      {isAdding && (
        <div className="flex flex-wrap items-center gap-2 pb-1">
          <input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') create();
              if (event.key === 'Escape') setIsAdding(false);
            }}
            placeholder="Sprint name, then Enter"
            aria-label="Sprint name"
            className={`${FIELD_CLASS} min-w-[160px] flex-1`}
          />
          <PlannerSelect value={scope} onChange={setScope} groups={scopeGroups} ariaLabel="Sprint scope" className="min-w-[140px]" />
        </div>
      )}

      {active.length === 0 && !isAdding && <p className="px-1 py-3 text-center text-fg-faint">No active sprints. Start one for a short-term theme.</p>}

      <div className="grid gap-1.5" style={TWO_UP_GRID_STYLE}>
      <AnimatePresence initial={false} mode="popLayout">
        {shown.map((id) => {
          const sprint = active.find((candidate) => candidate.id === id);
          if (!sprint) return null;
          const color = sprintColor(sprint, arcs);
          const scopeName = scopeLabel(sprint);
          const isEnding = endingId === sprint.id;
          return (
            <motion.div
              key={sprint.id}
              data-sprint-id={sprint.id}
              layout="position"
              drag
              dragSnapToOrigin
              dragElastic={0.2}
              onDragEnd={(_, info) => dropAt(sprint.id, info.point)}
              onContextMenu={(event: React.MouseEvent) => {
                event.preventDefault();
                setMenu({ x: event.clientX, y: event.clientY, sprint });
              }}
              whileDrag={{ scale: 1.03, zIndex: 10, backgroundColor: CARD_DRAG_BACKGROUND, cursor: 'grabbing' }}
              exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.28, ease: 'easeIn' } }}
              className={`cursor-grab overflow-hidden ${CARD_SURFACE_CLASS}`}
            >
              <div
                className="group relative flex h-full flex-col gap-1.5 rounded-[6px] px-3 py-2.5 transition-colors duration-panel ease-panel hover:bg-border-subtle"
                style={isEnding ? { background: `color-mix(in srgb, ${color} 18%, transparent)` } : undefined}
              >
                <div className="flex min-w-0 flex-col gap-0.5 leading-tight">
                  {renaming?.id === sprint.id ? (
                    <input
                      autoFocus
                      value={renaming.draft}
                      onFocus={(event) => event.target.select()}
                      onChange={(event) => setRenaming({ id: sprint.id, draft: event.target.value })}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') commitRename(sprint);
                        if (event.key === 'Escape') setRenaming(null);
                      }}
                      onBlur={() => commitRename(sprint)}
                      onPointerDown={(event) => event.stopPropagation()}
                      aria-label="Sprint name"
                      className="min-w-0 border border-border-strong bg-bg-packet px-1.5 py-0 font-medium text-fg-prominent outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => onPick(sprint)}
                      title="Add a task to this sprint"
                      className="min-w-0 max-w-full self-start truncate text-left font-medium text-fg-prominent hover:underline"
                      style={arcs.some((arc) => arc.id === sprint.arcId) ? { color } : undefined}
                    >
                      {sprint.name}
                    </button>
                  )}
                  <span className="min-w-0 truncate text-fg-faint" style={{ fontSize: 'var(--font-size-xs)' }}>{scopeName ?? 'Standalone'}</span>
                </div>
                {isEnding ? (
                  <span aria-hidden className="relative flex h-5 w-full items-center justify-center" style={{ color }}>
                    <motion.span initial={{ scale: 0, rotate: -40 }} animate={{ scale: [0, 1.4, 1], rotate: 0 }} transition={{ duration: 0.4, ease: 'easeOut' }} className="inline-flex">
                      <Check size={ICON_SIZE.lg} weight="bold" />
                    </motion.span>
                    <motion.span
                      className="pointer-events-none absolute h-6 w-6 rounded-full border-2"
                      style={{ borderColor: color }}
                      initial={{ scale: 0.6, opacity: 0.8 }}
                      animate={{ scale: 1.8, opacity: 0 }}
                      transition={{ duration: 0.6, ease: 'easeOut' }}
                    />
                  </span>
                ) : (
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 basis-[70%]">
                    <Sparkline series={[{ values: sprintOpenTrend(nodes, sprint, today), color }]} height={20} label={`Open tasks per day in ${sprint.name}`} />
                  </div>
                  <span className="shrink-0 bg-[#d4d4d4] px-1 py-px font-medium leading-tight text-black tabular-nums" style={{ fontSize: 'var(--font-size-xs)' }}>day {sprintAgeDays(sprint, today)}</span>
                </div>
                )}
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
      </div>

      {menu && (
        <ContextMenu x={menu.x} y={menu.y} items={[
            { label: 'Rename', onSelect: () => setRenaming({ id: menu.sprint.id, draft: menu.sprint.name }) },
            { label: 'End sprint', onSelect: () => end(menu.sprint) },
          ]} onClose={() => setMenu(null)} />
      )}
    </section>
  );
}
