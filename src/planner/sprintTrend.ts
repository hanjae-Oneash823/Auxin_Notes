import type { PlannerNode, Sprint } from '../db/queries/planner/types.ts';
import { localDay } from './arcFlow.ts';
import { addDays } from './routineWeek.ts';

/** The sprint sparkline shows at most this many of the latest days. */
export const SPRINT_TREND_MAX_DAYS = 30;
const MS_PER_DAY = 86_400_000;

/** Whole days from one YYYY-MM-DD key to another. */
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / MS_PER_DAY);

/** Which day of the sprint `today` is: 1 on the day it started. */
export function sprintAgeDays(sprint: Pick<Sprint, 'createdAt'>, today: string): number {
  return Math.max(1, daysBetween(localDay(sprint.createdAt), today) + 1);
}

/** Whether the task was finished by the end of `day`. A finished task with no completion time counts as finished all along. */
function isDoneBy(node: PlannerNode, day: string): boolean {
  if (!node.isCompleted) return false;
  return !node.actualCompletedAt || localDay(node.actualCompletedAt) <= day;
}

/** Open tasks in the sprint at the end of each day, oldest first, ending today: from the sprint's first day, capped to the latest `maxDays`. */
export function sprintOpenTrend(nodes: readonly PlannerNode[], sprint: Pick<Sprint, 'id' | 'createdAt'>, today: string, maxDays = SPRINT_TREND_MAX_DAYS): number[] {
  const members = nodes.filter((node) => node.sprintId === sprint.id);
  const days = Math.min(maxDays, sprintAgeDays(sprint, today));
  return Array.from({ length: days }, (_, index) => {
    const day = addDays(today, index - days + 1);
    return members.filter((node) => localDay(node.createdAt) <= day && !isDoneBy(node, day)).length;
  });
}
