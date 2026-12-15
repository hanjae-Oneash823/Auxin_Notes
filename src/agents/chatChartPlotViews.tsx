// Plotted chat charts added for statistics (agents/chatChart.ts): scatter (x against y, with a trend
// line), band (an average with its usual range, y-axis zoomed to the data) and forecast (history, then
// a fan of likely values). Same hover readout as chatChartViews.tsx.
import type { ReactNode } from 'react';
import { formatValue, leastSquares, niceTicks } from './chatChart';
import { inkOf, useHover, withUnit, type ViewProps } from './chatChartViews';

const FAINT = 'var(--fg-faint)';
const LIGHT = 'color-mix(in srgb, var(--fg-full) 85%, transparent)';
/** Room around the data when the axis does not start at zero. */
const PAD = 0.08;

function padded(values: number[]): [number, number] {
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const pad = (high - low) * PAD || Math.abs(high) * PAD || 1;
  return [low - pad, high + pad];
}

// ── scatter ──
const W = 480;
const H = 190;
const M = { left: 34, right: 10, top: 10, bottom: 20 };

export function ScatterView({ chart, onReadout }: ViewProps) {
  const hover = useHover(onReadout);
  const { points } = chart;
  const [xLow, xHigh] = padded(points.map((point) => point.x));
  const [yLow, yHigh] = padded(points.map((point) => point.y));
  const sx = (x: number) => M.left + ((x - xLow) / (xHigh - xLow)) * (W - M.left - M.right);
  const sy = (y: number) => M.top + (1 - (y - yLow) / (yHigh - yLow)) * (H - M.top - M.bottom);
  const ink = inkOf(chart);
  const line = chart.trend ? leastSquares(points) : null;
  const [x0, x1] = [Math.min(...points.map((point) => point.x)), Math.max(...points.map((point) => point.x))];
  const axisText = { fill: FAINT, fontSize: 10, className: 'font-mono' };
  const xName = chart.xLabel ?? 'x';
  const yName = chart.yLabel ?? 'y';
  return (
    <div className="flex flex-col gap-1" onMouseLeave={hover.leave}>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full overflow-visible" aria-hidden>
        {niceTicks(yLow, yHigh, 4).map((tick) => (
          <g key={`y${tick}`}>
            <line x1={M.left} x2={W - M.right} y1={sy(tick)} y2={sy(tick)} stroke="var(--border-subtle)" />
            <text x={M.left - 6} y={sy(tick) + 3.5} textAnchor="end" {...axisText}>{formatValue(tick)}</text>
          </g>
        ))}
        {niceTicks(xLow, xHigh, 5).map((tick) => (
          <text key={`x${tick}`} x={sx(tick)} y={H - 4} textAnchor="middle" {...axisText}>{formatValue(tick)}</text>
        ))}
        {points.map((point, index) => (
          <circle key={index} cx={sx(point.x)} cy={sy(point.y)} r={hover.hot === index ? 5 : 3.2} fill={point.color ?? ink} fillOpacity={hover.hot === null || hover.hot === index ? 0.75 : 0.3} />
        ))}
        {line && <line x1={sx(x0)} y1={sy(line.slope * x0 + line.intercept)} x2={sx(x1)} y2={sy(line.slope * x1 + line.intercept)} stroke={ink} strokeWidth={1.5} />}
        {chart.stat && (
          <text x={line ? sx(x1) : W - M.right} y={line ? sy(line.slope * x1 + line.intercept) - 8 : M.top + 4} textAnchor="end" fill={ink} fontSize={11} fontWeight={600} className="font-mono">
            {chart.stat}
          </text>
        )}
        {points.map((point, index) => (
          <circle
            key={`hit${index}`}
            cx={sx(point.x)}
            cy={sy(point.y)}
            r={8}
            fill="transparent"
            onMouseEnter={() => hover.enter(index, `${xName} ${formatValue(point.x)} · ${yName} ${formatValue(point.y)}${chart.unit ? ` ${chart.unit}` : ''}`)}
          />
        ))}
      </svg>
      <div className="flex justify-between font-mono text-[0.82em] text-fg-faint">
        <span>↑ {yName}</span>
        <span>{xName} →</span>
      </div>
    </div>
  );
}

