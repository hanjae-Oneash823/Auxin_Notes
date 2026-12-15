export type Cell = string | number | null;
export type DatabaseView = 'empty' | 'number' | 'bars' | 'time' | 'record' | 'overview' | 'list' | 'table';

/** A text column averaging more than this many characters is prose: the list view's excerpt. */
const LONG_TEXT_CHARS = 40;

const averageLength = (rows: Cell[][], column: number) =>
  rows.reduce((sum, row) => sum + (row[column] === null ? 0 : String(row[column]).length), 0) / Math.max(1, rows.length);

const filledColumns = (columns: string[], rows: Cell[][]) =>
  columns.map((_, i) => i).filter((i) => rows.some((row) => row[i] !== null && row[i] !== ''));

/** How the list view lays out each row: a title, short fields beside it, prose under it.
 *  Columns that are empty in every row are left out. */
export function listColumns(columns: string[], rows: Cell[][]): { title: number; meta: number[]; body: number | null } {
  const filled = filledColumns(columns, rows);
  const lengths = new Map(filled.map((i) => [i, averageLength(rows, i)]));
  const prose = filled.filter((i) => rows.some((row) => typeof row[i] === 'string') && (lengths.get(i) ?? 0) > LONG_TEXT_CHARS);
  const body = prose.length ? prose.reduce((a, b) => ((lengths.get(b) ?? 0) > (lengths.get(a) ?? 0) ? b : a)) : null;
  const rest = filled.filter((i) => i !== body);
  const title = rest[0] ?? body ?? 0;
  return { title, meta: rest.filter((i) => i !== title), body: body === title ? null : body };
}

/** A column can color the overview's dots when it has 2 to this many distinct values. */
const MAX_GROUPS = 6;
const SAMPLE_TITLES = 3;

export interface Overview {
  /** Names shown as examples: the first few rows' titles. */
  samples: string[];
  /** The column the dots are colored by, or null when none sorts the rows into a few kinds. */
  groupColumn: number | null;
  /** Its values, most common first. */
  groups: Array<{ value: string; count: number }>;
  /** Per row, the index of its group in `groups` (0 when there's no group column). */
  rowGroups: number[];
}

/** A result as a shape instead of a grid: how many rows, what a few are called, and how they
 *  split by the first short text column with only a handful of values (status, kind, project…). */
export function overviewOf(columns: string[], rows: Cell[][]): Overview {
  const { title } = listColumns(columns, rows);
  const samples = rows.slice(0, SAMPLE_TITLES).map((row) => (row[title] === null ? '—' : String(row[title])));
  const valueOf = (row: Cell[], column: number) => (row[column] === null || row[column] === '' ? '—' : String(row[column]));
  const groupColumn = filledColumns(columns, rows).find((column) => {
    if (column === title || !rows.every((row) => row[column] === null || typeof row[column] === 'string')) return false;
    const distinct = new Set(rows.map((row) => valueOf(row, column))).size;
    return distinct >= 2 && distinct <= MAX_GROUPS && distinct < rows.length;
  }) ?? null;
  if (groupColumn === null) return { samples, groupColumn, groups: [], rowGroups: rows.map(() => 0) };
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(valueOf(row, groupColumn), (counts.get(valueOf(row, groupColumn)) ?? 0) + 1);
  const groups = [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count);
  const rowGroups = rows.map((row) => groups.findIndex((group) => group.value === valueOf(row, groupColumn)));
  return { samples, groupColumn, groups, rowGroups };
}

/** The chart columns are inferred from values, independent of SELECT column order. */
export function chartColumns(columns: string[], rows: Cell[][]): { label: number; values: number[]; date: boolean } | null {
  if (!rows.length || rows.some((row) => row.length !== columns.length)) return null;
  const labels = columns.map((_, i) => i).filter((i) => rows.every((row) => typeof row[i] === 'string'));
  const values = columns.map((_, i) => i).filter((i) => rows.every((row) => typeof row[i] === 'number' && Number.isFinite(row[i] as number) && (row[i] as number) >= 0));
  if (labels.length !== 1 || values.length !== columns.length - 1) return null;
  const label = labels[0];
  const dates = rows.map((row) => String(row[label]));
  const date = dates.every((value) => /^\d{4}-\d{2}-\d{2}(?:$|[T ])/u.test(value) && !Number.isNaN(Date.parse(value))) &&
    (dates.every((value, i) => !i || dates[i - 1] <= value) || dates.every((value, i) => !i || dates[i - 1] >= value));
  return { label, values, date };
}

