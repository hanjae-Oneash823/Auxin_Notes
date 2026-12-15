import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion, type Transition } from 'framer-motion';
import { CaretRight } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { groupByFile, mergeTraces, parseTraceResult, type RetrievalTrace } from './ragContext';
import type { ToolItem } from '../agents/chatStream';
import { SourceList, kindColor, splitPath } from './SourcesPanel';
import { CELL_COUNT, CELL_SIZE, SLOW_SEARCH_MS, cellPosition, hitCells, receiptCaption, searchingCaption, waveDelay } from './searchGrid';

const SMALL_STYLE = { fontSize: 'var(--font-size-xs)' };
/** One filename rolls through the caption, and one cell lights, per tick. */
const TICK_MS = 140;
/** Opening, one more source row appears (above the last shown) per step. */
const ROW_STEP_MS = 140;
/** How long "No matching notes" stays before the block folds away. */
const EMPTY_HOLD_MS = 1200;
/** Size of a row's marker in the list: where an opened cell lands. */
const MARKER_SIZE = 6;
const MOVE: Transition = { type: 'spring', stiffness: 150, damping: 24 };
const BLOOM: Transition = { type: 'spring', stiffness: 240, damping: 18 };
const NO_MOTION: Transition = { duration: 0 };
const ALL_CELLS = Array.from({ length: CELL_COUNT }, (_, cell) => cell);
/** A bit longer than the list's fold (`.search-list`, --duration-panel 0.3 s). */
const COLLAPSE_FOLLOW_MS = 400;
/** An opened cell glides to its row's marker, then hands over to it (fades out). */
const LAND: Transition = { duration: 0.42, ease: [0.22, 1, 0.36, 1] };
const HANDOFF: Transition = { delay: 0.36, duration: 0.18 };

