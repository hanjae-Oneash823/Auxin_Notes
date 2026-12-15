// The internet source card ("Radar + Trail", docs/agents/sources-plan.md): one card per run of
// WebSearch / WebFetch calls (Codex: webSearch items). A dial sweeps while the agent works and
// each found page lands on it as a dot (green once read); the caption says what's happening, then
// becomes the receipt. Below, the trail: each query with its result pages, each page read.
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { CaretRight } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { ToolItem } from './chatStream';
import { domain, formatSeconds, radarDot, uniquePages, webCaption, webSteps, type WebPage, type WebStep } from './webTrace';
import { DONE_INK, Rule, SourceFrame, StepDot, useReveal } from './SourceCardParts';
import { followCollapse } from '../rag/SearchTrace';

const INK = 'var(--accent-link)';
/** One found page lands on the dial (and in the trail) per step while live. */
const PAGE_STEP_MS = 140;
/** Result pages listed per query before "+N more". */
const PAGES_PER_QUERY = 4;
const DIAL_PX = 34;
/** Settled, the dial shrinks so the card is one line, like the vault card. */
const SETTLED_DIAL_PX = 20;
/** How long the finished trail stays before it folds away. */
const FOLD_AFTER_MS = 1200;
/** A bit longer than the trail's fold (`.source-fold`, 520 ms). */
const FOLD_FOLLOW_MS = 600;
const SLIDE = { initial: { opacity: 0, y: -6 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.38, ease: [0.22, 1, 0.36, 1] } } as const;

function Radar({ pages, isWorking }: { pages: WebPage[]; isWorking: boolean }) {
  const isReduced = useReducedMotion() ?? false;
  const size = isWorking ? DIAL_PX : SETTLED_DIAL_PX;
  const shrink = isReduced ? { duration: 0 } : { duration: 0.35, ease: [0.22, 1, 0.36, 1] as const };
  return (
    <motion.span aria-hidden className="relative shrink-0" initial={false} animate={{ width: size, height: size }} transition={shrink}>
      <motion.span className="absolute left-0 top-0 origin-top-left" initial={false} animate={{ scale: size / DIAL_PX }} transition={shrink}>
        <Dial pages={pages} isWorking={isWorking} isReduced={isReduced} />
      </motion.span>
    </motion.span>
  );
}

function Dial({ pages, isWorking, isReduced }: { pages: WebPage[]; isWorking: boolean; isReduced: boolean }) {
  const center = DIAL_PX / 2;
  return (
    <span
      className="relative block overflow-hidden rounded-full border border-[color-mix(in_srgb,var(--accent-link)_28%,transparent)] bg-[radial-gradient(circle,color-mix(in_srgb,var(--accent-link)_8%,transparent)_0_30%,transparent_31%)]"
      style={{ width: DIAL_PX, height: DIAL_PX }}
    >
      {isWorking && (
        <motion.span
          className="absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,transparent_0deg,transparent_270deg,color-mix(in_srgb,var(--accent-link)_55%,transparent)_360deg)]"
          animate={isReduced ? undefined : { rotate: 360 }}
          transition={{ duration: 1.1, repeat: Infinity, ease: 'linear' }}
        />
      )}
      <span className="absolute h-[3px] w-[3px] rounded-full bg-[color-mix(in_srgb,var(--accent-link)_70%,transparent)]" style={{ left: center - 1.5, top: center - 1.5 }} />
      {pages.map((page, index) => {
        const dot = radarDot(index, pages.length);
        const color = page.read ? DONE_INK : INK;
        return (
          <motion.span
            key={page.url}
            className="absolute rounded-full"
            style={{ width: dot.size, height: dot.size, left: center + dot.x - dot.size / 2, top: center + dot.y - dot.size / 2, background: color, boxShadow: `0 0 6px ${color}` }}
            initial={isReduced ? false : { opacity: 0, scale: 0.4 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: 'spring', stiffness: 420, damping: 16 }}
          />
        );
      })}
    </span>
  );
}

function PageLink({ page }: { page: WebPage }) {
  return (
    <button
      type="button"
      title={page.url}
      onClick={() => void openUrl(page.url)}
      className="flex min-w-0 items-center gap-2 pl-[15px] text-left font-mono hover:text-fg-muted"
    >
      <span className="h-[5px] w-[5px] shrink-0 rounded-full" style={{ background: page.read ? DONE_INK : INK }} />
      <span className="truncate">
        {domain(page.url)} <span className="text-fg-faint">— {page.title}</span>
      </span>
    </button>
  );
}

/** Shown while a page loads: the protocol gives no byte progress, so it slides. */
function ReadBar() {
  const isReduced = useReducedMotion() ?? false;
  return (
    <span className="ml-[15px] block h-[2px] overflow-hidden rounded-[1px] bg-[color-mix(in_srgb,var(--fg-full)_8%,transparent)]">
      <motion.span
        className="block h-full w-1/3 bg-accent-link"
        animate={isReduced ? undefined : { x: ['-100%', '300%'] }}
        transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
      />
    </span>
  );
}

function stepText(step: WebStep): string {
  const where = domain(step.label) || step.label;
  if (step.kind === 'search') return `${step.working ? 'Searching' : 'Searched'} “${step.label}”`;
  if (step.kind === 'find') return `Find in ${where}`;
  return `${step.working ? 'Reading' : 'Read'} ${where}`;
}

