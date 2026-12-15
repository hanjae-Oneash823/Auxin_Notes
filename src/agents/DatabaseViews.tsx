// The database card's result views, one per result shape (databaseView.pickView), from the
// "Database result views by result shape" board: big number, bars, columns over time, record,
// table, empty. Each counts / grows in when the result arrives live.
import { Fragment, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { MinusCircle } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { cellTone, numericColumns } from '../ui/tableFormat';
import { chartColumns, listColumns, overviewOf, type Cell, type DatabaseResult, type DatabaseView } from './databaseView';
import { CountUp } from './SourceCardParts';

const INK = 'var(--accent-lab)';
const SOFT_INK = 'color-mix(in srgb, var(--accent-lab) 55%, transparent)';
const TRACK = 'bg-[color-mix(in_srgb,var(--fg-full)_5%,transparent)]';
/** Each bar / record row starts this much after the one before. */
const ROW_STEP_S = 0.17;
/** Above this many points a time series is a line, not columns. */
const MAX_COLUMNS = 24;
const GROW = { duration: 0.65, ease: [0.22, 1, 0.36, 1] } as const;

export const formatCell = (value: Cell): string =>
  value === null ? '—' : typeof value === 'number' ? value.toLocaleString() : value;

interface ViewProps {
  result: DatabaseResult;
  isLive: boolean;
}

function NumberCell({ value, isLive, delayMs }: { value: Cell; isLive: boolean; delayMs?: number }) {
  return typeof value === 'number' ? <CountUp value={value} isLive={isLive} delayMs={delayMs} /> : <>{formatCell(value)}</>;
}

function BigNumber({ result, isLive }: ViewProps) {
  return (
    <div className="flex flex-col gap-0.5 py-1">
      <span className="text-[2.6em] font-semibold leading-none tracking-[-0.02em] text-fg-full tabular-nums">
        <NumberCell value={result.rows[0][0]} isLive={isLive} />
      </span>
      <span className="font-mono text-fg-muted">{result.columns[0]}</span>
    </div>
  );
}

function Bars({ result, isLive }: ViewProps) {
  const isReduced = useReducedMotion() ?? false;
  const chart = chartColumns(result.columns, result.rows);
  if (!chart) return <DataTable result={result} />;
  const column = chart.values[0];
  const values = result.rows.map((row) => Number(row[column]));
  const max = Math.max(...values, Number.MIN_VALUE);
  const isAnimated = isLive && !isReduced;
  return (
    <div className="flex flex-col gap-[7px] py-0.5">
      {result.rows.map((row, index) => (
        <div key={index} className="flex items-center gap-2.5">
          <span className="w-[30%] max-w-32 shrink-0 truncate text-fg-prominent" title={formatCell(row[chart.label])}>{formatCell(row[chart.label])}</span>
          <span className={`h-2 flex-1 overflow-hidden rounded-[2px] ${TRACK}`}>
            <motion.span
              className="block h-full rounded-[2px]"
              style={{ background: values[index] === max ? INK : SOFT_INK }}
              initial={isAnimated ? { width: 0 } : false}
              animate={{ width: `${(values[index] / max) * 100}%` }}
              transition={{ ...GROW, delay: index * ROW_STEP_S }}
            />
          </span>
          <span className="w-14 shrink-0 text-right font-mono text-fg-prominent tabular-nums">
            <NumberCell value={row[column]} isLive={isLive} delayMs={index * ROW_STEP_S * 1000} />
          </span>
        </div>
      ))}
    </div>
  );
}

function TimeChart({ result, isLive }: ViewProps) {
  const isReduced = useReducedMotion() ?? false;
  const chart = chartColumns(result.columns, result.rows);
  if (!chart) return <DataTable result={result} />;
  const series = chart.values.map((column) => result.rows.map((row) => Number(row[column])));
  const max = Math.max(...series.flat(), Number.MIN_VALUE);
  const first = series[0];
  const average = first.reduce((sum, value) => sum + value, 0) / first.length;
  const isLine = result.rows.length > MAX_COLUMNS || series.length > 1;
  const labelOf = (index: number) => formatCell(result.rows[index][chart.label]);
  return (
    <div className="flex flex-col gap-1">
      <span className="font-mono">{chart.values.map((column) => result.columns[column]).join(' · ')}</span>
      {isLine ? (
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-[72px] w-full overflow-visible" role="img" aria-label="Values over time">
          {series.map((values, index) => (
            <motion.polyline
              key={index}
              fill="none"
              stroke={INK}
              strokeOpacity={Math.max(0.3, 1 - index * 0.25)}
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
              points={values.map((value, i) => `${(i / Math.max(1, values.length - 1)) * 100},${40 - (value / max) * 38}`).join(' ')}
              // Fades in rather than drawing in: framer's pathLength dashes are measured in viewBox
              // units, but non-scaling-stroke draws them in screen pixels, so the line came out in pieces.
              initial={isLive && !isReduced ? { opacity: 0 } : false}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.9, ease: 'easeOut' }}
            />
          ))}
        </svg>
      ) : (
        <div className="flex h-[72px] items-end gap-1">
          {first.map((value, index) => (
            <motion.span
              key={index}
              title={`${labelOf(index)}: ${formatCell(result.rows[index][chart.values[0]])}`}
              className="min-w-[3px] flex-1 rounded-t-[2px]"
              style={{ background: index === first.length - 1 ? INK : SOFT_INK }}
              initial={isLive && !isReduced ? { height: 0 } : false}
              animate={{ height: `${(value / max) * 100}%` }}
              transition={{ ...GROW, delay: index * 0.04 }}
            />
          ))}
        </div>
      )}
      <div className="flex justify-between font-mono text-fg-faint">
        <span>{labelOf(0)}</span>
        <span>avg {Number(average.toFixed(2)).toLocaleString()}</span>
        <span>{labelOf(result.rows.length - 1)}</span>
      </div>
    </div>
  );
}

