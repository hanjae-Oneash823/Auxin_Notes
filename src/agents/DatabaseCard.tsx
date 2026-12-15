// The database source card (docs/agents/sources-plan.md): a `db_query` call shown as its
// query plan (one row per EXPLAIN QUERY PLAN step, in plain words with the raw line beside it),
// then the result in the view its shape picks (DatabaseViews.tsx), with Table and SQL one click away.
// SQLite answers in milliseconds, so a live result replays its plan step by step before the rows.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { CaretRight, Database } from '@phosphor-icons/react';
import { followCollapse } from '../rag/SearchTrace';
import { ICON_SIZE } from '../design/icons';
import { databaseReceipt, parseDatabaseResult, planDescription, resolveView, schemaSummary, type DatabaseResult } from './databaseView';
import { DataTable, ResultView } from './DatabaseViews';
import { Rule, SourceFrame, StepDot, useReveal } from './SourceCardParts';
import { DB_QUERY_TOOL } from './agentMcp';
import type { ToolItem } from './chatStream';

const INK = 'var(--accent-lab)';
const PLAN_STEP_MS = 350;
/** How long the finished plan stays before it folds (`.source-fold`, 520 ms). */
const PLAN_FOLD_AFTER_MS = 900;
const PLAN_FOLD_FOLLOW_MS = 600;
const SLIDE = { initial: { opacity: 0, y: -6 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.38, ease: [0.22, 1, 0.36, 1] } } as const;

type Panel = 'table' | 'sql';

function DatabaseIcon() {
  return <Database size={ICON_SIZE.sm} className="shrink-0 text-accent-lab" aria-hidden />;
}

interface PlanLogProps {
  result: DatabaseResult;
  shown: number;
  /** Steps before this index are done (green). */
  doneBefore: number;
  isLive: boolean;
}

function PlanLog({ result, shown, doneBefore, isLive }: PlanLogProps) {
  return (
    <div className="flex flex-col gap-[5px] py-0.5">
      {result.plan.slice(0, shown).map((step, index) => {
        const isDone = index < doneBefore;
        return (
          <motion.div key={step.id} className="flex min-w-0 items-center gap-2" {...(isLive ? SLIDE : {})}>
            <StepDot state={isDone ? 'done' : 'active'} ink={INK} />
            <span className={`shrink-0 whitespace-nowrap text-fg-prominent ${isDone ? '' : 'working-shimmer'}`}>{planDescription(step.detail, result.sql)}</span>
            <span className="min-w-0 truncate font-mono text-fg-faint" title={step.detail}>{step.detail}</span>
          </motion.div>
        );
      })}
    </div>
  );
}

function PanelButtons({ panel, onChange }: { panel: Panel | null; onChange: (panel: Panel | null) => void }) {
  const button = (option: Panel, label: string, tone: string) => (
    <button
      type="button"
      aria-pressed={panel === option}
      onClick={() => onChange(panel === option ? null : option)}
      className={`rounded-[4px] border px-2 py-px font-mono transition-colors duration-panel ease-panel ${tone} ${panel === option ? 'bg-[color-mix(in_srgb,var(--fg-full)_8%,transparent)]' : ''}`}
    >
      {label}
    </button>
  );
  return (
    <div className="flex gap-1.5">
      {button('table', 'Table', 'border-border-strong text-fg-muted hover:text-fg-prominent')}
      {button('sql', 'SQL', 'border-[color-mix(in_srgb,var(--accent-lab)_35%,transparent)] text-accent-lab hover:border-accent-lab')}
    </div>
  );
}

interface DatabaseCardProps {
  input: unknown;
  /** The tool result text; undefined while the query runs. */
  result: string | undefined;
  /** In a run (DatabaseRun): how many queries it made, and its log of calls under the header. */
  queryCount?: number;
  log?: ReactNode;
}

