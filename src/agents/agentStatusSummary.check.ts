// Runnable check: `node --experimental-strip-types src/agents/agentStatusSummary.check.ts`
import { summarizeAgentStatuses } from './agentStatusSummary.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`agentStatusSummary check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const live = (id: string) => ({ id, hasExited: false });
const exited = (id: string) => ({ id, hasExited: true });

equal(summarizeAgentStatuses([], {}).status, null, 'no sessions → nothing shown');
equal(summarizeAgentStatuses([live('a')], {}).status, null, 'missing status counts as idle');
equal(
  summarizeAgentStatuses([live('a'), live('b'), live('c')], { a: 'working', b: 'working', c: 'unread' }),
  { status: 'working', count: 2, counts: { waiting: 0, working: 2, unread: 1 } },
  'working beats unread, count is of the shown state',
);
equal(summarizeAgentStatuses([live('a'), live('b')], { a: 'working', b: 'waiting' }).status, 'waiting', 'waiting beats working');
equal(summarizeAgentStatuses([exited('a')], { a: 'working' }).status, null, 'an exited session is not working');
equal(summarizeAgentStatuses([exited('a')], { a: 'unread' }).status, 'unread', 'an exited session can still be unread');

console.log('agentStatusSummary check ok');