export function pickView(columns: string[], rows: Cell[][]): DatabaseView {
  if (!rows.length) return 'empty';
  if (rows.length === 1 && columns.length === 1) return 'number';
  if (rows.length === 1) return 'record';
  const chart = chartColumns(columns, rows);
  if (chart?.date) return 'time';
  if (chart && columns.length === 2 && rows.length <= 12) return 'bars';
  return 'overview';
}

/** Expand simple SQL aliases in SQLite's plan without inventing query semantics. */
export function planDescription(detail: string, sql: string): string {
  const aliases = new Map<string, string>();
  for (const match of sql.matchAll(/\b(?:FROM|JOIN)\s+([\w.]+)(?:\s+(?:AS\s+)?((?!(?:where|join|left|right|inner|outer|cross|on|group|order|limit|union)\b)\w+))?/gi)) {
    const name = match[1].split('.').pop() ?? match[1];
    const alias = match[2];
    aliases.set(name.toLowerCase(), name);
    if (alias && !/^(where|join|left|right|inner|outer|cross|on|group|order|limit|union)$/i.test(alias)) aliases.set(alias.toLowerCase(), name);
  }
  const source = detail.match(/^(SCAN|SEARCH)\s+(?:TABLE\s+)?(\w+)/i);
  if (source) return `${source[1].toUpperCase() === 'SCAN' ? 'Scan' : 'Look up'} ${(aliases.get(source[2].toLowerCase()) ?? source[2]).replace(/_/g, ' ')}`;
  if (/^USE TEMP B-TREE FOR GROUP BY/i.test(detail)) return 'Group results';
  if (/^USE TEMP B-TREE FOR ORDER BY/i.test(detail)) return 'Sort results';
  return detail;
}

/** Mirrors the JSON `db_query` returns (Rust agent_mcp.rs). */
export interface DatabaseResult {
  db: string;
  sql: string;
  columns: string[];
  rows: Cell[][];
  truncated: boolean;
  plan: Array<{ id: number; parent: number; detail: string }>;
  elapsedMs: number;
  view?: DatabaseView | null;
}

/** A `db_query` tool result, or null when it isn't one (an error message, say). */
export function parseDatabaseResult(text: string | undefined): DatabaseResult | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as DatabaseResult;
    const isResult = typeof value?.db === 'string' && typeof value.sql === 'string' &&
      Array.isArray(value.columns) && Array.isArray(value.rows) && Array.isArray(value.plan);
    return isResult ? value : null;
  } catch {
    return null;
  }
}

/** The view to draw: the agent's override when the data fits it, else the one the shape picks. */
export function resolveView(result: DatabaseResult): DatabaseView {
  const picked = pickView(result.columns, result.rows);
  const override = result.view;
  if (!override || picked === 'empty') return picked;
  // A grid is never the first view of a multi-row result: the overview stays, and Table is one click away.
  if (picked === 'overview' && (override === 'table' || override === 'list')) return 'overview';
  const chart = chartColumns(result.columns, result.rows);
  if (override === 'bars' && chart?.values.length !== 1) return 'table';
  if (override === 'time' && !chart) return 'table';
  if (override === 'number' && result.columns.length !== 1) return 'table';
  return override;
}

/** `planner.sqlite · 4 rows · 18 ms` (`200+ rows` when capped). */
export function databaseReceipt(result: DatabaseResult): string {
  const count = result.rows.length;
  return `${result.db}.sqlite · ${count}${result.truncated ? '+' : ''} row${count === 1 ? '' : 's'} · ${result.elapsedMs} ms`;
}

/** `db_schema`'s result `{ db: { table: columns[] } }` → `planner.sqlite · 12 tables`, or null. */
export function schemaSummary(text: string | undefined): string | null {
  if (!text) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const parts = Object.entries(value as Record<string, unknown>).map(([db, tables]) => {
      const count = tables && typeof tables === 'object' ? Object.keys(tables).length : 0;
      return `${db}.sqlite · ${count} table${count === 1 ? '' : 's'}`;
    });
    return parts.length ? parts.join(', ') : null;
  } catch {
    return null;
  }
}
