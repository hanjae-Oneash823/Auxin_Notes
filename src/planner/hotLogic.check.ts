// Runnable check for the Hot dashboard's bucketing:
//   node --experimental-strip-types --no-warnings src/planner/hotLogic.check.ts
import type { PlannerNode } from '../db/queries/planner/types.ts';
import { bucketNodes, poolNodes, currentEvents } from './hotLogic.ts';
import { dueLabel, offsetDateKey } from './nodeDerived.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`hotLogic check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const node = (patch: Partial<PlannerNode>): PlannerNode => ({
  id: 'n', projectId: null, arcId: null, sprintId: null, title: 't', nodeType: 'task', pool: 'later', sortOrder: null, plannedStartAt: null, dueAt: null, actualCompletedAt: null,
  estimatedDurationMinutes: null, importanceLevel: 0, isCompleted: false, isLocked: false, isPinned: false, isFrogPinned: false,
  isRoutine: false, routineId: null, createdAt: '', updatedAt: '', groupIds: [], subTotal: 0, subDone: 0, ...patch,
});
const ids = (list: readonly PlannerNode[]) => list.map((n) => n.id);

const nodes = [
  node({ id: 'later-plain' }),
  node({ id: 'later-important', importanceLevel: 1 }),
  node({ id: 'later-due-soon', dueAt: offsetDateKey(2) }),
  node({ id: 'later-past-due', dueAt: offsetDateKey(-3) }),
  node({ id: 'someday', pool: 'someday' }),
  node({ id: 'now', pool: 'now' }),
  node({ id: 'event-today', nodeType: 'event', plannedStartAt: `${offsetDateKey(0)}T09:00:00` }),
  node({ id: 'event-later', nodeType: 'event', plannedStartAt: `${offsetDateKey(3)}T09:00:00` }),
  node({ id: 'event-far', nodeType: 'event', plannedStartAt: `${offsetDateKey(30)}T09:00:00` }),
  node({ id: 'event-past', nodeType: 'event', plannedStartAt: `${offsetDateKey(-1)}T09:00:00` }),
  node({ id: 'routine-today', isRoutine: true, pool: 'someday', plannedStartAt: offsetDateKey(0) }),
  node({ id: 'routine-yesterday', isRoutine: true, plannedStartAt: offsetDateKey(-1) }),
];

const { events, later } = bucketNodes(nodes);
equal(ids(events), ['event-today', 'event-later'], 'events: today through the next week, soonest first');
equal(ids(later), ['later-past-due', 'later-due-soon', 'later-important', 'later-plain', 'routine-today'], 'later: by deadline, then importance; today\'s routine task joins; yesterday\'s does not');
equal(ids(poolNodes(nodes, 'someday')), ['someday'], 'someday pool excludes routine occurrences');
equal(ids(poolNodes(nodes, 'now')), ['now'], 'now pool');
const ranked = [
  node({ id: 'g-unranked-late', pool: 'now', dueAt: offsetDateKey(9) }),
  node({ id: 'g-second', pool: 'now', sortOrder: 2 }),
  node({ id: 'g-first', pool: 'now', sortOrder: 1, dueAt: offsetDateKey(9) }),
  node({ id: 'g-unranked-soon', pool: 'now', dueAt: offsetDateKey(1) }),
];
equal(ids(poolNodes(ranked, 'now')), ['g-first', 'g-second', 'g-unranked-soon', 'g-unranked-late'], 'now: manual order first, then unranked by deadline');
equal(ids(currentEvents([...nodes, node({ id: 'event-ancient', nodeType: 'event', plannedStartAt: `${offsetDateKey(-400)}T09:00:00` }), node({ id: 'event-past-done', nodeType: 'event', isCompleted: true, plannedStartAt: `${offsetDateKey(-2)}T09:00:00` })])), ['event-ancient', 'event-past', 'event-today'], 'currentEvents: open events up to today, however old, oldest first; not future or done ones');
equal(dueLabel('2026-03-02', '2026-03-02'), 'today', 'dueLabel: today');
equal(dueLabel('2026-03-03', '2026-03-02'), 'tomorrow', 'dueLabel: tomorrow');
equal(dueLabel('2026-03-06', '2026-03-02'), 'Fri', 'dueLabel: weekday within the week');
equal(dueLabel('2026-03-20', '2026-03-02'), 'Mar 20', 'dueLabel: further out as a date');
equal(dueLabel('2026-02-27', '2026-03-02'), 'Feb 27', 'dueLabel: past as a date');
console.log('hotLogic: all checks passed');
