// Charts in chat replies: the agent writes a ```chart fenced block holding JSON, and the
// reply renders it with ChatChartBlock's ChatChart (one fixed style; the agent picks the type, the data,
// and optionally colors). Anything that doesn't validate stays a plain code block, so a
// block still streaming in (incomplete JSON) or a bad one never breaks the reply.
import { TEXT_COLORS } from '../ui/richInline.ts';

export const CHART_TYPES = [
  'bar', 'time', 'stacked', 'share', 'lines', 'change', 'progress', 'calendar',
  'compare', 'dumbbell', 'range', 'scatter', 'heatmap', 'histogram', 'band', 'forecast',
] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export interface ChartPoint {
  label: string;
  value: number;
  /** progress only */
  target?: number;
  /** range (95% interval, optional), band (usual range), forecast projection (spread) */
  low?: number;
  high?: number;
  /** range: sample size */
  n?: number;
  /** band: the day's own value under the average */
  raw?: number;
  color?: string;
}
export interface ScatterPoint {
  x: number;
  y: number;
  color?: string;
}
export interface HistogramBin {
  from: number;
  to: number;
  count: number;
}
export interface ChartMarker {
  at: number;
  text: string;
}
export interface ChartSeries {
  name: string;
  values: number[];
  color?: string;
}
export interface ChatChartSpec {
  type: ChartType;
  title: string;
  unit: string;
  /** A label (or series name) drawn in the chart's color; the rest stay grey. */
  highlight: string | null;
  /** The chart's own color (highlight, single-series lines); default lab purple. */
  color: string | null;
  note: { at: string; text: string } | null;
  source: string | null;
  /** bar, time, share, change, progress, calendar */
  data: ChartPoint[];
  /** stacked, lines: one label per category / x step */
  labels: string[];
  /** stacked, lines, compare, dumbbell */
  series: ChartSeries[];
  /** forecast: the projected days after `data` */
  projection: ChartPoint[];
  /** range: a dashed reference line (the overall median, say) */
  reference: { value: number; text: string } | null;
  /** scatter */
  points: ScatterPoint[];
  trend: boolean;
  stat: string | null;
  xLabel: string | null;
  yLabel: string | null;
  /** heatmap: grid[row][column] */
  rows: string[];
  columns: string[];
  grid: number[][];
  /** histogram */
  bins: HistogramBin[];
  marker: ChartMarker | null;
  /** time, lines: a log y axis for values spanning orders of magnitude (all must be > 0). */
  isLog: boolean;
}

/** Far past anything readable in a chat column. */
const MAX_POINTS = 400;
const MAX_SERIES = 6;
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SERIES_TYPES: readonly ChartType[] = ['stacked', 'lines', 'compare', 'dumbbell'];
/** How many series each series type takes. */
const SERIES_COUNT: Partial<Record<ChartType, [number, number]>> = { compare: [2, 3], dumbbell: [2, 2] };
const MAX_GRID_CELLS = 24 * 31;