// ── shared by band and forecast: a 0..100 × 0..40 plot with hover columns ──
const xAt = (index: number, count: number) => (count <= 1 ? 50 : (index / (count - 1)) * 100);
const yAt = (value: number, low: number, high: number) => ((value - low) / (high - low || 1)) * 100;

/** SVG coordinates for (index, value) pairs. */
function polyPoints(pairs: [number, number][], count: number, low: number, high: number): string {
  return pairs.map(([index, value]) => `${xAt(index, count).toFixed(2)},${(40 - (yAt(value, low, high) / 100) * 40).toFixed(2)}`).join(' ');
}

interface Column {
  readout: string;
  value: number;
  color: string;
}

interface PlotProps {
  count: number;
  low: number;
  high: number;
  ticks?: number[];
  svg: ReactNode;
  overlay: ReactNode;
  columns: Column[];
  onReadout: ViewProps['onReadout'];
  first: string;
  last: string;
}

function Plot({ count, low, high, ticks = [], svg, overlay, columns, onReadout, first, last }: PlotProps) {
  const hover = useHover(onReadout);
  const width = 100 / Math.max(1, count - 1);
  return (
    <div className={`flex flex-col gap-1.5 ${ticks.length ? 'pl-8' : ''}`}>
      <div className="relative mr-[5.5em] h-[140px]">
        {ticks.map((tick) => (
          <span key={tick} className="absolute inset-x-0 border-t border-[color-mix(in_srgb,var(--fg-full)_5%,transparent)]" style={{ bottom: `${yAt(tick, low, high)}%` }}>
            <span className="absolute right-full -translate-y-1/2 pr-1.5 font-mono text-[0.8em] text-fg-faint">{formatValue(tick)}</span>
          </span>
        ))}
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden className="absolute inset-0 h-full w-full overflow-visible">{svg}</svg>
        {overlay}
        <div className="absolute inset-0" onMouseLeave={hover.leave}>
          {columns.map((column, index) => (
            <div key={index} className="absolute inset-y-0" style={{ left: `${xAt(index, count) - width / 2}%`, width: `${width}%` }} onMouseEnter={() => hover.enter(index, column.readout)}>
              {hover.hot === index && (
                <>
                  <span className="absolute inset-y-0 left-1/2 border-l border-border-default" />
                  <span className="absolute left-1/2 h-[7px] w-[7px] -translate-x-1/2 translate-y-1/2 rounded-full" style={{ bottom: `${yAt(column.value, low, high)}%`, background: column.color }} />
                </>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="mr-[5.5em] flex justify-between font-mono text-[0.85em] text-fg-faint">
        <span>{first}</span>
        <span>{last}</span>
      </div>
    </div>
  );
}

const atPoint = (left: number, bottom: number) => ({ left: `${left}%`, bottom: `${bottom}%` });

/** The number at a line's end; the unit is in the readout and table, so it can't push past the box. */
function EndLabel({ bottom, color, children }: { bottom: number; color: string; children: ReactNode }) {
  return (
    <span className="pointer-events-none absolute left-full translate-y-1/2 whitespace-nowrap pl-2.5 font-mono text-[0.88em] font-semibold" style={{ bottom: `${bottom}%`, color }}>
      {children}
    </span>
  );
}

/** A rolling average (line) inside its usual range (shaded), the raw days as dots; the y-axis fits the data. */
export function BandView({ chart, onReadout }: ViewProps) {
  const { data } = chart;
  const ink = inkOf(chart);
  const [low, high] = padded(data.flatMap((point) => [point.low!, point.high!, point.value, ...(point.raw !== undefined ? [point.raw] : [])]));
  const count = data.length;
  const upper = data.map((point, index): [number, number] => [index, point.high!]);
  const lower = data.map((point, index): [number, number] => [index, point.low!]).reverse();
  const last = data[count - 1];
  const columns = data.map((point) => ({
    readout: `${point.label} — avg ${withUnit(chart, point.value)} (usual ${formatValue(point.low!)}–${formatValue(point.high!)})${point.raw !== undefined ? ` · day ${formatValue(point.raw)}` : ''}`,
    value: point.value,
    color: ink,
  }));
  const overlay = (
    <>
      {data.map((point, index) =>
        point.raw === undefined ? null : (
          <span key={index} className="pointer-events-none absolute h-[3px] w-[3px] -translate-x-1/2 translate-y-1/2 rounded-full bg-[color-mix(in_srgb,var(--fg-full)_30%,transparent)]" style={atPoint(xAt(index, count), yAt(point.raw, low, high))} />
        ),
      )}
      <EndLabel bottom={yAt(last.value, low, high)} color={ink}>{formatValue(last.value)}</EndLabel>
    </>
  );
  const svg = (
    <>
      <polygon points={polyPoints([...upper, ...lower], count, low, high)} fill={`color-mix(in srgb, ${ink} 14%, transparent)`} />
      <polyline points={polyPoints(data.map((point, index) => [index, point.value]), count, low, high)} fill="none" stroke={ink} strokeWidth={1.75} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </>
  );
  return <Plot count={count} low={low} high={high} ticks={niceTicks(low, high, 3)} svg={svg} overlay={overlay} columns={columns} onReadout={onReadout} first={data[0].label} last={last.label} />;
}

/** History as a solid line to today, then the projection: likely value dashed inside its shaded spread. */
export function ForecastView({ chart, onReadout }: ViewProps) {
  const { data: history, projection } = chart;
  const ink = inkOf(chart);
  const count = history.length + projection.length;
  const start = history.length - 1;
  const today = history[start];
  const all = [...history.map((point) => point.value), ...projection.flatMap((point) => [point.value, point.low!, point.high!])];
  const [low, high] = [Math.min(0, ...all), Math.max(...all, Number.MIN_VALUE) * 1.08];
  const ahead = (pick: 'value' | 'low' | 'high'): [number, number][] => [[start, today.value], ...projection.map((point, index): [number, number] => [start + 1 + index, point[pick]!])];
  const done = projection.findIndex((point) => point.value <= 0);
  const end = projection[projection.length - 1];
  const columns = [
    ...history.map((point) => ({ readout: `${point.label} — ${withUnit(chart, point.value)}`, value: point.value, color: LIGHT })),
    ...projection.map((point) => ({ readout: `${point.label} — likely ${withUnit(chart, point.value)} (${formatValue(point.low!)}–${formatValue(point.high!)})`, value: point.value, color: ink })),
  ];
  const overlay = (
    <>
      <span className="pointer-events-none absolute h-1.5 w-1.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-fg-full" style={atPoint(xAt(start, count), yAt(today.value, low, high))} />
      <span className="pointer-events-none absolute whitespace-nowrap pl-2 font-mono text-[0.85em] text-fg-prominent" style={{ left: `${xAt(start, count)}%`, bottom: `calc(${yAt(today.value, low, high)}% + 4px)` }}>
        today · {formatValue(today.value)}
      </span>
      {done === -1 ? (
        <EndLabel bottom={yAt(end.value, low, high)} color={ink}>{formatValue(end.value)}</EndLabel>
      ) : (
        <span className="pointer-events-none absolute bottom-1 -translate-x-1/2 whitespace-nowrap px-1 font-mono text-[0.85em] font-semibold" style={{ left: `${xAt(history.length + done, count)}%`, color: ink }}>
          ≈ {projection[done].label}
        </span>
      )}
    </>
  );
  const svg = (
    <>
      <polygon points={polyPoints([...ahead('high'), ...ahead('low').reverse()], count, low, high)} fill={`color-mix(in srgb, ${ink} 18%, transparent)`} />
      <polyline points={polyPoints(history.map((point, index) => [index, point.value]), count, low, high)} fill="none" stroke={LIGHT} strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <polyline points={polyPoints(ahead('value'), count, low, high)} fill="none" stroke={ink} strokeWidth={1.5} strokeDasharray="3 2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </>
  );
  return <Plot count={count} low={low} high={high} svg={svg} overlay={overlay} columns={columns} onReadout={onReadout} first={history[0].label} last={end.label} />;
}