function scrollParent(element: HTMLElement | null): HTMLElement | null {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

/** While the list folds, pull the chat's scroll position up with it, so a list
 *  closed near the bottom leaves no blank space (WebKit doesn't clamp it itself). */
export function followCollapse(element: HTMLElement | null, durationMs = COLLAPSE_FOLLOW_MS): void {
  const scroller = scrollParent(element);
  if (!scroller) return;
  const endsAt = performance.now() + durationMs;
  const step = () => {
    scroller.scrollTop = Math.min(scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight);
    if (performance.now() < endsAt) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

interface Point {
  x: number;
  y: number;
}

interface SearchTraceProps {
  startedAt: number;
  /** Null while the search runs. */
  trace: RetrievalTrace | null;
  elapsedMs: number | null;
  onOpen?: (relativePath: string) => void;
  /** Searches merged into this trace (VaultRun); more than one prefixes the receipt. */
  searchCount?: number;
}

/** The vault search under a sent message. A grid stands for the index: a wave reads
 *  across it while searching, then each hit's filename rolls through the caption as
 *  its cell lights. The settled caption opens the sources, and each lit cell flies
 *  to its row. See docs/rag/search-animation-plan.md. */
export function SearchTrace({ startedAt, trace, elapsedMs, onOpen, searchCount = 1 }: SearchTraceProps) {
  const isReduced = useReducedMotion() ?? false;
  const [isSlow, setIsSlow] = useState(() => Date.now() - startedAt >= SLOW_SEARCH_MS);
  const [shown, setShown] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  /** Source rows shown, counted from the last: the first opening builds the list
   *  bottom-up; it never resets, so later openings are a plain fast fold. */
  const [built, setBuilt] = useState(0);
  const [isGone, setIsGone] = useState(false);
  const [targets, setTargets] = useState<Point[]>([]);
  const gridRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const hits = useMemo(() => trace?.hits ?? [], [trace]);
  const cells = useMemo(() => hitCells(hits.map((hit) => hit.id)), [hits]);
  /** One list row per file; `fileOf[rank]` is the row a hit's cell flies to. */
  const files = useMemo(() => groupByFile(hits), [hits]);
  const fileOf = useMemo(() => hits.map((hit) => files.findIndex((file) => file.sourcePath === hit.sourcePath)), [hits, files]);
  const isEmpty = trace !== null && hits.length === 0;
  const isSettled = trace !== null && shown >= hits.length;

  useEffect(() => {
    if (trace || isSlow) return;
    const timer = window.setTimeout(() => setIsSlow(true), SLOW_SEARCH_MS - (Date.now() - startedAt));
    return () => window.clearTimeout(timer);
  }, [trace, isSlow, startedAt]);

  useEffect(() => {
    if (!trace || shown >= hits.length) return;
    if (isReduced) {
      setShown(hits.length);
      return;
    }
    const timer = window.setTimeout(() => setShown((count) => count + 1), shown === 0 ? 0 : TICK_MS);
    return () => window.clearTimeout(timer);
  }, [trace, shown, hits.length, isReduced]);

  /** Opens the list once its hits have lit, but only for a search that finished while
   *  mounted: reopening a chat shouldn't expand every past turn. */
  const [isLive] = useState(trace === null);
  useEffect(() => {
    if (isLive && isSettled && !isEmpty) setIsOpen(true);
  }, [isLive, isSettled, isEmpty]);

  useEffect(() => {
    if (!isEmpty) return;
    const timer = window.setTimeout(() => setIsGone(true), EMPTY_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [isEmpty]);

  useEffect(() => {
    if (!isOpen || built >= files.length) return;
    if (isReduced) {
      setBuilt(files.length);
      return;
    }
    const timer = window.setTimeout(() => setBuilt((count) => count + 1), built === 0 ? 0 : ROW_STEP_MS);
    return () => window.clearTimeout(timer);
  }, [isOpen, built, files.length, isReduced]);
  const shownFrom = files.length - built;
  const isBuilding = built < files.length;

  /** Where each row's marker sits, relative to the grid, read once per opening. While
   *  building, every folded row sits at the list's top, which is where each new row
   *  appears; once built, rows keep their places and the fold only clips them. Either
   *  way nothing needs re-reading as the list grows. */
  useLayoutEffect(() => {
    const grid = gridRef.current?.getBoundingClientRect();
    const markers = listRef.current?.querySelectorAll<HTMLElement>('[data-source-marker]');
    if (!isOpen || !grid || !markers) return;
    setTargets(Array.from(markers, (marker) => {
      const rect = marker.getBoundingClientRect();
      return { x: rect.left - grid.left, y: rect.top - grid.top };
    }));
  }, [isOpen]);

  if (isGone) return null;

  const gridState = isEmpty ? 'gone' : !trace ? 'searching' : isOpen ? 'open' : 'settled';
  const status = !trace ? searchingCaption(isSlow ? SLOW_SEARCH_MS : 0)
    : isEmpty ? 'No matching notes'
    : `${searchCount > 1 ? `${searchCount} searches · ` : ''}${receiptCaption(hits.length, elapsedMs ?? Date.now() - startedAt, files.length)}`;
  const rolling = trace && !isSettled ? hits[Math.max(0, shown - 1)] : undefined;

  return (
    <div
      ref={rootRef}
      data-source-card
      className="mx-9 my-1.5 flex shrink-0 flex-col overflow-hidden rounded-chat border-[1.5px] border-[color-mix(in_srgb,var(--border-strong)_40%,transparent)] bg-[var(--tool-card-bg)] px-2.5 py-1.5 font-mono text-fg-faint"
      style={SMALL_STYLE}
    >
      <div className="flex min-h-5 items-center gap-3">
        <div ref={gridRef} className="search-grid" data-state={gridState} aria-hidden>
          {ALL_CELLS.map((cell) => {
            const { x, y } = cellPosition(cell);
            return <span key={cell} className="search-cell" style={{ transform: `translate(${x}px, ${y}px)`, animationDelay: `${waveDelay(cell)}s` }} />;
          })}
          {hits.map((hit, rank) => {
            const cell = cells[rank];
            if (cell === null || rank >= shown) return null;
            const home = { ...cellPosition(cell), width: CELL_SIZE, height: CELL_SIZE };
            const target = isOpen && fileOf[rank] >= shownFrom ? targets[fileOf[rank]] : undefined;
            return (
              <motion.span
                key={hit.id}
                className="search-hit"
                style={{ background: kindColor(hit.sourceKind) }}
                initial={isReduced ? false : { ...home, opacity: 0, scale: 1.9 }}
                animate={target ? { ...target, width: MARKER_SIZE, height: MARKER_SIZE, opacity: 0, scale: 1 } : { ...home, opacity: 1, scale: 1 }}
                transition={isReduced ? NO_MOTION : target ? { ...LAND, opacity: HANDOFF } : { ...MOVE, scale: BLOOM, opacity: { duration: 0.25 } }}
              />
            );
          })}
        </div>
        <button
          type="button"
          disabled={!isSettled || isEmpty}
          aria-expanded={isSettled && !isEmpty ? isOpen : undefined}
          onClick={() => {
            if (isOpen) followCollapse(rootRef.current);
            setIsOpen(!isOpen);
          }}
          className="relative flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap font-mono enabled:hover:text-fg-muted"
        >
          {isSettled && !isEmpty && (
            <CaretRight size={ICON_SIZE.xs} weight="bold" className={`shrink-0 transition-transform duration-panel ease-panel ${isOpen ? 'rotate-90' : ''}`} />
          )}
          <span aria-hidden key={rolling ? `hit-${rolling.id}` : status} className="search-roll truncate">
            {rolling ? (
              <>
                <span className="mr-1.5 inline-block h-[5px] w-[5px] rounded-[1px] align-[1px]" style={{ background: kindColor(rolling.sourceKind) }} />
                {splitPath(rolling.sourcePath).name}
              </>
            ) : (
              <span className={trace ? '' : 'working-shimmer'}>{status}</span>
            )}
          </span>
          <span className="sr-only" aria-live="polite">{isSettled || !trace ? status : ''}</span>
        </button>
      </div>
      {isSettled && !isEmpty && (
        <div className="search-list" data-open={isOpen} data-building={isBuilding} inert={!isOpen}>
          <div ref={listRef} className="min-h-0 overflow-hidden">
            <div className="pt-1">
              <SourceList files={files} onOpen={onOpen} shownFrom={shownFrom} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface ToolSearchTraceProps {
  /** The tool call's result text; undefined while it runs. */
  result: string | undefined;
  onOpen?: (relativePath: string) => void;
}

/** An agent's own `vault_search` call, drawn like the pre-search. Null for an error
 *  result, so the caller can show the plain tool row instead. */
export function ToolSearchTrace({ result, onOpen }: ToolSearchTraceProps) {
  const [startedAt] = useState(() => Date.now());
  const trace = useMemo(() => parseTraceResult(result), [result]);
  if (result !== undefined && !trace) return null;
  return <SearchTrace startedAt={startedAt} trace={trace} elapsedMs={trace ? (trace.elapsedMs ?? null) : null} onOpen={onOpen} />;
}

/** Several `vault_search` calls in a row, as one card: each new search replays the wave, then
 *  the card settles on every search's hits merged (a file found twice is one row). */
export function VaultRun({ tools, onOpen }: { tools: ToolItem[]; onOpen?: (relativePath: string) => void }) {
  const isPending = tools.some((tool) => tool.result === undefined);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new search restarts the clock
  const startedAt = useMemo(() => Date.now(), [tools.length]);
  const results = tools.map((tool) => tool.result).join('\u0000');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `results` stands for the tools' results
  const trace = useMemo(() => (isPending ? null : mergeTraces(tools.map((tool) => parseTraceResult(tool.result)))), [isPending, results]);
  return (
    <SearchTrace
      key={tools.length}
      startedAt={startedAt}
      trace={trace}
      elapsedMs={trace?.elapsedMs ?? null}
      searchCount={tools.length}
      onOpen={onOpen}
    />
  );
}
