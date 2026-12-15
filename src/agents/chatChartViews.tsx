// One view per chat chart type (agents/chatChart.ts): grey unless highlighted or colored by
// the agent, labels on the data instead of legends, hover reports the exact value up to the
// caption (ChatChartBlock). Same marks as the database card (DatabaseViews.tsx): thin bars, mono.
import { useState, type CSSProperties, type ReactNode } from 'react';
import { formatUnit, formatValue, logTicks, niceTicks, spreadLabels, tickText, type ChatChartSpec, type ChartPoint } from './chatChart';

export interface ViewProps {
  chart: ChatChartSpec;
  onReadout: (text: string | null) => void;
}

const INK = 'var(--accent-lab)';
export const GREY = 'color-mix(in srgb, var(--fg-full) 24%, transparent)';
/** Series / part colors after the first, lightest last. */
const GREYS = ['32%', '16%', '48%', '9%', '24%'].map((share) => `color-mix(in srgb, var(--fg-full) ${share}, transparent)`);
const DIM = 0.4;
/** Room above the tallest point in a line chart. */
const HEADROOM = 1.15;
const DAY_MS = 86_400_000;
/** Line end labels: one text line (~13 px) of the 120 px plot, in percent. */
const END_LABEL_GAP = 11;

export { formatValue };
export const withUnit = (chart: ChatChartSpec, value: number) => formatUnit(value, chart.unit);
export const percent = (part: number, whole: number) => `${(whole === 0 ? 0 : (part / whole) * 100).toFixed(2)}%`;
export const inkOf = (chart: ChatChartSpec) => chart.color ?? INK;
export const isMarked = (chart: ChatChartSpec, label: string) => chart.highlight === label;

/** Single marks (bar, change, progress): the agent's color, else highlight vs grey, else all in the chart color. */
function markColor(chart: ChatChartSpec, point: ChartPoint): string {
  if (point.color) return point.color;
  if (!chart.highlight) return inkOf(chart);
  return isMarked(chart, point.label) ? inkOf(chart) : GREY;
}

/** Parts of a whole (series, shares): the agent's color, else the first (or highlighted) in the chart color, the rest grey shades. */
export function partColor(chart: ChatChartSpec, name: string, index: number, own?: string): string {
  if (own) return own;
  const isLead = chart.highlight ? isMarked(chart, name) : index === 0;
  return isLead ? inkOf(chart) : GREYS[index % GREYS.length];
}

export function useHover(onReadout: ViewProps['onReadout']) {
  const [hot, setHot] = useState<number | null>(null);
  return {
    hot,
    enter: (index: number, text: string) => {
      setHot(index);
      onReadout(text);
    },
    leave: () => {
      setHot(null);
      onReadout(null);
    },
    opacity: (index: number) => (hot !== null && hot !== index ? DIM : 1),
  };
}

/** Sizes the row label column (Row) to the longest label, capped so long names truncate. */
export function labelColumn(labels: string[]): CSSProperties {
  const longest = Math.max(0, ...labels.map((label) => label.length));
  return { '--label-w': `min(${longest + 1}ch, 8rem)` } as CSSProperties;
}

interface RowProps {
  label: string;
  children: ReactNode;
  end?: ReactNode;
  onEnter?: () => void;
  opacity?: number;
}

export function Row({ label, children, end, onEnter, opacity = 1 }: RowProps) {
  return (
    <div className="flex h-6 items-center gap-3" style={{ opacity }} onMouseEnter={onEnter}>
      <span className="w-[var(--label-w)] shrink-0 truncate text-fg-prominent" title={label}>{label}</span>
      {children}
      {end}
    </div>
  );
}

export const endNumber = (text: string, color?: string) => (
  <span className="shrink-0 text-right font-mono tabular-nums text-fg-prominent" style={{ color }}>{text}</span>
);