function TrailStep({ step, isLive }: { step: WebStep; isLive: boolean }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const pages = isExpanded ? step.pages : step.pages.slice(0, PAGES_PER_QUERY);
  const hidden = step.pages.length - pages.length;
  const state = step.working ? 'active' : step.kind === 'read' && !step.error ? 'done' : 'idle';
  return (
    <motion.div className="flex min-w-0 flex-col gap-[5px]" {...(isLive ? SLIDE : {})}>
      <div className="flex min-w-0 items-center gap-2">
        <StepDot state={state} ink={INK} />
        <span className={`truncate ${step.working ? 'working-shimmer text-fg-prominent' : 'text-fg-muted'}`}>{stepText(step)}</span>
      </div>
      {step.error && <span className="pl-[15px] text-accent-link-broken">{step.error}</span>}
      {step.kind === 'read' && step.working && <ReadBar />}
      {pages.map((page) => (
        <motion.div key={page.url} className="flex min-w-0" {...(isLive ? SLIDE : {})}>
          <PageLink page={page} />
        </motion.div>
      ))}
      {hidden > 0 && (
        <button type="button" onClick={() => setIsExpanded(true)} className="pl-[15px] text-left font-mono hover:text-fg-muted">
          + {hidden} more
        </button>
      )}
    </motion.div>
  );
}

/** How long the run took, measured while this card is mounted (null for a reopened chat). */
function useElapsed(isPending: boolean): number | null {
  const startedAt = useRef<number | null>(isPending ? Date.now() : null);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  useEffect(() => {
    if (isPending && startedAt.current === null) startedAt.current = Date.now();
    if (!isPending && startedAt.current !== null) setElapsedMs(Date.now() - startedAt.current);
  }, [isPending]);
  return elapsedMs;
}

export function WebCard({ tools }: { tools: ToolItem[] }) {
  const steps = useMemo(() => webSteps(tools), [tools]);
  const isPending = tools.some((tool) => tool.result === undefined);
  /** Only a run that happens while mounted animates; a reopened chat shows it settled and folded. */
  const [isLive] = useState(isPending);
  const allPages = useMemo(() => uniquePages(steps), [steps]);
  const shownCount = useReveal(allPages.length, PAGE_STEP_MS, isLive);
  const shownPages = allPages.slice(0, shownCount);
  const shownUrls = new Set(shownPages.map((page) => page.url));
  const shownSteps = steps.map((step) => ({ ...step, pages: step.pages.filter((page) => shownUrls.has(page.url)) }));
  const isWorking = isPending || shownCount < allPages.length;
  const elapsedMs = useElapsed(isPending);
  const [isOpen, setIsOpen] = useState(false);
  /** A live run's trail stays open a moment after it finishes, then folds to the one-line receipt. */
  const [isHeld, setIsHeld] = useState(isLive);
  useEffect(() => {
    if (isWorking || !isHeld) return;
    const timer = window.setTimeout(() => setIsHeld(false), FOLD_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [isWorking, isHeld]);
  const isTrailShown = isWorking || isHeld || isOpen;
  const caption = webCaption(shownSteps, shownPages.length, isWorking, elapsedMs);
  const headerRef = useRef<HTMLButtonElement>(null);
  // Folding near the bottom of the chat: pull the scroll position up with the card, no jump.
  const wasShown = useRef(isTrailShown);
  useEffect(() => {
    if (wasShown.current && !isTrailShown) followCollapse(headerRef.current, FOLD_FOLLOW_MS);
    wasShown.current = isTrailShown;
  }, [isTrailShown]);

  return (
    <SourceFrame label="Web search">
      <button
        ref={headerRef}
        type="button"
        disabled={isWorking}
        aria-expanded={isWorking ? undefined : isTrailShown}
        onClick={() => {
          setIsHeld(false);
          setIsOpen(!isTrailShown);
        }}
        className="flex min-w-0 items-center gap-2.5 py-0.5 text-left enabled:hover:text-fg-muted"
      >
        <Radar pages={shownPages} isWorking={isWorking} />
        {!isWorking && (
          <CaretRight size={ICON_SIZE.xs} weight="bold" className={`-ml-1 shrink-0 transition-transform duration-panel ease-panel ${isTrailShown ? 'rotate-90' : ''}`} />
        )}
        <span className="flex min-w-0 flex-col gap-0.5 font-mono">
          <span key={caption} className={`search-roll truncate ${isWorking ? 'working-shimmer' : ''}`}>{caption}</span>
          {isWorking && <span className="text-fg-faint">{shownPages.length} found</span>}
        </span>
        <span className="sr-only" aria-live="polite">{isWorking ? '' : caption}</span>
      </button>
      {/* Always mounted, so folding animates its height (CSS grid 1fr → 0fr) and fades instead of vanishing. */}
      <div className="search-list source-fold" data-open={isTrailShown} inert={!isTrailShown}>
        <div>
          <Rule />
          <div className="flex min-w-0 flex-col gap-[5px] pb-0.5">
            {shownSteps.map((step) => <TrailStep key={step.id} step={step} isLive={isLive} />)}
            {!isWorking && (
              <div className="flex items-center gap-2 font-mono" style={{ color: DONE_INK }}>
                <StepDot state="done" ink={INK} />
                Done{elapsedMs === null ? '' : ` · ${formatSeconds(elapsedMs)}`}
              </div>
            )}
          </div>
        </div>
      </div>
    </SourceFrame>
  );
}