/** A named color (the chat's text colors, plus grey) or #hex, as a CSS value; null if neither. */
export function chartColor(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim().toLowerCase();
  if (name === 'grey' || name === 'gray') return 'var(--fg-faint)';
  if (name in TEXT_COLORS) return TEXT_COLORS[name];
  return HEX.test(name) ? name : null;
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const text = (value: unknown): string | null =>
  typeof value === 'string' ? value.trim() : isNumber(value) ? String(value) : null;
const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** One unit per chart: points may repeat it, but two different ones can't share an axis. */
function sharedUnit(spec: Record<string, unknown>, items: Record<string, unknown>[]): string | null {
  const units = new Set(items.map((item) => text(item.unit)).filter((unit): unit is string => !!unit));
  const top = text(spec.unit);
  if (top) units.add(top);
  return units.size > 1 ? null : ([...units][0] ?? '');
}

const CAN_BE_NEGATIVE: ChartType[] = ['change', 'bar', 'time', 'range', 'band', 'forecast'];

const isMissing = (value: unknown) => value === undefined || value === null;

/** range: an optional low–high around the value, and n; band: a required low–high, and the raw day. */
function pointExtras(type: ChartType, item: Record<string, unknown>, value: number): Partial<ChartPoint> | null {
  const { low, high } = item;
  const hasInterval = isNumber(low) && isNumber(high);
  const extra: Partial<ChartPoint> = hasInterval ? { low, high } : {};
  if (type === 'range') {
    if (!hasInterval && !(isMissing(low) && isMissing(high))) return null;
    if (hasInterval && !(low <= value && value <= high)) return null;
    if (isNumber(item.n) && item.n > 0) extra.n = item.n;
  }
  if (type === 'band') {
    if (!hasInterval || low > high) return null;
    if (isNumber(item.raw)) extra.raw = item.raw;
  }
  if (type === 'forecast' && !isMissing(low) && !(hasInterval && low <= high)) return null;
  return type === 'range' || type === 'band' || type === 'forecast' ? extra : {};
}

function parsePoints(type: ChartType, raw: unknown): ChartPoint[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_POINTS) return null;
  const points: ChartPoint[] = [];
  for (const entry of raw) {
    const item = record(entry);
    const label = item && text(item.label);
    if (!item || !label || !isNumber(item.value)) return null;
    if (!CAN_BE_NEGATIVE.includes(type) && item.value < 0) return null;
    if (type === 'calendar' && (!ISO_DATE.test(label) || Number.isNaN(Date.parse(label)))) return null;
    if (type === 'progress' && !(isNumber(item.target) && item.target > 0)) return null;
    const extra = pointExtras(type, item, item.value);
    if (!extra) return null;
    const color = chartColor(item.color);
    points.push({ label, value: item.value, ...(type === 'progress' ? { target: item.target as number } : {}), ...extra, ...(color ? { color } : {}) });
  }
  if (type === 'share' && points.every((point) => point.value === 0)) return null;
  return points;
}

function parseSeries(type: ChartType, rawLabels: unknown, rawSeries: unknown): { labels: string[]; series: ChartSeries[] } | null {
  const fewest = type === 'lines' ? 2 : 1;
  if (!Array.isArray(rawLabels) || rawLabels.length < fewest || rawLabels.length > MAX_POINTS) return null;
  const labels = rawLabels.map(text);
  if (labels.some((label) => !label)) return null;
  const [fewestSeries, mostSeries] = SERIES_COUNT[type] ?? [1, MAX_SERIES];
  if (!Array.isArray(rawSeries) || rawSeries.length < fewestSeries || rawSeries.length > mostSeries) return null;
  const series: ChartSeries[] = [];
  for (const entry of rawSeries) {
    const item = record(entry);
    const name = item && text(item.name);
    if (!item || !name || !Array.isArray(item.values) || item.values.length !== labels.length) return null;
    if (!item.values.every(isNumber)) return null;
    if ((type === 'stacked' || type === 'compare') && item.values.some((value: number) => value < 0)) return null;
    const color = chartColor(item.color);
    series.push({ name, values: item.values as number[], ...(color ? { color } : {}) });
  }
  return { labels: labels as string[], series };
}

/** Two decimals, but small numbers (correlations, p-values, R²) keep two significant digits instead of becoming 0. */
export function formatValue(value: number): string {
  const isSmall = value !== 0 && Math.abs(value) < 1;
  return value.toLocaleString('en-US', isSmall ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: 2 });
}

const CURRENCY = /^[$€£¥₩]$/;
/** Past this, numbers shorten (95,000,000 → 95M) so they fit beside a chart. */
const COMPACT_FROM = 10_000;

