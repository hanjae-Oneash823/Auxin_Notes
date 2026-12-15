import { chartColor, chartTable, formatUnit, formatValue, logTicks, parseChatChart, spreadLabels, tickText } from './chatChart.ts';
function check(actual: unknown, expected: unknown) {
  const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== e) throw new Error(`Expected ${e}, got ${a}`);
}

// A good block.
const bar = parseChatChart('{"type":"bar","title":"Open tasks","unit":"tasks","highlight":"Now","color":"blue","data":[{"label":"Now","value":7},{"label":"Later","value":4,"color":"#abc"},{"label":"Someday","value":3}]}');
check(bar?.type, 'bar');
check(bar?.unit, 'tasks');
check(bar?.highlight, 'Now');
check(bar?.color, 'var(--accent-link)');
check(bar?.data.map((point) => point.color ?? null), [null, '#abc', null]);
check(chartTable(bar!), { columns: ['', 'tasks'], rows: [['Now', 7], ['Later', 4], ['Someday', 3]] });

// Bad JSON, and a block still streaming in.
check(parseChatChart('{"type":"bar","title":"x","data":[{"label":"a","value":1}'), null);
check(parseChatChart('not json'), null);
check(parseChatChart('[1,2]'), null);

// Empty or broken data.
check(parseChatChart('{"type":"bar","title":"x","data":[]}'), null);
check(parseChatChart('{"type":"bar","title":"x","data":[{"label":"a","value":"7"}]}'), null);
check(parseChatChart('{"type":"bar","title":"x","data":[{"label":"a","value":-1}]}')?.type, 'change');
check(parseChatChart('{"type":"time","title":"x","data":[{"label":"a","value":-1},{"label":"b","value":2}]}')?.type, 'time');
check(parseChatChart('{"type":"share","title":"x","data":[{"label":"a","value":-1}]}'), null);
check(parseChatChart('{"type":"share","title":"x","data":[{"label":"a","value":0}]}'), null);
check(parseChatChart('{"type":"pie","title":"x","data":[{"label":"a","value":1}]}'), null);
check(parseChatChart('{"type":"bar","data":[{"label":"a","value":1}]}'), null);

// Mixed units can't share an axis; a repeated unit is fine.
check(parseChatChart('{"type":"bar","title":"x","unit":"h","data":[{"label":"a","value":1,"unit":"min"}]}'), null);
check(parseChatChart('{"type":"bar","title":"x","data":[{"label":"a","value":1,"unit":"h"},{"label":"b","value":2,"unit":"h"}]}')?.unit, 'h');

// Per-type rules.
check(parseChatChart('{"type":"change","title":"x","data":[{"label":"a","value":-2}]}')?.data[0].value, -2);
check(parseChatChart('{"type":"progress","title":"x","data":[{"label":"a","value":2}]}'), null);
check(parseChatChart('{"type":"progress","title":"x","data":[{"label":"a","value":2,"target":4}]}')?.data[0].target, 4);
check(parseChatChart('{"type":"calendar","title":"x","data":[{"label":"Dec 1","value":2}]}'), null);
check(parseChatChart('{"type":"calendar","title":"x","data":[{"label":"2026-12-01","value":2}]}')?.data.length, 1);

// Series charts: one value per label.
const lines = parseChatChart('{"type":"lines","title":"x","labels":["Mon","Tue"],"series":[{"name":"Thesis","values":[2,3],"color":"green"},{"name":"Lab","values":[1,0]}]}');
check(lines?.series.map((series) => series.name), ['Thesis', 'Lab']);
check(chartTable(lines!), { columns: ['', 'Thesis', 'Lab'], rows: [['Mon', 2, 1], ['Tue', 3, 0]] });
check(parseChatChart('{"type":"lines","title":"x","labels":["Mon","Tue"],"series":[{"name":"a","values":[2]}]}'), null);
check(parseChatChart('{"type":"stacked","title":"x","labels":["a"],"series":[{"name":"s","values":[-1]}]}'), null);

