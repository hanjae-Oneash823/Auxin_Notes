// Pure helpers behind the Review tab: entry search and the weekly review. Check: `node --experimental-strip-types src/lab/labQuery.check.ts`
import type { EntryKind } from './labFormat';
import type { StoredEntry, StoredTodo } from './labIndex';

const MS_PER_DAY = 86_400_000;
const DAYS_PER_WEEK = 7;

/** Lowercased words of a query; an entry must contain every one. */
const queryWords = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/** Entries matching every word of `query` (in title or body) and, if any are given, one of `kinds`. Newest first. */
export function searchEntries(entries: StoredEntry[], query: string, kinds: ReadonlySet<EntryKind>): StoredEntry[] {
  const words = queryWords(query);
  return entries
    .filter((entry) => kinds.size === 0 || kinds.has(entry.kind))
    .filter((entry) => {
      const text = `${entry.title ?? ''}\n${entry.body}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time) || b.ord - a.ord);
}

/** `dateKey` moved by `days`, as YYYY-MM-DD. Uses UTC so DST never skips or repeats a day. */
export function shiftDate(dateKey: string, days: number): string {
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) + days * MS_PER_DAY).toISOString().slice(0, 10);
}

/** The Monday of `dateKey`'s week. */
export function weekStart(dateKey: string): string {
  const weekday = new Date(`${dateKey}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return shiftDate(dateKey, -((weekday + 6) % DAYS_PER_WEEK));
}

export interface WeekReview {
  start: string;
  /** Sunday, inclusive. */
  end: string;
  decisions: StoredEntry[];
  analyses: StoredEntry[];
  deadEnds: StoredEntry[];
  plans: StoredEntry[];
  questions: StoredEntry[];
  /** Todos written on the week's days, by state. */
  todosDone: StoredTodo[];
  todosOpen: StoredTodo[];
  entryCount: number;
  daysLogged: number;
}

/** Everything logged Monday `start` through Sunday, grouped for a weekly look back. Entries oldest first. */
export function weekReview(entries: StoredEntry[], todos: StoredTodo[], start: string): WeekReview {
  const end = shiftDate(start, DAYS_PER_WEEK - 1);
  const inWeek = <T extends { date: string }>(item: T) => item.date >= start && item.date <= end;
  const week = entries.filter(inWeek).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.ord - b.ord);
  const ofKind = (kind: EntryKind) => week.filter((entry) => entry.kind === kind);
  const weekTodos = todos.filter(inWeek);
  return {
    start,
    end,
    decisions: ofKind('decision'),
    analyses: ofKind('analysis'),
    deadEnds: ofKind('deadend'),
    plans: ofKind('plan'),
    questions: ofKind('question'),
    todosDone: weekTodos.filter((todo) => todo.state === 'done'),
    todosOpen: weekTodos.filter((todo) => todo.state === 'open'),
    entryCount: week.length,
    daysLogged: new Set(week.map((entry) => entry.date)).size,
  };
}

/** One line for an entry: its title, else the first line of its body without markdown images. */
export function entrySummary(entry: Pick<StoredEntry, 'title' | 'body'>): string {
  if (entry.title?.trim()) return entry.title.trim();
  const line = entry.body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .split('\n')
    .map((part) => part.trim())
    .find(Boolean);
  return line ?? '';
}

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayLabel = (dateKey: string) => WEEKDAY[new Date(`${dateKey}T00:00:00Z`).getUTCDay()];

/** The week as markdown to paste into a meeting note or message. */
export function weekMarkdown(review: WeekReview, projectName: string, isAnswered: (entry: StoredEntry) => boolean): string {
  const entryLines = (items: StoredEntry[], mark: (entry: StoredEntry) => string = () => '') =>
    items.map((entry) => `- ${dayLabel(entry.date)} ${entry.date.slice(5)}: ${entrySummary(entry)}${mark(entry)}`);
  const sections: [string, string[]][] = [
    ['Decisions', entryLines(review.decisions)],
    ['Analyses', entryLines(review.analyses)],
    ['Dead ends', entryLines(review.deadEnds)],
    ['Questions', entryLines(review.questions, (entry) => (isAnswered(entry) ? ' (answered)' : ' (open)'))],
    ['Plans', entryLines(review.plans)],
    ['Done', review.todosDone.map((todo) => `- [x] ${todo.text}`)],
    ['Still open', review.todosOpen.map((todo) => `- [ ] ${todo.text}`)],
  ];
  const body = sections.filter(([, lines]) => lines.length).map(([heading, lines]) => `## ${heading}\n${lines.join('\n')}`);
  const title = `# ${projectName}: week of ${review.start} to ${review.end}`;
  const stats = `${review.entryCount} entries over ${review.daysLogged} day${review.daysLogged === 1 ? '' : 's'}.`;
  return [title, stats, ...body].join('\n\n') + '\n';
}