/** A value with its unit, as shown on a chart: compact when large, currency symbols in front ($446, not 446 $). */
export function formatUnit(value: number, unit: string): string {
  const number = Math.abs(value) >= COMPACT_FROM
    ? value.toLocaleString('en-US', { notation: 'compact', maximumSignificantDigits: 3 })
    : formatValue(value);
  if (!unit) return number;
  if (CURRENCY.test(unit)) return value < 0 ? `-${unit}${number.slice(1)}` : `${unit}${number}`;
  return `${number} ${unit}`;
}

/** Axis tick text: the unit on the last tick only, except currency, which every tick carries. */
export const tickText = (value: number, unit: string, isLast: boolean) =>
  formatUnit(value, isLast || CURRENCY.test(unit) ? unit : '');

/** Powers of ten inside [min, max] (a log axis's ticks); at least the two ends' nearest. */
export function logTicks(min: number, max: number): number[] {
  const ticks: number[] = [];
  for (let power = Math.ceil(Math.log10(min)); power <= Math.floor(Math.log10(max)); power++) ticks.push(10 ** power);
  return ticks;
}

/** Label positions (0..100, same order) moved apart to at least `gap`, each crowded group centered on where it was. */
export function spreadLabels(positions: number[], gap: number): number[] {
  const order = positions.map((_, index) => index).sort((a, b) => positions[a] - positions[b]);
  const blocks: { start: number; sum: number; members: number[] }[] = [];
  for (const index of order) {
    let block = { start: positions[index], sum: positions[index], members: [index] };
    while (blocks.length > 0) {
      const previous = blocks[blocks.length - 1];
      if (previous.start + previous.members.length * gap <= block.start) break;
      blocks.pop();
      const members = [...previous.members, ...block.members];
      const sum = previous.sum + block.sum;
      block = { start: sum / members.length - ((members.length - 1) * gap) / 2, sum, members };
    }
    blocks.push(block);
  }
  // ponytail: clamping a block into 0..100 can re-crowd its neighbour; fine for <= 6 lines.
  const result = [...positions];
  for (const block of blocks) {
    const start = Math.min(Math.max(block.start, 0), 100 - (block.members.length - 1) * gap);
    block.members.forEach((index, rank) => (result[index] = start + rank * gap));
  }
  return result;
}

/** A bar with a negative value is drawn as change (bars either side of zero); one time point is a bar (a line needs two). */
function shownType(type: ChartType, data: ChartPoint[]): ChartType {
  if (type === 'bar' && data.some((point) => point.value < 0)) return 'change';
  if (type === 'time' && data.length < 2) return data.some((point) => point.value < 0) ? 'change' : 'bar';
  return type;
}

function parseScatter(spec: Record<string, unknown>): Partial<ChatChartSpec> | null {
  const raw = spec.points;
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_POINTS) return null;
  const points: ScatterPoint[] = [];
  for (const entry of raw) {
    const item = record(entry);
    if (!item || !isNumber(item.x) || !isNumber(item.y)) return null;
    const color = chartColor(item.color);
    points.push({ x: item.x, y: item.y, ...(color ? { color } : {}) });
  }
  return { points, trend: spec.trend === true, stat: text(spec.stat) || null, xLabel: text(spec.xLabel) || null, yLabel: text(spec.yLabel) || null };
}

function parseHeatmap(spec: Record<string, unknown>): Partial<ChatChartSpec> | null {
  const { rows: rawRows, columns: rawColumns, values } = spec;
  if (!Array.isArray(rawRows) || !Array.isArray(rawColumns) || !Array.isArray(values)) return null;
  const rows = rawRows.map(text);
  const columns = rawColumns.map(text);
  if (rows.length === 0 || columns.length === 0 || rows.length * columns.length > MAX_GRID_CELLS) return null;
  if ([...rows, ...columns].some((label) => !label) || values.length !== rows.length) return null;
  const isRowOk = (row: unknown) => Array.isArray(row) && row.length === columns.length && row.every((value) => isNumber(value) && value >= 0);
  if (!values.every(isRowOk)) return null;
  return { rows: rows as string[], columns: columns as string[], grid: values as number[][] };
}

