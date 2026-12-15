import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ICON_SIZE } from '../design/icons';
import { AnimatePresence, motion, useReducedMotion, type Variants } from 'framer-motion';
import type { Pool, Sprint } from '../db/queries/planner/types';
import { POOL_STYLES, POOL_TOKEN } from './dashboardPools';
import { usePlannerStore } from './plannerStore';
import { PROJECT_COLOR, mentionQueryAt, withoutMention } from './quickAddMentions';
import { Compass, Folder } from '@phosphor-icons/react';
import { activeSprints, sprintColor } from './sprintDerived';
import { ArcIcon, EntityIcon, ProjectIcon } from './plannerIcons';

export interface QuickCapture {
  title: string;
  pool: Pool;
  arcId: string | null;
  projectId: string | null;
  sprintId: string | null;
  /** Where the bar sat when Enter was pressed, so the card can fly out of it. */
  fromRect: DOMRect | null;
}

export interface SprintRequest {
  sprint: Sprint;
  seq: number;
}

interface QuickInputProps {
  onCommit: (capture: QuickCapture) => void;
  /** Where the card would land right now, so the board can light that column up. */
  onPreviewPool: (pool: Pool | null) => void;
  /** A sprint clicked in the sprint box: pick it and focus the bar. `seq` makes clicking the same sprint twice count. */
  sprintRequest: SprintRequest | null;
}

interface MentionChoice {
  key: string;
  /** What `@` filters on: `later`, `arc-School`. */
  label: string;
  display: string;
  kind: 'pool' | 'arc' | 'project' | 'sprint';
  color: string;
  /** Drawn in place of the color square in the `@` list. */
  icon?: ReactNode;
  pool?: Pool;
  arcId?: string;
  projectId?: string;
  sprintId?: string;
}

/** The order the `@` picker lists pools in. */
const PICKER_ORDER: readonly Pool[] = ['now', 'later', 'someday'];

const POOL_CHOICES: readonly MentionChoice[] = PICKER_ORDER.map((pool): MentionChoice => ({
  key: pool, label: pool, display: POOL_STYLES[pool].label, kind: 'pool', color: POOL_STYLES[pool].color, pool,
}));

const DEFAULT_POOL: Pool = 'now';

/** The original quick add's pill motion: a springy pop in from below, a quick shrink out upward, then a gentle bob. */
const CHIP_VARIANTS: Variants = {
  initial: { opacity: 0, scale: 0.6, y: 10 },
  animate: { opacity: 1, scale: 1, y: 0, transition: { type: 'spring', stiffness: 460, damping: 28 } },
  exit: { opacity: 0, scale: 0.5, y: -8, transition: { duration: 0.15, ease: 'easeIn' } },
};
const BOB_BASE_S = 2.6;
const BOB_STEP_S = 0.28;
const BOB_DELAY_STEP_S = 0.45;
const chipStyle = (color: string) => ({ background: color, borderColor: '#000', color: '#000', fontSize: 'var(--font-size-sm)' });

const typedPoolOf = (value: string): Pool | null => (POOL_TOKEN.exec(value)?.[2].toLowerCase() as Pool | undefined) ?? null;

