import type { AgentStatus } from './agentSessions';

export type ShownAgentStatus = Exclude<AgentStatus, 'idle'>;

/** Most urgent first: an agent blocked on you beats one still working, which beats a finished reply. */
const PRIORITY: readonly ShownAgentStatus[] = ['waiting', 'working', 'unread'];

export interface AgentStatusSummary {
  /** The state the logo mark shows, or null when every agent is idle. */
  status: ShownAgentStatus | null;
  /** Agents in that state. */
  count: number;
  counts: Record<ShownAgentStatus, number>;
}

/** Folds every session's status into the one the logo mark shows. Exited
 *  sessions can't be working or waiting, but a reply they left can be unread. */
export function summarizeAgentStatuses(
  sessions: readonly { id: string; hasExited: boolean }[],
  statuses: Readonly<Record<string, AgentStatus>>,
): AgentStatusSummary {
  const counts: Record<ShownAgentStatus, number> = { waiting: 0, working: 0, unread: 0 };
  for (const session of sessions) {
    const status = statuses[session.id] ?? 'idle';
    if (status === 'idle' || (session.hasExited && status !== 'unread')) continue;
    counts[status] += 1;
  }
  const status = PRIORITY.find((candidate) => counts[candidate] > 0) ?? null;
  return { status, count: status ? counts[status] : 0, counts };
}