function parseHistogram(spec: Record<string, unknown>): Partial<ChatChartSpec> | null {
  const raw = spec.bins;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_POINTS) return null;
  const bins: HistogramBin[] = [];
  for (const entry of raw) {
    const item = record(entry);
    if (!item || !isNumber(item.from) || !isNumber(item.to) || !isNumber(item.count)) return null;
    if (item.to < item.from || item.count < 0 || (bins.length > 0 && item.from < bins[bins.length - 1].to - 1e-9)) return null;
    bins.push({ from: item.from, to: item.to, count: item.count });
  }
  const marker = record(spec.marker);
  const markerText = marker && text(marker.text);
  return { bins, marker: marker && isNumber(marker.at) ? { at: marker.at, text: markerText || '' } : null };
}

/** The type-specific part of a spec, or null when it doesn't validate. */
function parseBody(type: ChartType, spec: Record<string, unknown>): Partial<ChatChartSpec> | null {
  if (SERIES_TYPES.includes(type)) return parseSeries(type, spec.labels, spec.series);
  if (type === 'scatter') return parseScatter(spec);
  if (type === 'heatmap') return parseHeatmap(spec);
  if (type === 'histogram') return parseHistogram(spec);
  const data = parsePoints(type, spec.data);
  if (!data) return null;
  if (type === 'range') {
    const reference = record(spec.reference);
    const isReference = reference && isNumber(reference.value);
    return { data, reference: isReference ? { value: reference.value as number, text: text(reference.text) || '' } : null };
  }
  if (type === 'forecast') {
    const projection = parsePoints(type, spec.projection);
    if (!projection || projection.some((point) => point.low === undefined)) return null;
    return { data, projection };
  }
  return { data };
}

const EMPTY: Omit<ChatChartSpec, 'type' | 'title' | 'unit' | 'highlight' | 'color' | 'note' | 'source'> = {
  data: [], labels: [], series: [], projection: [], reference: null,
  points: [], trend: false, stat: null, xLabel: null, yLabel: null,
  rows: [], columns: [], grid: [], bins: [], marker: null, isLog: false,
};

/** The chart in a ```chart block's body, or null when it isn't a valid one. */
export function parseChatChart(body: string): ChatChartSpec | null {
  let spec: Record<string, unknown> | null;
  try {
    spec = record(JSON.parse(body));
  } catch {
    return null;
  }
  if (!spec) return null;
  const type = CHART_TYPES.find((name) => name === spec.type);
  const title = text(spec.title);
  if (!type || !title) return null;

  const parsed = parseBody(type, spec);
  if (!parsed) return null;
  const rawItems = [spec.series, spec.data].find(Array.isArray) ?? [];
  const unit = sharedUnit(spec, (rawItems as unknown[]).map((item) => record(item) ?? {}));
  if (unit === null) return null;

  const note = record(spec.note);
  const noteAt = note && text(note.at);
  const noteText = note && text(note.text);
  const highlight = text(spec.highlight);
  const names = [...(parsed.series ?? []).map((series) => series.name), ...(parsed.labels ?? []), ...(parsed.data ?? []).map((point) => point.label)];
  return {
    ...EMPTY,
    ...parsed,
    type: shownType(type, parsed.data ?? []),
    title,
    unit,
    highlight: highlight && names.includes(highlight) ? highlight : null,
    color: chartColor(spec.color),
    note: noteAt && noteText ? { at: noteAt, text: noteText } : null,
    source: text(spec.source) || null,
    isLog: spec.scale === 'log' && canLog(type, parsed),
  };
}