/** The bar at the top of the Dashboard: type a task, add `@later` or `@someday` to choose its pool (Now if you don't), Enter adds it. */
export function DashboardQuickInput({ onCommit, onPreviewPool, sprintRequest }: QuickInputProps) {
  const [value, setValue] = useState('');
  const [query, setQuery] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [pickedPool, setPickedPool] = useState<Pool | null>(null);
  const [pickedArcId, setPickedArcId] = useState<string | null>(null);
  const [pickedProjectId, setPickedProjectId] = useState<string | null>(null);
  const [pickedSprintId, setPickedSprintId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useReducedMotion();
  const arcs = usePlannerStore((state) => state.arcs);
  const sprints = usePlannerStore((state) => state.sprints);
  const projects = usePlannerStore((state) => state.projects);

  const choices = useMemo(() => [
    ...POOL_CHOICES,
    ...arcs.filter((candidate) => candidate.status === 'active').map((candidate): MentionChoice => ({
      key: candidate.id, label: `arc-${candidate.name.replace(/\s+/g, '_')}`, display: candidate.name, kind: 'arc', color: candidate.colorHex, icon: <ArcIcon arc={candidate} size={ICON_SIZE.sm} />, arcId: candidate.id,
    })),
    ...projects.filter((candidate) => candidate.status === 'active').map((candidate): MentionChoice => ({
      key: candidate.id, label: `project-${candidate.name.replace(/\s+/g, '_')}`, display: candidate.name, kind: 'project', color: PROJECT_COLOR, icon: <ProjectIcon project={candidate} size={ICON_SIZE.sm} />, projectId: candidate.id,
    })),
    ...activeSprints(sprints).map((candidate): MentionChoice => ({
      key: candidate.id, label: `sprint-${candidate.name.replace(/\s+/g, '_')}`, display: candidate.name, kind: 'sprint', color: sprintColor(candidate, arcs), sprintId: candidate.id,
    })),
  ], [arcs, projects, sprints]);

  const needle = query?.toLowerCase() ?? null;
  const matches = needle === null ? [] : choices.filter((choice) => choice.label.toLowerCase().includes(needle));
  const hasText = value.replace(POOL_TOKEN, ' ').trim() !== '';
  const targetPool = pickedPool ?? typedPoolOf(value) ?? DEFAULT_POOL;
  const sprint = sprints.find((candidate) => candidate.id === pickedSprintId);
  /** A picked sprint brings its own arc and project along (the node inherits them when saved), so they show as pills too. */
  const project = projects.find((candidate) => candidate.id === (pickedProjectId ?? sprint?.projectId));
  const arcId = pickedArcId ?? project?.arcId ?? sprint?.arcId;
  const arc = arcs.find((candidate) => candidate.id === arcId);

  // Arrow-key navigation moves the highlight past the visible rows; keep it in view.
  useEffect(() => {
    listRef.current?.children[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  // The request outlives this component (it lives in PlannerView), so a request already there at mount is stale.
  const handledRequestRef = useRef(sprintRequest);
  useEffect(() => {
    if (!sprintRequest || sprintRequest === handledRequestRef.current) return;
    handledRequestRef.current = sprintRequest;
    setPickedSprintId(sprintRequest.sprint.id);
    inputRef.current?.focus();
  }, [sprintRequest]);

  useEffect(() => {
    onPreviewPool(hasText ? targetPool : null);
  }, [hasText, targetPool, onPreviewPool]);

  function pick(choice: MentionChoice) {
    setValue(withoutMention(value, inputRef.current?.selectionStart ?? value.length));
    if (choice.pool) setPickedPool(choice.pool);
    else if (choice.sprintId) setPickedSprintId(choice.sprintId);
    else if (choice.projectId) setPickedProjectId(choice.projectId);
    else setPickedArcId(choice.arcId ?? null);
    setQuery(null);
  }

  function commit() {
    const title = value.replace(new RegExp(POOL_TOKEN.source, 'gi'), ' ').replace(/\s+/g, ' ').trim();
    if (!title) return;
    onCommit({ title, pool: targetPool, arcId: arcId ?? null, projectId: project?.id ?? null, sprintId: pickedSprintId, fromRect: inputRef.current?.getBoundingClientRect() ?? null });
    setValue('');
    setPickedPool(null);
    setPickedArcId(null);
    setPickedProjectId(null);
    setPickedSprintId(null);
    setQuery(null);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (matches.length > 0) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((index) => Math.max(0, Math.min(matches.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))));
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        pick(matches[Math.min(activeIndex, matches.length - 1)]);
        return;
      }
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (query !== null) setQuery(null);
      else setValue('');
      return;
    }
    if (event.key === 'Enter') commit();
  }

  const chips: { key: string; text: string; color: string; icon?: ReactNode; remove: () => void }[] = [];
  if (pickedPool) chips.push({ key: 'pool', text: POOL_STYLES[pickedPool].label, color: POOL_STYLES[pickedPool].color, remove: () => setPickedPool(null) });
  if (arc) chips.push({ key: arc.id, text: `arc · ${arc.name}`, color: arc.colorHex, icon: <EntityIcon icon={arc.icon} fallback={Compass} size={ICON_SIZE.xs} weight="bold" color="currentColor" />, remove: () => (pickedArcId ? setPickedArcId(null) : setPickedSprintId(null)) });
  if (project) chips.push({ key: project.id, text: `project · ${project.name}`, color: PROJECT_COLOR, icon: <EntityIcon icon={project.icon} fallback={Folder} size={ICON_SIZE.xs} weight="bold" color="currentColor" />, remove: () => (pickedProjectId ? setPickedProjectId(null) : setPickedSprintId(null)) });

  if (sprint) chips.push({ key: sprint.id, text: `sprint · ${sprint.name}`, color: sprintColor(sprint, arcs), remove: () => setPickedSprintId(null) });

  return (
    <div className="relative flex flex-col gap-1.5">
      <div className="absolute bottom-full left-0 mb-1.5 flex flex-wrap gap-1">
        <AnimatePresence mode="popLayout">
          {chips.map((chip, index) => (
            <motion.span key={chip.key} layout variants={CHIP_VARIANTS} initial="initial" animate="animate" exit="exit" className="inline-flex">
              <motion.button
                type="button"
                onMouseDown={(event) => { event.preventDefault(); chip.remove(); }}
                animate={shouldReduceMotion ? undefined : { y: [0, -3, 0] }}
                transition={{ duration: BOB_BASE_S + index * BOB_STEP_S, repeat: Infinity, ease: 'easeInOut', delay: index * BOB_DELAY_STEP_S }}
                className="rounded-tab border px-2 py-0.5"
                style={chipStyle(chip.color)}
              >
                <span className="inline-flex items-center gap-1">{chip.icon}{chip.text}</span>
              </motion.button>
            </motion.span>
          ))}
        </AnimatePresence>
      </div>
      <input
        ref={inputRef}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setQuery(mentionQueryAt(event.target.value, event.target.selectionStart ?? event.target.value.length));
          setActiveIndex(0);
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          // Like the original quick add: leaving the bar drops the picks (the pills play their exit animation).
          setQuery(null);
          setPickedPool(null);
          setPickedArcId(null);
          setPickedProjectId(null);
          setPickedSprintId(null);
        }}
        placeholder="Quick task, Enter adds it to Now (@later or @someday to park it)"
        aria-label="Quick task"
        className="w-full rounded-tab border border-border-strong bg-bg-packet px-3 py-2 text-fg-prominent outline-none transition-colors duration-panel ease-panel placeholder:text-fg-faint focus:border-fg-muted"
      />

      {matches.length > 0 && (
        <div ref={listRef} className="absolute bottom-full left-0 right-0 z-20 mb-1 max-h-56 overflow-y-auto border border-border bg-bg py-1">
          {matches.map((choice, index) => (
            <div
              key={choice.key}
              onMouseDown={(event) => { event.preventDefault(); pick(choice); }}
              className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 ${index === activeIndex ? 'bg-border-subtle text-fg-prominent' : 'text-fg-muted'}`}
            >
              {choice.icon ? <span className="flex shrink-0">{choice.icon}</span> : <span className="h-2 w-2 shrink-0" style={{ background: choice.color }} />}
              <span className="text-fg-faint" style={{ fontSize: 'var(--font-size-xs)' }}>{choice.kind}</span>
              <span className="truncate">{choice.display}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
