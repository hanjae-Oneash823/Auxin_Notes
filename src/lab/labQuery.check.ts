// Runnable check for the Review tab helpers: `node --experimental-strip-types src/lab/labQuery.check.ts`
import { entrySummary, searchEntries, shiftDate, weekMarkdown, weekReview, weekStart } from './labQuery.ts';
import type { StoredEntry, StoredTodo } from './labIndex.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`labQuery check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const entry = (id: string, date: string, time: string, kind: StoredEntry['kind'], body: string, title?: string): StoredEntry =>
  ({ id, project: 'p', date, time, ord: 0, kind, body, title });
const todo = (date: string, text: string, state: StoredTodo['state']): StoredTodo => ({ path: 'x', project: 'p', line: 0, date, text, state });

const entries = [
  entry('a', '2026-11-02', '09:00', 'decision', 'Use donor as the batch key.\nscVI mixes best.', 'batch key'),
  entry('b', '2026-11-03', '10:00', 'deadend', 'Harmony theta 2 over-corrects acinar/ductal.'),
  entry('c', '2026-11-03', '11:00', 'analysis', '![](../attachments/umap.png)\nUMAP after scVI looks clean.'),
  entry('d', '2026-11-09', '09:00', 'question', 'Should we drop donor 4?'),
];

equal(searchEntries(entries, 'DONOR', new Set()).map((e) => e.id), ['d', 'a'], 'search is case-insensitive, newest first');
equal(searchEntries(entries, 'donor batch', new Set()).map((e) => e.id), ['a'], 'every word must match, title included');
equal(searchEntries(entries, '', new Set(['decision', 'deadend'])).map((e) => e.id), ['b', 'a'], 'kind filter with empty query');

equal(weekStart('2026-11-07'), '2026-11-02', 'Saturday belongs to the Monday week');
equal(weekStart('2026-11-08'), '2026-11-02', 'Sunday ends the week');
equal(weekStart('2026-11-02'), '2026-11-02', 'Monday starts it');
equal(shiftDate('2026-03-28', 2), '2026-03-30', 'DST change does not skip a day');

const review = weekReview(entries, [todo('2026-11-02', 'rerun scVI', 'done'), todo('2026-11-04', 'email Jun', 'open'), todo('2026-11-10', 'later', 'open')], '2026-11-02');
equal([review.decisions.length, review.deadEnds.length, review.analyses.length, review.questions.length], [1, 1, 1, 0], 'week groups by kind, excludes next week');
equal([review.todosDone.length, review.todosOpen.length, review.entryCount, review.daysLogged], [1, 1, 3, 2], 'week todos and counts');
equal(entrySummary(entries[2]), 'UMAP after scVI looks clean.', 'summary skips leading image');

const markdown = weekMarkdown(review, 'scRNA', () => false);
equal(markdown.includes('## Decisions\n- Mon 11-02: batch key'), true, 'markdown lists decisions');
equal(markdown.includes('## Questions'), false, 'empty sections are left out');
equal(markdown.includes('- [ ] email Jun'), true, 'open todos listed');
console.log('labQuery checks passed');
