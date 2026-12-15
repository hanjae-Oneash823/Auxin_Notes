// Runnable check for the sprint cards' age and sparkline:
//   node --experimental-strip-types --no-warnings src/planner/sprintTrend.check.ts
import type { PlannerNode } from '../db/queries/planner/types.ts';
import { sprintAgeDays, sprintOpenTrend } from './sprintTrend.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`sprintTrend check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const noon = (day: string) => `${day}T12:00:00`;
const sprint = { id: 's', createdAt: noon('2026-03-02') };
const node = (partial: Partial<PlannerNode>): PlannerNode => ({ sprintId: 's', isCompleted: false, actualCompletedAt: null, createdAt: noon('2026-03-01'), ...partial }) as PlannerNode;

equal(sprintAgeDays(sprint, '2026-03-02'), 1, 'a sprint is on day 1 the day it starts');
equal(sprintAgeDays(sprint, '2026-03-05'), 4, 'and counts up a day at a time');

const trend = sprintOpenTrend([
  node({}),
  node({ isCompleted: true, actualCompletedAt: noon('2026-03-03') }),
  node({ createdAt: noon('2026-03-04') }),
  node({ isCompleted: true }),
  node({ sprintId: 'other' }),
], sprint, '2026-03-05');
equal(trend, [2, 1, 2, 2], 'open counts per sprint day: finished tasks drop off, new ones join, other sprints are ignored');

equal(sprintOpenTrend([node({})], sprint, '2026-03-05', 2), [1, 1], 'long sprints show only the latest days');

console.log('sprintTrend check passed');
