// Runnable check: `node --experimental-strip-types src/agents/usageParse.check.ts`
// Lines are trimmed copies of real Claude stream-json / Codex session output.
import { liveWindows, parseAgyUsage, parseClaudeRateLimit, parseCodexRateLimit } from './usageParse.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`usageParse check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const NOW = 1_796_380_000_000;

const claude = JSON.parse(
  '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","resetsAt":1796386200,"rateLimitType":"five_hour","unifiedWindows":{"five_hour":{"utilization":0.47,"resetsAt":1796386200,"status":"allowed"},"seven_day":{"utilization":0.32,"resetsAt":1796446800,"status":"allowed"}}}}',
);
equal(
  parseClaudeRateLimit(claude, NOW),
  {
    windows: [
      { label: '5h', percent: 47, resetsAt: 1796386200000 },
      { label: '7d', percent: 32, resetsAt: 1796446800000 },
    ],
    seenAt: NOW,
  },
  'claude unified windows',
);
equal(parseClaudeRateLimit({ type: 'rate_limit_event', rate_limit_info: {} }, NOW), null, 'claude without windows');
equal(parseClaudeRateLimit({ type: 'assistant' }, NOW), null, 'other claude lines');

const codex = JSON.parse(
  '{"type":"event_msg","payload":{"type":"token_count","rate_limits":{"limit_id":"codex","primary":{"used_percent":39.0,"window_minutes":10080,"resets_at":1788136062},"secondary":{"used_percent":12.5,"window_minutes":300,"resets_at":1788100000},"plan_type":"plus"}}}',
);
equal(
  parseCodexRateLimit(codex, NOW),
  {
    windows: [
      { label: '7d', percent: 39, resetsAt: 1788136062000 },
      { label: '5h', percent: 12.5, resetsAt: 1788100000000 },
    ],
    seenAt: NOW,
  },
  'codex primary + secondary',
);
equal(parseCodexRateLimit({ payload: { rate_limits: null } }, NOW), null, 'codex null rate_limits');

// A window that has reset since it was read is dropped, not shown stale.
equal(liveWindows(parseCodexRateLimit(codex, NOW), NOW), [], 'codex windows reset before NOW');
equal(liveWindows(parseClaudeRateLimit(claude, NOW), NOW).length, 2, 'claude windows still live');

console.log('usageParse check passed');

// `agy usage` output, copied from a real run.
const AGY_OUTPUT = [
  'Gemini Models\tWeekly Limit Remaining\t99%\t2026-12-19T14:19:27Z',
  'Gemini Models\tFive Hour Limit Remaining\t98%\t2026-12-12T19:19:27Z',
  'Claude and GPT models\tWeekly Limit Remaining\t100%\t',
  'Claude and GPT models\tFive Hour Limit Remaining\t100%\t',
].join('\n');
equal(
  parseAgyUsage(AGY_OUTPUT, NOW),
  {
    windows: [
      { label: '5h', percent: 2, resetsAt: Date.parse('2026-12-12T19:19:27Z') },
      { label: '7d', percent: 1, resetsAt: Date.parse('2026-12-19T14:19:27Z') },
    ],
    seenAt: NOW,
  },
  'agy: Gemini group only, remaining flipped to used, 5h first',
);
equal(parseAgyUsage('Error: not signed in', NOW), null, 'agy: unrecognized output gives nothing');
console.log('agy usage check passed');