export function BarsView({ chart, onReadout }: ViewProps) {
  const hover = useHover(onReadout);
  const max = Math.max(...chart.data.map((point) => point.value), Number.MIN_VALUE);
  const numberWidth = `${Math.max(...chart.data.map((point) => withUnit(chart, point.value).length))}ch`;
  return (
    <div className="flex flex-col gap-0.5" style={labelColumn(chart.data.map((point) => point.label))} onMouseLeave={hover.leave}>
      {chart.data.map((point, index) => (
        <Row key={index} label={point.label} opacity={hover.opacity(index)} onEnter={() => hover.enter(index, `${point.label} — ${withUnit(chart, point.value)}`)}>
          <span className="shrink-0 text-right font-mono tabular-nums text-fg-prominent" style={{ width: numberWidth, color: isMarked(chart, point.label) ? inkOf(chart) : undefined }}>
            {withUnit(chart, point.value)}
          </span>
          <span className="flex-1">
            <span className="block h-1.5 rounded-[1px]" style={{ width: percent(point.value, max), background: markColor(chart, point) }} />
          </span>
        </Row>
      ))}
    </div>
  );
}

export function ChangeView({ chart, onReadout }: ViewProps) {
  const hover = useHover(onReadout);
  const max = Math.max(...chart.data.map((point) => Math.abs(point.value)), Number.MIN_VALUE);
  const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${formatValue(Math.abs(value))}`;
  const colorOf = (point: ChartPoint) => point.color ?? (chart.highlight ? markColor(chart, point) : point.value >= 0 ? inkOf(chart) : GREY);
  return (
    <div className="flex flex-col gap-0.5" style={labelColumn(chart.data.map((point) => point.label))} onMouseLeave={hover.leave}>
      {chart.data.map((point, index) => {
        // Leaves room beside the longest bar for its number.
        const width = percent(Math.abs(point.value) * 0.75, max);
        const label = <span className="shrink-0 font-mono text-fg-muted">{signed(point.value)}</span>;
        const bar = <span className="h-1.5 shrink-0" style={{ width, background: colorOf(point) }} />;
        return (
          <Row key={index} label={point.label} opacity={hover.opacity(index)} onEnter={() => hover.enter(index, `${point.label} — ${signed(point.value)}${chart.unit ? ` ${chart.unit}` : ''}`)}>
            <span className="flex h-full flex-1">
              <span className="flex flex-1 items-center justify-end gap-1.5">{point.value < 0 && <>{label}{bar}</>}</span>
              <span className="flex flex-1 items-center gap-1.5 border-l border-border-default">{point.value >= 0 && <>{bar}{label}</>}</span>
            </span>
          </Row>
        );
      })}
    </div>
  );
}

export function ProgressView({ chart, onReadout }: ViewProps) {
  const hover = useHover(onReadout);
  return (
    <div className="flex flex-col gap-1" style={labelColumn(chart.data.map((point) => point.label))} onMouseLeave={hover.leave}>
      {chart.data.map((point, index) => {
        const target = point.target ?? 1;
        const scale = Math.max(point.value, target) * HEADROOM;
        const isMet = point.value >= target;
        const color = point.color ?? (isMet || isMarked(chart, point.label) ? inkOf(chart) : GREY);
        const share = Math.round((point.value / target) * 100);
        return (
          <Row
            key={index}
            label={point.label}
            opacity={hover.opacity(index)}
            onEnter={() => hover.enter(index, `${point.label} — ${withUnit(chart, point.value)} of ${formatValue(target)} · ${share}%`)}
            end={endNumber(`${formatValue(point.value)} / ${formatValue(target)}`, isMet ? color : undefined)}
          >
            <span className="relative h-full flex-1">
              <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-[1px] bg-[color-mix(in_srgb,var(--fg-full)_6%,transparent)]" />
              <span className="absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded-[1px]" style={{ width: percent(point.value, scale), background: color }} />
              <span className="absolute top-1/2 h-3.5 -translate-y-1/2 border-l-2 border-fg-prominent" style={{ left: percent(target, scale) }} title="target" />
            </span>
          </Row>
        );
      })}
    </div>
  );
}

export function StackedView({ chart, onReadout }: ViewProps) {
  const hover = useHover(onReadout);
  const totals = chart.labels.map((_, row) => chart.series.reduce((sum, series) => sum + series.values[row], 0));
  const max = Math.max(...totals, Number.MIN_VALUE);
  const colors = chart.series.map((series, index) => partColor(chart, series.name, index, series.color));
  return (
    <div className="flex flex-col gap-0.5" style={labelColumn(chart.labels)} onMouseLeave={hover.leave}>
      <div className="flex flex-wrap items-center gap-x-3 pb-0.5 font-mono text-[0.85em] text-fg-muted">
        {chart.series.map((series, index) => (
          <span key={index} className="flex items-center gap-1.5">
            <span className="h-1.5 w-3 rounded-[1px]" style={{ background: colors[index] }} />
            {series.name}
          </span>
        ))}
      </div>
      {chart.labels.map((label, row) => (
        <Row key={row} label={label} end={endNumber(withUnit(chart, totals[row]))}>
          <span className="flex h-full flex-1 items-center gap-0.5">
            {chart.series.map((series, part) => {
              const id = row * chart.series.length + part;
              const value = series.values[row];
              return (
                <span
                  key={part}
                  className="flex h-full min-w-0 items-center"
                  style={{ width: percent(value, max), opacity: hover.opacity(id) }}
                  onMouseEnter={() => hover.enter(id, `${label} · ${series.name} — ${withUnit(chart, value)}`)}
                >
                  <span className="block h-1.5 w-full rounded-[1px]" style={{ background: colors[part] }} />
                </span>
              );
            })}
          </span>
        </Row>
      ))}
    </div>
  );
}

/** One square per unit while that stays countable; past it, one segmented bar. */
const MAX_SQUARES = 60;
const BIG_SQUARES = 20;

export function ShareView({ chart, onReadout }: ViewProps) {
  const hover = useHover(onReadout);
  const total = chart.data.reduce((sum, point) => sum + point.value, 0);
  const isWaffle = total <= MAX_SQUARES && chart.data.every((point) => Number.isInteger(point.value));
  const square = total <= BIG_SQUARES ? 'h-[18px] w-[18px]' : 'h-[11px] w-[11px]';
  const groups = chart.data.map((point, index) => {
    const share = Math.round((point.value / total) * 100);
    return {
      point,
      share,
      color: partColor(chart, point.label, index, point.color),
      enter: () => hover.enter(index, `${point.label} — ${withUnit(chart, point.value)} of ${formatValue(total)} · ${share}%`),
    };
  });
  const caption = (label: string, share: number) => (
    <span className="truncate font-mono text-[0.85em] text-fg-muted">{label} {share}%</span>
  );
  if (isWaffle) {
    return (
      <div className="flex flex-wrap gap-x-3.5 gap-y-2 py-0.5" onMouseLeave={hover.leave}>
        {groups.map(({ point, color, share, enter }, index) => (
          <div key={index} className="flex min-w-0 flex-col gap-1.5" style={{ opacity: hover.opacity(index) }} onMouseEnter={enter}>
            <div className="flex flex-wrap gap-1">
              {Array.from({ length: point.value }, (_, cell) => <span key={cell} className={`${square} rounded-[2px]`} style={{ background: color }} />)}
            </div>
            {caption(point.label, share)}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="flex gap-0.5 py-0.5" onMouseLeave={hover.leave}>
      {groups.map(({ point, color, share, enter }, index) => (
        <div key={index} className="flex min-w-0 flex-col gap-1.5" style={{ width: percent(point.value, total), opacity: hover.opacity(index) }} onMouseEnter={enter}>
          <span className="block h-2.5 rounded-[2px]" style={{ background: color }} />
          {caption(point.label, share)}
        </div>
      ))}
    </div>
  );
}

/** A line chart's y position (0..100) and ticks: linear from zero with headroom, or log10 padded a tenth each side. */
function lineScale(isLog: boolean, values: number[]): { y: (value: number) => number; ticks: number[] } {
  if (isLog) {
    const [low, high] = [Math.log10(Math.min(...values)), Math.log10(Math.max(...values))];
    const pad = (high - low) * 0.1 || 0.5;
    const [floor, top] = [low - pad, high + pad];
    return { y: (value) => ((Math.log10(value) - floor) / (top - floor)) * 100, ticks: logTicks(10 ** floor, 10 ** top) };
  }
  const floor = Math.min(0, ...values) * HEADROOM;
  const top = Math.max(0, ...values) * HEADROOM || Number.MIN_VALUE;
  return { y: (value) => ((value - floor) / (top - floor)) * 100, ticks: niceTicks(Math.min(0, ...values), Math.max(0, ...values), 3) };
}

/** time (one series from data) and lines (labels + series): lines named at their ends. */
export function LineView({ chart, onReadout }: ViewProps) {
  const hover = useHover(onReadout);
  const isSingle = chart.type === 'time';
  const labels = isSingle ? chart.data.map((point) => point.label) : chart.labels;
  const series = isSingle ? [{ name: chart.title, values: chart.data.map((point) => point.value), color: inkOf(chart) }] : chart.series;
  const colors = series.map((line, index) => partColor(chart, line.name, index, line.color));
  // Zero is always in range: the floor drops below it for negative values so the line stays in the box.
  const values = series.flatMap((line) => line.values);
  const { y, ticks } = lineScale(chart.isLog, values);
  const count = labels.length;
  const last = count - 1;
  const x = (index: number) => ((index + 0.5) / count) * 100;
  const endLabels = spreadLabels(series.map((line) => y(line.values[last])), END_LABEL_GAP);
  const lowest = series[0].values.indexOf(Math.min(...series[0].values));
  const noteAt = chart.note ? labels.indexOf(chart.note.at) : -1;
  const gutter = `pl-9 ${isSingle ? 'mr-[5.5em]' : 'mr-[6.5em]'}`;
  const readout = (index: number) =>
    isSingle
      ? `${labels[index]} — ${withUnit(chart, series[0].values[index])}`
      : `${labels[index]} — ${series.map((line) => `${line.name} ${formatValue(line.values[index])}`).join(' · ')}${chart.unit ? ` ${chart.unit}` : ''}`;
  return (
    <div className="flex flex-col gap-1.5">
      <div className={`relative h-[120px] ${gutter}`}>
        {!chart.isLog && <div className="absolute inset-x-0 border-t border-border-subtle" style={{ bottom: `${y(0)}%` }} />}
        {ticks.map((tick, index) => (
          <span key={tick} className="absolute inset-x-0 border-t border-[color-mix(in_srgb,var(--fg-full)_5%,transparent)]" style={{ bottom: `${y(tick)}%` }}>
            <span className="absolute right-full -translate-y-1/2 whitespace-nowrap pr-1.5 font-mono text-[0.8em] text-fg-faint">{tickText(tick, chart.unit, index === ticks.length - 1)}</span>
          </span>
        ))}
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden className="absolute inset-0 h-full w-full overflow-visible">
          {series.map((line, index) => (
            <polyline
              key={index}
              fill="none"
              stroke={colors[index]}
              strokeWidth={index === 0 ? 1.5 : 1.25}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              points={line.values.map((value, i) => `${x(i)},${40 - (y(value) / 100) * 40}`).join(' ')}
            />
          ))}
        </svg>
        {series.map((line, index) => (
          <span
            key={index}
            className={`absolute max-w-[7em] translate-y-1/2 truncate whitespace-nowrap pl-2.5 font-mono text-[0.88em] ${index === 0 ? 'font-semibold' : 'text-fg-muted'}`}
            style={{ left: `${x(last)}%`, bottom: `${endLabels[index]}%`, color: index === 0 || line.color ? colors[index] : undefined }}
          >
            {isSingle ? withUnit(chart, line.values[last]) : `${line.name} ${formatUnit(line.values[last], '')}`}
          </span>
        ))}
        {isSingle && count > 2 && lowest !== last && (
          <span
            className="absolute h-[5px] w-[5px] -translate-x-1/2 translate-y-1/2 rounded-full bg-fg-muted"
            style={{ left: `${x(lowest)}%`, bottom: `${y(series[0].values[lowest])}%` }}
            title={`low ${formatValue(series[0].values[lowest])}`}
          />
        )}
        {chart.note && noteAt !== -1 && (
          <span
            className={`pointer-events-none absolute flex flex-col gap-0.5 whitespace-nowrap font-mono text-[0.85em] text-fg-muted ${x(noteAt) > 60 ? 'items-end' : 'items-start'}`}
            style={{ left: `${x(noteAt)}%`, bottom: `calc(${y(Math.max(...series.map((line) => line.values[noteAt])))}% + 7px)`, transform: x(noteAt) > 60 ? 'translateX(-100%)' : undefined }}
          >
            {chart.note.text}
            <span className="h-3 border-l border-border-strong" />
          </span>
        )}
        <div className="absolute inset-0 flex" onMouseLeave={hover.leave}>
          {labels.map((_, index) => (
            <div key={index} className="relative flex-1" onMouseEnter={() => hover.enter(index, readout(index))}>
              {hover.hot === index && (
                <>
                  <span className="absolute inset-y-0 left-1/2 border-l border-border-default" />
                  {series.map((line, s) => (
                    <span key={s} className="absolute left-1/2 h-[7px] w-[7px] -translate-x-1/2 translate-y-1/2 rounded-full" style={{ bottom: `${y(line.values[index])}%`, background: colors[s] }} />
                  ))}
                </>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className={`flex justify-between font-mono text-[0.85em] text-fg-faint ${gutter}`}>
        <span>{labels[0]}</span>
        {count > 1 && <span>{labels[last]}</span>}
      </div>
    </div>
  );
}

const WEEKDAYS = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];
export const LEVEL_SHARES = ['30%', '55%', '80%', '100%'];
/** Past half a year, cells shrink so the grid still fits a chat column. */
const WIDE_WEEKS = 26;

/** Daily values as weeks (columns) × weekdays (rows), darker = more. */
export function CalendarView({ chart, onReadout }: ViewProps) {
  const hover = useHover(onReadout);
  const byDay = new Map(chart.data.map((point) => [Math.floor(Date.parse(point.label) / DAY_MS), point.value]));
  const days = [...byDay.keys()];
  const first = Math.min(...days);
  const weekday = (day: number) => (new Date(day * DAY_MS).getUTCDay() + 6) % 7;
  const start = first - weekday(first);
  const weeks = Math.floor((Math.max(...days) - start) / 7) + 1;
  const max = Math.max(...byDay.values(), Number.MIN_VALUE);
  const ink = inkOf(chart);
  const levels = ['color-mix(in srgb, var(--fg-full) 6%, transparent)', ...LEVEL_SHARES.map((share) => `color-mix(in srgb, ${ink} ${share}, transparent)`)];
  const level = (value: number) => (value <= 0 ? 0 : Math.max(1, Math.ceil((value / max) * LEVEL_SHARES.length)));
  const cell = weeks > WIDE_WEEKS ? 'h-[11px] w-[11px]' : 'h-[15px] w-[15px]';
  const dateText = (day: number) => new Date(day * DAY_MS).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  return (
    <div className="flex items-end gap-2.5 overflow-x-auto pb-0.5">
      <div className="flex shrink-0 flex-col gap-[3px] font-mono text-[0.78em] text-fg-faint">
        {WEEKDAYS.map((name, index) => (
          <span key={index} className={`${cell.split(' ')[0]} flex items-center`}>{name}</span>
        ))}
      </div>
      <div className="flex shrink-0 gap-[3px]" onMouseLeave={hover.leave}>
        {Array.from({ length: weeks }, (_, week) => (
          <div key={week} className="flex flex-col gap-[3px]">
            {Array.from({ length: 7 }, (_, row) => {
              const day = start + week * 7 + row;
              const value = byDay.get(day);
              if (value === undefined) return <span key={row} className={cell} />;
              const id = week * 7 + row;
              return (
                <span
                  key={row}
                  className={`${cell} rounded-[2px] border`}
                  style={{ background: levels[level(value)], borderColor: hover.hot === id ? 'var(--fg-full)' : 'transparent' }}
                  onMouseEnter={() => hover.enter(id, `${dateText(day)} — ${withUnit(chart, value)}`)}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1 font-mono text-[0.85em] text-fg-faint">
        less
        {levels.map((background, index) => <span key={index} className="h-[10px] w-[10px] rounded-[2px]" style={{ background }} />)}
        more
      </div>
    </div>
  );
}
