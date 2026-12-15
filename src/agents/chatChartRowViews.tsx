// Row- and grid-shaped chat charts added for statistics (agents/chatChart.ts): compare (paired bars),
// dumbbell (before → after), range (estimate with its interval), heatmap (rows × columns) and
// histogram (bins). Same marks and hover readout as chatChartViews.tsx.
import { formatUnit, formatValue, niceTicks, tickText, type ChatChartSpec } from './chatChart';
/** Series readouts (several values, one unit after them all). */
const unitSuffix = (chart: ChatChartSpec) => (chart.unit ? ` ${chart.unit}` : '');
import { GREY, inkOf, isMarked, labelColumn, LEVEL_SHARES, partColor, percent, Row, useHover, withUnit, type ViewProps } from './chatChartViews';

const FROM_DOT = 'color-mix(in srgb, var(--fg-full) 30%, transparent)';
const LIGHT = 'color-mix(in srgb, var(--fg-full) 85%, transparent)';
/** Paired bars stop short of the edge so the number fits beside the longest. */
const BAR_SHARE = 0.82;
const HISTOGRAM_HEADROOM = 1.18;
const along = (value: number, low: number, high: number) => `${(((value - low) / (high - low || 1)) * 100).toFixed(2)}%`;
const span = (size: number, low: number, high: number) => `${((size / (high - low || 1)) * 100).toFixed(2)}%`;

function Legend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 font-mono text-[0.85em] text-fg-muted">
      {items.map((item) => (
        <span key={item.name} className="flex items-center gap-1.5">
          <span className="h-1.5 w-3 rounded-[1px]" style={{ background: item.color }} />
          {item.name}
        </span>
      ))}
    </div>
  );
}

