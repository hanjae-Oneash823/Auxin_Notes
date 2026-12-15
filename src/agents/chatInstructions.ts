// Extra system instructions for chat agents (Claude: --append-system-prompt; Codex: developerInstructions;
// agy: the first message, see agyUserLine).
import { TLDR_INSTRUCTION } from './tldr';

const SOURCE_INSTRUCTION = [
  'For greetings, chit-chat and general knowledge, answer without tools.',
  "For the user's notes, ideas or projects, use vault_search.",
  'For tracked numbers such as time, habits, sleep, tasks or sessions, use db_schema then db_query (or analyze for statistics).',
  "Follow db_schema's notes (days are local dates, not UTC). Say which dates you counted, and leave out today's",
  'unfinished day from comparisons and trends unless asked.',
  'For current events, documentation or information outside the vault, use web search.',
  'When the user asks you to search or look something up, search the web, and the vault too if their notes might cover it.',
  'Combine sources when the question spans them.',
].join(' ');

/** Charts in replies (agents/chatChart.ts parses them, ChatChartBlock draws them). */
const CHART_INSTRUCTION = [
  'Charts: when an answer compares 3 or more numbers or shows a trend, show them as a chart instead of a list or table:',
  'a fenced code block with the language "chart" holding one JSON object. Keep 1 or 2 numbers as text.',
  'The chart replaces the list; do not repeat its numbers in the text, say what they mean.',
  'Fields: "type", "title", "unit" (one short unit per chart: h, min, tasks, %, or a currency symbol such as $; not "hours of focus";',
  'durations over about 90 min in h; a histogram\'s unit is that of its x axis, the bins), the data, and optionally "highlight" (the label or series name',
  'the answer is about), "color", "note" ({"at": a label, "text": a few words}) and "source" (where the numbers came from,',
  'such as "db_query · planner sessions").',
  'Types: "bar" (compare categories), "share" (parts of a whole), "change" (differences, may be negative) and "progress"',
  '(value against a target) take "data": [{"label", "value"}], progress items also "target";',
  '"time" (one series over time, in order) takes "data": [{"label": date or step, "value"}];',
  '"calendar" (a value per day) takes "data": [{"label": "YYYY-MM-DD", "value"}];',
  '"stacked" (parts per category) and "lines" (2 to 6 series over time) take "labels": [...] and',
  '"series": [{"name", "values": [one number per label]}].',
  '"compare" (2 or 3 series side by side per category, same measure) and "dumbbell" (exactly 2 series: before, then after)',
  'take "labels" and "series" too.',
  '"range" (estimates with a 95% interval) takes "data": [{"label", "value", "low", "high", "n"}] and optionally',
  '"reference": {"value", "text"}; "band" (an average inside its usual range, y-axis fitted to the data) takes',
  '"data": [{"label", "value", "low", "high", "raw"}]; "forecast" takes "data": [{"label", "value"}] (history) and',
  '"projection": [{"label", "value", "low", "high"}]; "scatter" takes "points": [{"x", "y"}], "xLabel", "yLabel",',
  '"trend": true for a fitted line and "stat" (e.g. "ρ 0.48 · n 34"); "heatmap" takes "rows", "columns" and',
  '"values" (one array of numbers per row, e.g. weekday × hour); "histogram" takes "bins": [{"from", "to", "count"}]',
  'and optionally "marker": {"at", "text"}.',
  '"time" and "lines" take "scale": "log" when values span orders of magnitude (costs over decades, say; all above 0)',
  'instead of splitting the data into several charts.',
  '"time" and "lines" need an ordered x axis (dates, steps, versions): never draw a line through unordered categories',
  'such as metrics, names or places. Numbers on different scales or measures (e.g. several metrics) do not share a chart;',
  'two or three series of the same measure over unordered categories use "compare"; different measures go in a markdown table.',
  '"highlight" must match a label or series name exactly. Sort bars largest first unless the labels have their own order;',
  'past about 15 bars, show the top ones and say how many were left out.',
  'Colors: you may set "color" on the chart, on a data item or on a series: red, orange, yellow, green, blue, purple,',
  'grey or a #hex. Use color for meaning (the one thing that matters, good vs bad, a series the user knows by color),',
  'not decoration; without colors the chart is purple with everything but the highlight in grey.',
  'Example: ```chart\n{"type":"bar","title":"Open tasks","unit":"tasks","highlight":"Now","data":[{"label":"Now","value":7},',
  '{"label":"Later","value":4},{"label":"Someday","value":3}]}\n```',
].join(' ');

/** The analyze tool (src-tauri/src/stats): tested statistics instead of the agent's own arithmetic. */
const STATS_INSTRUCTION = [
  'Statistics: for trends, comparisons between groups, links between two measures, finish-date forecasts, unusual days,',
  'habit streaks or the spread of values, use analyze instead of computing them yourself; never invent a p-value or interval.',
  'Its result has a "chart" spec: add a title, unit and source and put it in a ```chart block with its data as is;',
  'do not re-aggregate it (e.g. into months) or swap its type. Outliers come as a time chart, streaks as a calendar.',
  'Skip a chart that would repeat one already in the answer, such as an outlier chart when none were found.',
  'Daily series count days without rows as 0 (filled_days says how many); say so when it matters.',
  'Report n with every finding; when the result has a warning, say the sample is small.',
  'Say "no clear trend" or "no clear difference" when p is 0.05 or more, and never call a correlation a cause.',
].join(' ');

export const CHAT_INSTRUCTIONS = `${TLDR_INSTRUCTION}\n\n${SOURCE_INSTRUCTION}\n\n${CHART_INSTRUCTION}\n\n${STATS_INSTRUCTION}`;

/** agy before "connect agy" in Settings: no Auxin tools, so only the formatting rule;
 *  vault notes still reach it through the presearch added to each message. */
export const AGY_CHAT_INSTRUCTIONS = `${TLDR_INSTRUCTION}\n\n${CHART_INSTRUCTION}`;