export function DatabaseCard({ input, result: text, queryCount = 1, log }: DatabaseCardProps) {
  const result = parseDatabaseResult(text);
  /** Only a query that runs while mounted animates; a reopened chat shows it settled. */
  const [isLive] = useState(text === undefined);
  const [panel, setPanel] = useState<Panel | null>(null);
  const planLength = result?.plan.length ?? 0;
  /** 1..plan.length = plan steps shown; plan.length + 1 = the rows too. */
  const stage = useReveal(result ? planLength + 1 : 0, PLAN_STEP_MS, isLive);
  const isSettled = result !== null && stage > planLength;
  const db = (input as { db?: unknown } | null)?.db;
  const view = result ? resolveView(result) : null;

  const caption = !result
    ? typeof db === 'string' ? `Running on ${db}.sqlite` : 'Writing query'
    : !isSettled
      ? stage < planLength ? `Running on ${result.db}.sqlite` : 'Reading rows'
      : `${queryCount > 1 ? `${queryCount} queries · ` : ''}${databaseReceipt(result)}`;

  // Once every step has shown and the rows are in, the plan holds a moment, then folds away.
  const [isHeld, setIsHeld] = useState(isLive);
  const [isPlanOpen, setIsPlanOpen] = useState(false);
  useEffect(() => {
    if (!isSettled || !isHeld) return;
    const timer = window.setTimeout(() => setIsHeld(false), PLAN_FOLD_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [isSettled, isHeld]);
  const isPlanShown = !isSettled || isHeld || isPlanOpen;
  const canFold = isSettled && planLength > 0;
  const headerRef = useRef<HTMLButtonElement>(null);
  const wasPlanShown = useRef(isPlanShown);
  useEffect(() => {
    if (wasPlanShown.current && !isPlanShown) followCollapse(headerRef.current, PLAN_FOLD_FOLLOW_MS);
    wasPlanShown.current = isPlanShown;
  }, [isPlanShown]);

  return (
    <SourceFrame label="Database query">
      <button
        ref={headerRef}
        type="button"
        disabled={!canFold}
        aria-expanded={canFold ? isPlanShown : undefined}
        title={canFold ? (isPlanShown ? 'Hide query plan' : 'Show query plan') : undefined}
        onClick={() => {
          setIsHeld(false);
          setIsPlanOpen(!isPlanShown);
        }}
        className="flex min-h-5 min-w-0 items-center gap-2 text-left enabled:hover:text-fg-muted"
      >
        <DatabaseIcon />
        {canFold && (
          <CaretRight size={ICON_SIZE.xs} weight="bold" className={`-ml-1 shrink-0 transition-transform duration-panel ease-panel ${isPlanShown ? 'rotate-90' : ''}`} />
        )}
        <span key={caption} className={`search-roll min-w-0 flex-1 truncate font-mono ${isSettled ? '' : 'working-shimmer'}`}>{caption}</span>
        {isSettled && view && (
          <span className="shrink-0 rounded-[4px] bg-[color-mix(in_srgb,var(--accent-lab)_12%,transparent)] px-1.5 font-mono text-accent-lab">{view}</span>
        )}
        <span className="sr-only" aria-live="polite">{isSettled ? caption : ''}</span>
      </button>
      {log}
      {result && planLength > 0 && (
        <div className="search-list source-fold" data-open={isPlanShown} inert={!isPlanShown}>
          <div>
            <PlanLog result={result} shown={Math.min(stage, planLength)} doneBefore={stage - 1} isLive={isLive} />
          </div>
        </div>
      )}
      {result && isSettled && view && (
        <>
          <Rule />
          {panel === 'sql' ? (
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-fg-muted">{result.sql}</pre>
          ) : panel === 'table' ? (
            <DataTable result={result} />
          ) : (
            <ResultView view={view} result={result} isLive={isLive} />
          )}
          {view !== 'empty' && (
            <>
              <Rule />
              <PanelButtons panel={panel} onChange={setPanel} />
            </>
          )}
        </>
      )}
    </SourceFrame>
  );
}

/** `db_schema`: one quiet line (the agent reading table names before writing SQL), or null for an error. */
export function SchemaLine({ result }: { result: string | undefined }) {
  const summary = schemaSummary(result);
  if (result !== undefined && !summary) return null;
  return (
    <SourceFrame label="Database schema">
      <div className="flex min-h-5 min-w-0 items-center gap-2 font-mono">
        <DatabaseIcon />
        <span className={`truncate ${summary ? '' : 'working-shimmer'}`}>{summary ? `Read schema · ${summary}` : 'Reading schema'}</span>
      </div>
    </SourceFrame>
  );
}

/** One line per call in a database run: schema reads and queries in order, the shown one
 *  highlighted; click a query to show its result. */
function RunLog({ tools, shownId, onShow }: { tools: ToolItem[]; shownId: string; onShow: (id: string) => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-px py-0.5 font-mono">
      {tools.map((tool, index) => {
        const isQuery = tool.name === DB_QUERY_TOOL;
        const parsed = isQuery ? parseDatabaseResult(tool.result) : null;
        const sql = (tool.input as { sql?: unknown } | null)?.sql;
        const label = isQuery ? (typeof sql === 'string' ? sql.replace(/\s+/gu, ' ') : 'query') : 'read tables';
        const outcome = tool.result === undefined ? '…'
          : isQuery ? parsed ? `${parsed.rows.length}${parsed.truncated ? '+' : ''} rows` : 'failed'
          : schemaSummary(tool.result)?.split(' · ').pop() ?? 'failed';
        const isShown = tool.id === shownId;
        return (
          <button
            key={tool.id}
            type="button"
            disabled={!parsed || isShown}
            onClick={() => onShow(tool.id)}
            className={`flex min-w-0 items-center gap-2 rounded-[4px] px-1 text-left enabled:hover:bg-[color-mix(in_srgb,var(--fg-full)_4%,transparent)] ${isShown ? 'text-fg-prominent' : 'text-fg-faint'}`}
          >
            <span className="w-3 shrink-0 tabular-nums">{index + 1}</span>
            <StepDot state={tool.result === undefined ? 'active' : 'done'} ink={INK} />
            <span className="min-w-0 flex-1 truncate">{label}</span>
            <span className={`shrink-0 tabular-nums ${outcome === 'failed' ? 'text-accent-trash' : ''}`}>{outcome}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Consecutive database calls as one card: the latest query (or the one picked in the log)
 *  with its plan and result, and every call of the run listed under the header. */
export function DatabaseRun({ tools }: { tools: ToolItem[] }) {
  const [pickedId, setPickedId] = useState<string | null>(null);
  const queries = tools.filter((tool) => tool.name === DB_QUERY_TOOL);
  const shown = queries.find((tool) => tool.id === pickedId) ?? queries[queries.length - 1];
  if (!shown) return <>{tools.map((tool) => <SchemaLine key={tool.id} result={tool.result} />)}</>;
  return (
    <DatabaseCard
      key={shown.id}
      input={shown.input}
      result={shown.result}
      queryCount={queries.length}
      log={<><RunLog tools={tools} shownId={shown.id} onShow={setPickedId} /><Rule /></>}
    />
  );
}