/** A log axis only for lines over time, and only when every value is above zero. */
function canLog(type: ChartType, parsed: Partial<ChatChartSpec>): boolean {
  if (type !== 'time' && type !== 'lines') return false;
  const values = type === 'time' ? (parsed.data ?? []).map((point) => point.value) : (parsed.series ?? []).flatMap((line) => line.values);
  return values.length > 0 && values.every((value) => value > 0);
}

/** Round axis steps (the 1, 2, 5 × 10ⁿ nearest the even split) inside [min, max], about `count` of them. */
export function niceTicks(min: number, max: number, count: number): number[] {
  if (!(max > min)) return [min];
  const rough = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).reduce((best, candidate) => (Math.abs(Math.log(candidate / rough)) < Math.abs(Math.log(best / rough)) ? candidate : best));
  const ticks: number[] = [];
  for (let tick = Math.ceil(min / step) * step; tick <= max + step * 1e-9; tick += step) ticks.push(Number(tick.toPrecision(12)));
  return ticks;
}

/** Least-squares line through scatter points. */
export function leastSquares(points: ScatterPoint[]): { slope: number; intercept: number } {
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const mx = mean(points.map((point) => point.x));
  const my = mean(points.map((point) => point.y));
  const sxx = points.reduce((sum, point) => sum + (point.x - mx) ** 2, 0);
  if (sxx === 0) return { slope: 0, intercept: my };
  const slope = points.reduce((sum, point) => sum + (point.x - mx) * (point.y - my), 0) / sxx;
  return { slope, intercept: my - slope * mx };
}

/** The same numbers as a table (the chart's "table" view). */
export function chartTable(chart: ChatChartSpec): { columns: string[]; rows: (string | number)[][] } {
  const valueColumn = chart.unit || 'value';
  if (chart.series.length > 0) {
    return {
      columns: ['', ...chart.series.map((series) => series.name)],
      rows: chart.labels.map((label, index) => [label, ...chart.series.map((series) => series.values[index])]),
    };
  }
  const valueOrBlank = (value: number | undefined) => value ?? '';
  if (chart.type === 'range') {
    return { columns: ['', valueColumn, 'low', 'high', 'n'], rows: chart.data.map((point) => [point.label, point.value, valueOrBlank(point.low), valueOrBlank(point.high), valueOrBlank(point.n)]) };
  }
  if (chart.type === 'band') {
    return { columns: ['', valueColumn, 'low', 'high', 'day'], rows: chart.data.map((point) => [point.label, point.value, valueOrBlank(point.low), valueOrBlank(point.high), valueOrBlank(point.raw)]) };
  }
  if (chart.type === 'forecast') {
    const all = [...chart.data, ...chart.projection];
    return { columns: ['', valueColumn, 'low', 'high'], rows: all.map((point) => [point.label, point.value, valueOrBlank(point.low), valueOrBlank(point.high)]) };
  }
  if (chart.type === 'scatter') {
    return { columns: [chart.xLabel ?? 'x', chart.yLabel ?? 'y'], rows: chart.points.map((point) => [point.x, point.y]) };
  }
  if (chart.type === 'heatmap') {
    return { columns: ['', ...chart.columns], rows: chart.rows.map((row, index) => [row, ...chart.grid[index]]) };
  }
  if (chart.type === 'histogram') {
    return { columns: [chart.unit || 'range', 'count'], rows: chart.bins.map((bin) => [`${formatValue(bin.from)}–${formatValue(bin.to)}`, bin.count]) };
  }
  if (chart.type === 'progress') {
    return { columns: ['', valueColumn, 'target'], rows: chart.data.map((point) => [point.label, point.value, point.target ?? 0]) };
  }
  if (chart.type === 'share') {
    const total = chart.data.reduce((sum, point) => sum + point.value, 0);
    return { columns: ['', valueColumn, 'share'], rows: chart.data.map((point) => [point.label, point.value, `${Math.round((point.value / total) * 100)}%`]) };
  }
  return { columns: ['', valueColumn], rows: chart.data.map((point) => [point.label, point.value]) };
}
