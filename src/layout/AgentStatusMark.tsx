import { agentProvider, useAgentSessions, type AgentSession, type AgentStatus } from '../agents/agentSessions';
import { useHoverTooltip } from '../ui/HoverTooltip';
import { summarizeAgentStatuses, type AgentStatusSummary, type ShownAgentStatus } from '../agents/agentStatusSummary';

/** Room the mark takes beside the logo (thread + a count), added to the collapsed chrome cluster. */
const AGENT_MARK_WIDTH_PX = 40;

const PROVIDERS = ['claude', 'codex', 'agy'] as const;
type Provider = (typeof PROVIDERS)[number];

function providerSummaries(sessions: AgentSession[], statuses: Record<string, AgentStatus>) {
  return PROVIDERS.flatMap((provider) => {
    const matching = sessions.filter((session) => agentProvider(session.baseCommand) === provider);
    const summary = summarizeAgentStatuses(matching, statuses);
    return summary.status ? [{ provider, summary, sessions: matching }] : [];
  });
}

export function useAgentMarkWidth(): number {
  return useAgentSessions((state) => providerSummaries(state.sessions, state.statuses).length * AGENT_MARK_WIDTH_PX);
}

const STATE_LABEL: Record<ShownAgentStatus, string> = {
  working: 'working',
  waiting: 'needs you',
  unread: 'new reply',
};

/** "2 working · 1 needs you" — every non-idle state, for the tooltip and screen readers. */
function describe({ counts }: AgentStatusSummary): string {
  return (['waiting', 'working', 'unread'] as const)
    .filter((status) => counts[status] > 0)
    .map((status) => `${counts[status]} ${STATE_LABEL[status]}`)
    .join(' · ');
}

const PRIORITY_ORDER: readonly ShownAgentStatus[] = ['waiting', 'working', 'unread'];

const isShown = (status: AgentStatus | undefined): status is ShownAgentStatus => status !== undefined && status !== 'idle';

interface TooltipBodyProps {
  provider: Provider;
  summary: AgentStatusSummary;
  sessions: readonly AgentSession[];
  statuses: Readonly<Record<string, AgentStatus>>;
}

/** The hover card: the totals, then one row per busy agent (most urgent first), with the provider's accent. */
function TooltipBody({ provider, summary, sessions, statuses }: TooltipBodyProps) {
  const rows = sessions
    .flatMap((session) => {
      const status = statuses[session.id];
      if (!isShown(status) || (session.hasExited && status !== 'unread')) return [];
      return [{ id: session.id, label: session.label, status }];
    })
    .sort((a, b) => PRIORITY_ORDER.indexOf(a.status) - PRIORITY_ORDER.indexOf(b.status));

  return (
    <span className="flex flex-col gap-1 py-0.5">
      <span className="font-semibold">{provider === 'claude' ? 'Claude' : 'Codex'} · {describe(summary)}</span>
      {rows.map((row) => (
        <span key={row.id} className="flex items-center gap-1.5">
          <span className="size-1.5 shrink-0 rounded-full" style={{ background: `var(--accent-${provider})` }} />
          <span className="max-w-[16rem] truncate">{row.label}</span>
          <span className="ml-auto pl-3 opacity-60">{STATE_LABEL[row.status]}</span>
        </span>
      ))}
    </span>
  );
}

/**
 * A mycelium thread growing out of the logo while agents are busy (globals: `.hypha-*`).
 * working: the thread grows out, branches, sets spores, then retracts into the logo — on a loop.
 * waiting: the thread stays drawn and its tip spore pulses — an agent is blocked on you.
 * unread: the whole thread breathes slowly — a reply is waiting to be read.
 * A count follows when more than one agent is in the shown state.
 */
export function AgentStatusMark() {
  const sessions = useAgentSessions((state) => state.sessions);
  const statuses = useAgentSessions((state) => state.statuses);
  return providerSummaries(sessions, statuses).map((props) => (
    <ProviderStatusMark key={props.provider} {...props} statuses={statuses} />
  ));
}

function ProviderStatusMark({ provider, summary, sessions, statuses }: TooltipBodyProps) {
  const { hoverProps, tooltip } = useHoverTooltip(
    <TooltipBody provider={provider} summary={summary} sessions={sessions} statuses={statuses} />,
    { isBelowPreferred: true },
  );
  const label = `${provider === 'claude' ? 'Claude' : 'Codex'}: ${describe(summary)}`;

  return (
    <span
      role="status"
      aria-label={label}
      {...hoverProps}
      data-state={summary.status}
      data-agent-provider={provider}
      className="hypha pointer-events-auto -ml-2 flex shrink-0 cursor-default items-center gap-0.5"
      style={{ color: 'var(--agent-accent)' }}
    >
      <svg width="30" height="16" viewBox="0 0 30 16" fill="none" aria-hidden>
        <g stroke="currentColor" strokeWidth="1.1" strokeLinecap="round">
          <path className="hypha-main" pathLength={1} d="M1 8 C 6 8, 9 5.5, 14 6.5 S 23 9, 27 7.5" />
          <path className="hypha-branch-a" pathLength={1} d="M9.5 6.6 C 10.5 4.5, 12 3, 14.5 2.4" />
          <path className="hypha-branch-b" pathLength={1} d="M17.5 7.6 C 18.5 10, 20 11.6, 22.5 12.8" />
        </g>
        <g fill="currentColor">
          <circle className="hypha-spore-a" cx="14.5" cy="2.4" r="1" />
          <circle className="hypha-spore-b" cx="22.5" cy="12.8" r="1" />
          <circle className="hypha-tip" cx="27" cy="7.5" r="1.6" />
        </g>
      </svg>
      {summary.count > 1 && (
        <span className="tabular-nums" style={{ fontFamily: 'var(--font-family-mono)', fontSize: 'var(--font-size-2xs)' }}>
          {summary.count}
        </span>
      )}
      {tooltip}
    </span>
  );
}