// Colors: names, hex, nothing else (they end up in a style attribute).
check(chartColor('Purple'), 'var(--accent-lab)');
check(chartColor('grey'), 'var(--fg-faint)');
check(chartColor('#B18CF2'), '#b18cf2');
check(chartColor('red; background: url(x)'), null);
check(chartColor('rgb(1,2,3)'), null);

// A highlight that names nothing would grey out every mark: dropped.
check(parseChatChart('{"type":"bar","title":"x","highlight":"Nope","data":[{"label":"a","value":1}]}')?.highlight, null);
check(parseChatChart('{"type":"lines","title":"x","highlight":"s","labels":["a","b"],"series":[{"name":"s","values":[1,2]}]}')?.highlight, 's');
// A line needs two points: one time point is a bar, one-label lines are rejected.
check(parseChatChart('{"type":"time","title":"x","data":[{"label":"a","value":1}]}')?.type, 'bar');
check(parseChatChart('{"type":"lines","title":"x","labels":["a"],"series":[{"name":"s","values":[1]}]}'), null);
// Small numbers keep their digits instead of rounding to 0.
check(formatValue(0.0012), '0.0012');
check(formatValue(-0.034), '-0.034');
check(formatValue(1234.567), '1,234.57');
check(formatValue(0), '0');
// End labels on a line chart keep a minimum gap, inside 0..100.
check(spreadLabels([50, 52], 10), [46, 56]);
check(spreadLabels([99, 98], 10), [100, 90]);
check(spreadLabels([20, 80], 10), [20, 80]);

console.log('chatChart checks passed');

// ── New chart types ──
import { leastSquares, niceTicks } from './chatChart.ts';
const parse = (spec: object) => parseChatChart(JSON.stringify(spec));

// compare: 2–3 series side by side; dumbbell: exactly 2.
const pair = { labels: ['Thesis', 'Lab'], series: [{ name: 'this', values: [14, 8] }, { name: 'last', values: [9, 11] }] };
check(parse({ type: 'compare', title: 'x', ...pair })?.series.length, 2);
check(parse({ type: 'compare', title: 'x', labels: ['a'], series: [{ name: 's', values: [1] }] }), null);
check(parse({ type: 'dumbbell', title: 'x', ...pair })?.type, 'dumbbell');
check(parse({ type: 'dumbbell', title: 'x', labels: ['a'], series: [1, 2, 3].map((v) => ({ name: `s${v}`, values: [v] })) }), null);

// range: low ≤ value ≤ high; a missing interval is allowed (tiny groups), a backwards one is not.
const range = parse({ type: 'range', title: 'x', reference: { value: 44, text: 'all' }, data: [{ label: 'lab', value: 51, low: 44, high: 60, n: 41 }, { label: 'cafe', value: 25, low: null, high: null, n: 2 }] });
check(range?.data[0], { label: 'lab', value: 51, low: 44, high: 60, n: 41 });
check(range?.data[1], { label: 'cafe', value: 25, n: 2 });
check(range?.reference, { value: 44, text: 'all' });
check(parse({ type: 'range', title: 'x', data: [{ label: 'a', value: 5, low: 6, high: 9 }] }), null);

// scatter: points with numbers, optional trend and axis names.
const scatter = parse({ type: 'scatter', title: 'x', xLabel: 'sleep', yLabel: 'focus', trend: true, stat: 'ρ 0.5', points: [{ x: 6, y: 2 }, { x: 8, y: 4 }] });
check([scatter?.points.length, scatter?.trend, scatter?.xLabel, scatter?.stat], [2, true, 'sleep', 'ρ 0.5']);
check(parse({ type: 'scatter', title: 'x', points: [{ x: 1, y: 'a' }, { x: 2, y: 3 }] }), null);