function RecordCard({ result, isLive }: ViewProps) {
  const isReduced = useReducedMotion() ?? false;
  const slide = (index: number) =>
    isLive && !isReduced
      ? { initial: { opacity: 0, y: -6 }, animate: { opacity: 1, y: 0 }, transition: { delay: index * 0.06, duration: 0.38 } }
      : {};
  return (
    <div className="grid grid-cols-[minmax(5rem,auto)_minmax(0,1fr)] gap-x-2.5 gap-y-[5px] py-0.5">
      {result.columns.map((column, index) => (
        <Fragment key={column + index}>
          <motion.span className="truncate font-mono" {...slide(index)}>{column}</motion.span>
          <motion.span className="break-words text-fg-prominent tabular-nums" {...slide(index)}>{formatCell(result.rows[0][index])}</motion.span>
        </Fragment>
      ))}
    </div>
  );
}

/** Same look as a markdown table in a reply (ui/MarkdownContent `MarkdownTable`). */
export function DataTable({ result }: { result: Pick<DatabaseResult, 'columns' | 'rows'> }) {
  const text = result.rows.map((row) => row.map(formatCell));
  const numeric = numericColumns(text);
  const align = (column: number) => (numeric.has(column) ? 'text-right' : 'text-left');
  return (
    <div className="max-h-72 overflow-auto rounded-chat border border-border-subtle bg-bg-dashboard-card">
      <table className="w-full border-collapse text-[0.92em]">
        <thead className="sticky top-0 bg-bg-dashboard-card">
          <tr className="border-b border-border-default bg-[color-mix(in_srgb,var(--fg-full)_4%,transparent)]">
            {result.columns.map((column, index) => (
              <th key={index} scope="col" className={`whitespace-nowrap px-2.5 py-1.5 text-[0.82em] font-medium uppercase tracking-label text-fg-muted ${align(index)}`}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {text.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-t border-border-subtle first:border-t-0 hover:bg-[color-mix(in_srgb,var(--fg-full)_3%,transparent)]">
              {row.map((cell, column) => (
                <td
                  key={column}
                  // One line per row, however wordy: long cells truncate, the full text is on hover.
                  title={cell.length > 30 ? cell : undefined}
                  className={`max-w-64 truncate whitespace-nowrap px-2 py-1 ${align(column)} ${numeric.has(column) ? 'tabular-nums' : ''} ${column === 0 ? 'font-medium text-fg-prominent' : ''} ${cellTone(cell) === 'empty' ? 'text-fg-faint' : ''}`}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Group colors for the overview's dots, most common group first. */
const GROUP_INKS = ['var(--accent-lab)', 'var(--accent-link)', 'var(--accent-tag)', 'var(--accent-warning)', 'var(--accent-trash)', 'var(--accent-link-broken)'];
/** Dots drawn before the rest are summed up as "+N". */
const MAX_DOTS = 120;
const DOT_STEP_S = 0.012;

/** The result as a shape, not a grid: one dot per row, colored by the column that sorts the
 *  rows into a few kinds, a legend with counts, and what the first few rows are called.
 *  The rows themselves are one click away (Table). */
function Overview({ result, isLive }: ViewProps) {
  const isReduced = useReducedMotion() ?? false;
  const { samples, groupColumn, groups, rowGroups } = overviewOf(result.columns, result.rows);
  const dots = rowGroups.slice(0, MAX_DOTS);
  const extra = result.rows.length - dots.length;
  const named = samples.join(', ');
  const isAnimated = isLive && !isReduced;
  return (
    <div className="flex flex-col gap-1.5 py-0.5">
      <div className="flex flex-wrap items-center gap-[3px]" aria-hidden>
        {dots.map((group, index) => (
          <motion.span
            key={index}
            className="h-[7px] w-[7px] rounded-[2px]"
            style={{ background: GROUP_INKS[group % GROUP_INKS.length] }}
            initial={isAnimated ? { opacity: 0, scale: 0.3 } : false}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: index * DOT_STEP_S, type: 'spring', stiffness: 500, damping: 22 }}
          />
        ))}
        {extra > 0 && <span className="ml-1 font-mono">+{extra}</span>}
      </div>
      <span className="min-w-0 truncate text-fg-muted">
        <span className="font-medium text-fg-prominent">{result.rows.length}{result.truncated ? '+' : ''} rows</span>
        {named && <> · {named}{result.rows.length > samples.length ? ', …' : ''}</>}
      </span>
      {groupColumn !== null && (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono">
          <span className="text-fg-faint">{result.columns[groupColumn]}</span>
          {groups.map((group, index) => (
            <span key={group.value} className="flex items-center gap-1.5">
              <span className="h-[7px] w-[7px] rounded-[2px]" style={{ background: GROUP_INKS[index % GROUP_INKS.length] }} />
              <span className="text-fg-muted">{group.value}</span>
              <span className="tabular-nums text-fg-prominent">{group.count}</span>
            </span>
          ))}
        </span>
      )}
    </div>
  );
}

/** Rows listed before "+N more rows". */
const LIST_ROWS = 8;

/** Wordy or wide results: each row a title with its short fields beside it and its prose
 *  as a two-line excerpt under it (click a row for all of it). */
function ListView({ result, isLive }: ViewProps) {
  const isReduced = useReducedMotion() ?? false;
  const [isAll, setIsAll] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const { title, meta, body } = listColumns(result.columns, result.rows);
  const rows = isAll ? result.rows : result.rows.slice(0, LIST_ROWS);
  const hidden = result.rows.length - rows.length;
  return (
    <div className="flex flex-col">
      {rows.map((row, index) => {
        const isExpanded = expanded === index;
        const fields = meta.filter((column) => row[column] !== null && row[column] !== '');
        return (
          <motion.button
            key={index}
            type="button"
            aria-expanded={body === null ? undefined : isExpanded}
            onClick={() => setExpanded(isExpanded ? null : index)}
            className="flex min-w-0 flex-col gap-0.5 border-t border-[color-mix(in_srgb,var(--fg-full)_6%,transparent)] py-1.5 text-left first:border-t-0 first:pt-0.5 hover:bg-[color-mix(in_srgb,var(--fg-full)_3%,transparent)]"
            initial={isLive && !isReduced && index < LIST_ROWS ? { opacity: 0, y: -4 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.05, duration: 0.3 }}
          >
            <span className="flex min-w-0 items-baseline gap-2">
              <span className={`min-w-0 font-medium text-fg-prominent ${isExpanded ? 'break-words' : 'truncate'}`}>{formatCell(row[title])}</span>
              <span className="flex min-w-0 shrink items-baseline gap-2 overflow-hidden whitespace-nowrap font-mono text-fg-faint">
                {fields.map((column) => (
                  <span key={column} title={result.columns[column]} className="truncate">{formatCell(row[column])}</span>
                ))}
              </span>
            </span>
            {body !== null && row[body] !== null && (
              <span className={`text-fg-muted ${isExpanded ? 'whitespace-pre-wrap break-words' : 'line-clamp-2'}`}>{formatCell(row[body])}</span>
            )}
          </motion.button>
        );
      })}
      {hidden > 0 && (
        <button type="button" onClick={() => setIsAll(true)} className="pt-1 text-left font-mono hover:text-fg-muted">
          + {hidden} more rows
        </button>
      )}
    </div>
  );
}

function EmptyRows() {
  return (
    <div className="flex items-center gap-2 py-0.5 text-fg-muted">
      <MinusCircle size={ICON_SIZE.sm} />
      No matching rows
    </div>
  );
}

export function ResultView({ view, result, isLive }: ViewProps & { view: DatabaseView }) {
  switch (view) {
    case 'empty':
      return <EmptyRows />;
    case 'number':
      return <BigNumber result={result} isLive={isLive} />;
    case 'bars':
      return <Bars result={result} isLive={isLive} />;
    case 'time':
      return <TimeChart result={result} isLive={isLive} />;
    case 'record':
      return <RecordCard result={result} isLive={isLive} />;
    case 'overview':
      return <Overview result={result} isLive={isLive} />;
    case 'list':
      return <ListView result={result} isLive={isLive} />;
    case 'table':
      return <DataTable result={result} />;
  }
}
