import type { PlannerNode, Pool } from '../db/queries/planner/types.ts';
import { localDateKey } from '../db/queries/planner/util.ts';
import { offsetDateKey, plannedDateOf, plannedTimeOf, todayKey } from './nodeDerived.ts';

export interface Badge { label: string; color: string }

export interface HotBuckets {
  events: readonly PlannerNode[];
  later: readonly PlannerNode[];
  done: readonly PlannerNode[];
}

/** How many days ahead the dashboard lists events (today included). */
export const UPCOMING_EVENT_DAYS = 7;

const byStart = (a: PlannerNode, b: PlannerNode) => (a.plannedStartAt ?? '').localeCompare(b.plannedStartAt ?? '');

/** Soonest deadline first (none last), then important, then oldest. A deadline only orders the list; it never marks anything late. */
const byDeadlineThenImportance = (a: PlannerNode, b: PlannerNode) =>
  (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999') || b.importanceLevel - a.importanceLevel || a.createdAt.localeCompare(b.createdAt);

/**
 * Splits nodes into sections: events in the next week, today's routine tasks plus the
 * later pool, and what was completed today. Nothing is "overdue".
 */
export function bucketNodes(nodes: readonly PlannerNode[]): HotBuckets {
  const today = todayKey();
  const horizon = offsetDateKey(UPCOMING_EVENT_DAYS);
  const isOpen = (node: PlannerNode) => !node.isCompleted;
  const isToday = (node: PlannerNode) => plannedDateOf(node) === today;

  return {
    events: nodes
      .filter((node) => {
        const day = plannedDateOf(node);
        return isOpen(node) && node.nodeType === 'event' && day !== null && day >= today && day < horizon;
      })
      .sort(byStart),
    later: nodes
      .filter((node) => isOpen(node) && node.nodeType === 'task' && (node.isRoutine ? isToday(node) : node.pool === 'later'))
      .sort((a, b) => (plannedTimeOf(a) ?? '').localeCompare(plannedTimeOf(b) ?? '') || byDeadlineThenImportance(a, b)),
    done: nodes.filter((node) => node.isCompleted && node.actualCompletedAt !== null && localDateKey(new Date(node.actualCompletedAt)) === today),
  };
}

/** Open events dated today or any earlier day (routine ones included), oldest first, so overdue ones lead. */
export function currentEvents(nodes: readonly PlannerNode[]): readonly PlannerNode[] {
  const today = todayKey();
  return nodes
    .filter((node) => {
      const day = plannedDateOf(node);
      return !node.isCompleted && node.nodeType === 'event' && day !== null && day <= today;
    })
    .sort(byStart);
}

/** Manually ordered tasks first (lowest first); ones never reordered go after them. */
function bySortOrder(a: PlannerNode, b: PlannerNode): number {
  if (a.sortOrder === b.sortOrder) return 0;
  if (a.sortOrder === null) return 1;
  if (b.sortOrder === null) return -1;
  return a.sortOrder - b.sortOrder;
}

/** Open, non-routine tasks in one pool: Now by its manual ranking, every pool then by deadline and importance. */
export function poolNodes(nodes: readonly PlannerNode[], pool: Pool): readonly PlannerNode[] {
  return nodes
    .filter((node) => !node.isCompleted && node.nodeType === 'task' && !node.isRoutine && node.pool === pool)
    .sort((a, b) => (pool === 'now' ? bySortOrder(a, b) : 0) || byDeadlineThenImportance(a, b));
}