// heatmap: one row of numbers per row label, one per column.
const heat = parse({ type: 'heatmap', title: 'x', rows: ['Mon', 'Tue'], columns: ['9', '10'], values: [[1, 2], [0, 3]] });
check(heat?.grid, [[1, 2], [0, 3]]);
check(parse({ type: 'heatmap', title: 'x', rows: ['Mon'], columns: ['9', '10'], values: [[1]] }), null);
check(parse({ type: 'heatmap', title: 'x', rows: ['Mon'], columns: ['9'], values: [[-1]] }), null);

// histogram: ordered bins with counts, an optional marker.
const histogram = parse({ type: 'histogram', title: 'x', bins: [{ from: 0, to: 10, count: 3 }, { from: 10, to: 20, count: 5 }], marker: { at: 12, text: 'median' } });
check([histogram?.bins.length, histogram?.marker], [2, { at: 12, text: 'median' }]);
check(parse({ type: 'histogram', title: 'x', bins: [{ from: 10, to: 0, count: 3 }] }), null);

// band: average with its usual range, raw day optional.
check(parse({ type: 'band', title: 'x', data: [{ label: 'a', value: 3, low: 2, high: 4, raw: 5 }, { label: 'b', value: 3.5, low: 3, high: 4 }] })?.data[0], { label: 'a', value: 3, low: 2, high: 4, raw: 5 });
check(parse({ type: 'band', title: 'x', data: [{ label: 'a', value: 3 }, { label: 'b', value: 4 }] }), null);

// forecast: history plus a projection with its spread.
const forecast = parse({ type: 'forecast', title: 'x', data: [{ label: 'd1', value: 20 }, { label: 'd2', value: 17 }], projection: [{ label: 'd3', value: 14, low: 12, high: 16 }] });
check([forecast?.data.length, forecast?.projection.length], [2, 1]);
check(parse({ type: 'forecast', title: 'x', data: [{ label: 'd1', value: 20 }, { label: 'd2', value: 17 }] }), null);

// Tables for the new types.
check(chartTable(range!).columns, ['', 'value', 'low', 'high', 'n']);
check(chartTable(heat!).rows, [['Mon', 1, 2], ['Tue', 0, 3]]);
check(chartTable(histogram!).rows[0], ['0–10', 3]);
check(chartTable(scatter!).columns, ['sleep', 'focus']);

// Helpers for axes and trend lines.
check(niceTicks(0, 7, 4), [0, 2, 4, 6]);
check(niceTicks(0.12, 0.93, 4), [0.2, 0.4, 0.6, 0.8]);
check(leastSquares([{ x: 0, y: 1 }, { x: 1, y: 3 }, { x: 2, y: 5 }]), { slope: 2, intercept: 1 });

console.log('chatChart new-type checks passed');

// Units on chart numbers: currency in front, large numbers compact, the unit on the last tick only.
check(formatUnit(446, '$'), '$446');
check(formatUnit(95_000_000, '$'), '$95M');
check(formatUnit(-30_000, '$'), '-$30K');
check(formatUnit(8.11, 'h'), '8.11 h');
check(formatUnit(3, ''), '3');
check([tickText(5, 'h', false), tickText(10, 'h', true), tickText(1000, '$', false)], ['5', '10 h', '$1,000']);
check(logTicks(446, 95_000_000), [1000, 10_000, 100_000, 1_000_000, 10_000_000]);

// Log scale: time and lines with every value above zero; anything else stays linear.
const costs = '"data":[{"label":"2001","value":95000000},{"label":"2022","value":525}]';
check(parseChatChart(`{"type":"time","title":"x","unit":"$","scale":"log",${costs}}`)?.isLog, true);
check(parseChatChart(`{"type":"time","title":"x","unit":"$",${costs}}`)?.isLog, false);
check(parseChatChart('{"type":"time","title":"x","scale":"log","data":[{"label":"a","value":0},{"label":"b","value":5}]}')?.isLog, false);
check(parseChatChart('{"type":"bar","title":"x","scale":"log","data":[{"label":"a","value":1}]}')?.isLog, false);