export function CompareView({ chart, onReadout }: ViewProps) {
  const hover = useHover(onReadout);
  const colors = chart.series.map((series, index) => partColor(chart, series.name, index, series.color));
  const max = Math.max(...chart.series.flatMap((series) => series.values), Number.MIN_VALUE);
  const readout = (row: number) =>
    `${chart.labels[row]} — ${chart.series.map((series) => `${series.name} ${formatValue(series.values[row])}`).join(' · ')}${unitSuffix(chart)}`;
  return (
    <div className="flex flex-col gap-2" style={labelColumn(chart.labels)} onMouseLeave={hover.leave}>
      <Legend items={chart.series.map((series, index) => ({ name: series.name, color: colors[index] }))} />
      {chart.labels.map((label, row) => (
        <div key={row} className="flex items-center gap-3" style={{ opacity: hover.opacity(row) }} onMouseEnter={() => hover.enter(row, readout(row))}>
          <span className="w-[var(--label-w)] shrink-0 truncate text-fg-prominent" title={label}>{label}</span>
          <span className="flex flex-1 flex-col gap-[3px] py-0.5">
            {chart.series.map((series, index) => (
              <span key={index} className="flex items-center gap-2">
                <span className="h-1.5 rounded-[1px]" style={{ width: `calc(${percent(series.values[row], max)} * ${BAR_SHARE})`, background: colors[index] }} />
                <span className="font-mono text-[0.85em] tabular-nums text-fg-muted" style={{ color: index === 0 ? colors[0] : undefined }}>
                  {formatValue(series.values[row])}
                </span>
              </span>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

/** series[0] is "before", series[1] "after"; a rise is drawn in the chart color, a fall in light grey. */
export function DumbbellView({ chart, onReadout }: ViewProps) {
  const hover = useHover(onReadout);
  const [from, to] = chart.series;
  const values = [...from.values, ...to.values];
  const low = Math.min(0, ...values);
  const high = Math.max(...values, Number.MIN_VALUE);
  const signed = (value: number) => `${value >= 0 ? '+' : '−'}${formatValue(Math.abs(value))}`;
  return (
    <div className="flex flex-col gap-1" style={labelColumn(chart.labels)} onMouseLeave={hover.leave}>
      <Legend items={[{ name: from.name, color: FROM_DOT }, { name: to.name, color: to.color ?? inkOf(chart) }]} />
      {chart.labels.map((label, row) => {
        const [a, b] = [from.values[row], to.values[row]];
        const isRise = b >= a;
        const ink = to.color ?? (isRise ? inkOf(chart) : LIGHT);
        const readout = `${label} — ${formatValue(a)} → ${formatValue(b)}${unitSuffix(chart)} (${signed(b - a)})`;
        return (
          <Row key={row} label={label} opacity={hover.opacity(row)} onEnter={() => hover.enter(row, readout)}>
            <span className="relative mr-14 h-full flex-1">
              <span
                className="absolute top-1/2 border-t-[1.5px]"
                style={{ left: along(Math.min(a, b), low, high), width: span(Math.abs(b - a), low, high), borderColor: isRise ? `color-mix(in srgb, ${ink} 50%, transparent)` : GREY }}
              />
              <span className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: along(a, low, high), background: FROM_DOT }} />
              <span className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: along(b, low, high), background: ink }} />
              <span className="absolute top-1/2 -translate-y-1/2 whitespace-nowrap pl-2.5 font-mono text-[0.85em] text-fg-muted" style={{ left: along(Math.max(a, b), low, high), color: isRise ? ink : undefined }}>
                {signed(b - a)}
              </span>
            </span>
          </Row>
        );
      })}
    </div>
  );
}

/** The two right-hand columns of a range row: the value and n, fixed widths so rows line up. */
function RangeEnds({ value, n, color, widths }: { value?: string; n?: string; color?: string; widths: [string, string] }) {
  return (
    <>
      <span className="shrink-0 text-right font-mono text-[0.88em] tabular-nums text-fg-prominent" style={{ width: widths[0], color }}>{value}</span>
      <span className="shrink-0 text-right font-mono text-[0.8em] text-fg-faint" style={{ width: widths[1] }}>{n}</span>
    </>
  );
}

/** Estimates with their 95% interval: a tick at the value, a soft bar for the interval, n at the end. */
export function RangeView({ chart, onReadout }: ViewProps) {
  const hover = useHover(onReadout);
  const { reference } = chart;
  const all = chart.data.flatMap((point) => [point.value, point.low ?? point.value, point.high ?? point.value]).concat(reference ? [reference.value] : []);
  const low = Math.min(0, ...all);
  const high = Math.max(...all, Number.MIN_VALUE) * 1.05;
  const endText = (value: number) => formatUnit(value, chart.unit);
  const nText = (n?: number) => (n ? `n=${n}` : '');
  const widths: [string, string] = [
    `${Math.max(...chart.data.map((point) => endText(point.value).length)) + 1}ch`,
    `${Math.max(0, ...chart.data.map((point) => nText(point.n).length)) + 1}ch`,
  ];
  return (
    <div className="flex flex-col gap-0.5" style={labelColumn(chart.data.map((point) => point.label))} onMouseLeave={hover.leave}>
      {reference && (
        <Row label="">
          <span className="relative h-full flex-1">
            <span className="absolute bottom-0.5 -translate-x-1/2 whitespace-nowrap font-mono text-[0.8em] text-fg-faint" style={{ left: along(reference.value, low, high) }}>
              {reference.text} · {formatUnit(reference.value, chart.unit)}
            </span>
          </span>
          <RangeEnds widths={widths} />
        </Row>
      )}
      {chart.data.map((point, index) => {
        const isLead = chart.highlight ? isMarked(chart, point.label) : index === 0;
        const ink = point.color ?? (isLead ? inkOf(chart) : LIGHT);
        const hasInterval = point.low !== undefined && point.high !== undefined;
        const interval = hasInterval ? ` (95% ${formatValue(point.low!)}–${formatValue(point.high!)})` : ' (too few to estimate a range)';
        const readout = `${point.label} — ${withUnit(chart, point.value)}${interval}${point.n ? ` · n ${point.n}` : ''}`;
        return (
          <Row key={index} label={point.label} opacity={hover.opacity(index)} onEnter={() => hover.enter(index, readout)}>
            <span className="relative h-full flex-1">
              {reference && <span className="absolute inset-y-0 border-l border-dashed border-border-strong" style={{ left: along(reference.value, low, high) }} />}
              {hasInterval && (
                <span
                  className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-[3px]"
                  style={{ left: along(point.low!, low, high), width: span(point.high! - point.low!, low, high), background: `color-mix(in srgb, ${ink} ${isLead ? 30 : 16}%, transparent)` }}
                />
              )}
              <span className="absolute top-1/2 h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2" style={{ left: along(point.value, low, high), background: ink }} />
            </span>
            <RangeEnds value={endText(point.value)} n={nText(point.n)} color={isLead ? ink : undefined} widths={widths} />
          </Row>
        );
      })}
      <Row label="">
        <span className="relative h-full flex-1 font-mono text-[0.8em] text-fg-faint">
          {niceTicks(low, high, 3).map((tick, index, ticks) => (
            <span key={tick} className={`absolute top-0 whitespace-nowrap ${tickShift(index, ticks.length)}`} style={{ left: along(tick, low, high) }}>{formatValue(tick)}</span>
          ))}
        </span>
        <RangeEnds widths={widths} />
      </Row>
    </div>
  );
}

/** Columns labelled under a heatmap: about eight, evenly spaced. */
const MAX_COLUMN_LABELS = 8;

export function HeatmapView({ chart, onReadout }: ViewProps) {
  const hover = useHover(onReadout);
  const ink = inkOf(chart);
  const max = Math.max(...chart.grid.flat(), Number.MIN_VALUE);
  const levels = ['color-mix(in srgb, var(--fg-full) 6%, transparent)', ...LEVEL_SHARES.map((share) => `color-mix(in srgb, ${ink} ${share}, transparent)`)];
  const level = (value: number) => (value <= 0 ? 0 : Math.max(1, Math.ceil((value / max) * LEVEL_SHARES.length)));
  const every = Math.ceil(chart.columns.length / MAX_COLUMN_LABELS);
  const labelWidth = { width: `${Math.max(...chart.rows.map((row) => row.length)) + 1}ch` };
  return (
    <div className="flex flex-col gap-[3px]" onMouseLeave={hover.leave}>
      {chart.rows.map((row, r) => (
        <div key={r} className="flex items-center gap-[3px]">
          <span className="shrink-0 truncate font-mono text-[0.78em] text-fg-faint" style={labelWidth}>{row}</span>
          {chart.grid[r].map((value, c) => {
            const id = r * chart.columns.length + c;
            return (
              <span
                key={c}
                className="h-4 min-w-0 flex-1 rounded-[2px] border"
                style={{ background: levels[level(value)], borderColor: hover.hot === id ? 'var(--fg-full)' : 'transparent' }}
                onMouseEnter={() => hover.enter(id, `${row} · ${chart.columns[c]} — ${withUnit(chart, value)}`)}
              />
            );
          })}
        </div>
      ))}
      <div className="flex gap-[3px] font-mono text-[0.78em] text-fg-faint">
        <span className="shrink-0" style={labelWidth} />
        {chart.columns.map((column, c) => <span key={c} className="min-w-0 flex-1 overflow-visible whitespace-nowrap">{c % every === 0 ? column : ''}</span>)}
      </div>
      <div className="flex items-center gap-1 self-end pt-1 font-mono text-[0.8em] text-fg-faint">
        less
        {levels.map((background, index) => <span key={index} className="h-[10px] w-[10px] rounded-[2px]" style={{ background }} />)}
        more
      </div>
    </div>
  );
}

/** Axis ticks center on their value, except the last, which ends there so it (and its unit) stays inside the box. */
const tickShift = (index: number, count: number) => (index === count - 1 ? '-translate-x-full' : '-translate-x-1/2');

/** Bins as columns, the fullest in the chart color, with an optional dashed marker (the median, say). */
export function HistogramView({ chart, onReadout }: ViewProps) {
  const hover = useHover(onReadout);
  const { bins, marker } = chart;
  const [low, high] = [bins[0].from, bins[bins.length - 1].to];
  const tallest = Math.max(...bins.map((bin) => bin.count), Number.MIN_VALUE);
  // Room above the tallest bin for the marker's label.
  const top = tallest * HISTOGRAM_HEADROOM;
  const mode = bins.findIndex((bin) => bin.count === tallest);
  const markerAt = marker ? ((marker.at - low) / (high - low || 1)) * 100 : null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative flex h-[120px] gap-[3px] border-b border-border-subtle" onMouseLeave={hover.leave}>
        {bins.map((bin, index) => (
          <div
            key={index}
            className="flex h-full min-w-0 flex-1 items-end"
            style={{ opacity: hover.opacity(index) }}
            onMouseEnter={() => hover.enter(index, `${formatValue(bin.from)}–${formatUnit(bin.to, chart.unit)} — ${formatValue(bin.count)}`)}
          >
            <span className="w-full rounded-t-[1px]" style={{ height: percent(bin.count, top), background: index === mode ? inkOf(chart) : GREY }} />
          </div>
        ))}
        {marker && markerAt !== null && (
          <>
            <span className="pointer-events-none absolute inset-y-0 border-l border-dashed border-fg-muted" style={{ left: `${markerAt}%` }} />
            <span
              className="pointer-events-none absolute top-0 whitespace-nowrap px-1.5 font-mono text-[0.85em] text-fg-full"
              style={{ left: `${markerAt}%`, transform: markerAt > 60 ? 'translateX(-100%)' : undefined }}
            >
              {marker.text} {formatUnit(marker.at, chart.unit)}
            </span>
          </>
        )}
      </div>
      <div className="relative h-[1.2em] font-mono text-[0.85em] text-fg-faint">
        {niceTicks(low, high, 4).map((tick, index, ticks) => (
          <span key={tick} className={`absolute top-0 whitespace-nowrap ${tickShift(index, ticks.length)}`} style={{ left: along(tick, low, high) }}>
            {tickText(tick, chart.unit, index === ticks.length - 1)}
          </span>
        ))}
      </div>
    </div>
  );
}
