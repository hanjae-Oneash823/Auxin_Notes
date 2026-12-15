// A ```chart block in a chat reply (agents/chatChart.ts parses it): the title above a small
// bordered box, narrower than the reply, holding a mono readout that shows the exact value on
// hover, the chart, and the same numbers one click away as a table.
import { useState } from 'react';
import { chartTable, type ChatChartSpec } from './chatChart';
import { BarsView, CalendarView, ChangeView, formatValue, LineView, ProgressView, ShareView, StackedView, type ViewProps } from './chatChartViews';
import { BandView, ForecastView, ScatterView } from './chatChartPlotViews';
import { CompareView, DumbbellView, HeatmapView, HistogramView, RangeView } from './chatChartRowViews';
import { DataTable } from './DatabaseViews';

function ChartBody(props: ViewProps) {
  switch (props.chart.type) {
    case 'bar':
      return <BarsView {...props} />;
    case 'change':
      return <ChangeView {...props} />;
    case 'progress':
      return <ProgressView {...props} />;
    case 'stacked':
      return <StackedView {...props} />;
    case 'share':
      return <ShareView {...props} />;
    case 'time':
    case 'lines':
      return <LineView {...props} />;
    case 'calendar':
      return <CalendarView {...props} />;
    case 'compare':
      return <CompareView {...props} />;
    case 'dumbbell':
      return <DumbbellView {...props} />;
    case 'range':
      return <RangeView {...props} />;
    case 'scatter':
      return <ScatterView {...props} />;
    case 'heatmap':
      return <HeatmapView {...props} />;
    case 'histogram':
      return <HistogramView {...props} />;
    case 'band':
      return <BandView {...props} />;
    case 'forecast':
      return <ForecastView {...props} />;
  }
}

/** The numbers in words, for screen readers (the chart itself is hover-only). */
function describe(chart: ChatChartSpec): string {
  const { columns, rows } = chartTable(chart);
  const cell = (value: string | number) => (typeof value === 'number' ? formatValue(value) : value);
  const row = (values: (string | number)[]) =>
    values.map((value, index) => (index > 0 && columns.length > 2 ? `${columns[index]} ${cell(value)}` : cell(value))).join(' ');
  return `${chart.title}: ${rows.map(row).join(', ')}`;
}

/** The note sits on a line chart when it points at an x label; otherwise it goes under the chart. */
function isNoteOnChart(chart: ChatChartSpec): boolean {
  const at = chart.note?.at;
  if (!at) return false;
  if (chart.type === 'time') return chart.data.some((point) => point.label === at);
  return chart.type === 'lines' && chart.labels.includes(at);
}

export function ChatChart({ chart }: { chart: ChatChartSpec }) {
  const [readout, setReadout] = useState<string | null>(null);
  const [isTable, setIsTable] = useState(false);
  return (
    <figure className="mx-auto my-5 flex w-full max-w-[32rem] flex-col gap-1.5">
      <span className="truncate px-1 font-mono text-[0.88em] text-fg-muted">{chart.title}</span>
      <div className="flex flex-col gap-2 rounded-chat border-[0.5px] border-border-subtle bg-bg-dashboard-card px-3 py-2.5">
        <div className="flex items-baseline gap-3 font-mono text-[0.88em]">
          <span className="min-w-0 flex-1 truncate text-fg-full">{readout ?? ' '}</span>
          <button
            type="button"
            aria-pressed={isTable}
            onClick={() => {
              setIsTable(!isTable);
              setReadout(null);
            }}
            className="shrink-0 text-fg-faint underline decoration-[color-mix(in_srgb,var(--fg-full)_20%,transparent)] underline-offset-[3px] hover:text-fg-full hover:decoration-current"
          >
            {isTable ? 'chart' : 'table'}
          </button>
        </div>
        {isTable ? (
          <DataTable result={chartTable(chart)} />
        ) : (
          <div role="img" aria-label={describe(chart)}>
            <ChartBody chart={chart} onReadout={setReadout} />
          </div>
        )}
        {chart.note && !isNoteOnChart(chart) && <span className="font-mono text-[0.85em] text-fg-muted">↳ {chart.note.at} · {chart.note.text}</span>}
        {chart.source && <figcaption className="font-mono text-[0.82em] text-fg-faint">{chart.source}</figcaption>}
      </div>
    </figure>
  );
}
