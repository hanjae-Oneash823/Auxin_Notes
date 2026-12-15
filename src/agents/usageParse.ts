// Parses agent rate-limit usage out of undocumented JSON lines. Pure — no
// Tauri imports — so `usageParse.check.ts` runs under plain node. Anything
// malformed yields `null` ("unavailable"), never 0%.

export interface UsageWindow {
  /** Short window name, e.g. `5h` or `7d`. */
  label: string;
  /** 0–100. */
  percent: number;
  /** Epoch ms, or null when unknown. */
  resetsAt: number | null;
}

export interface AgentUsage {
  windows: UsageWindow[];
  /** Epoch ms when this was read. */
  seenAt: number;
}

type Json = Record<string, unknown>;

const MINUTES_PER_DAY = 1440;
const CLAUDE_WINDOW_LABELS: Record<string, string> = { five_hour: '5h', seven_day: '7d' };

function asObject(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function secondsToMs(value: unknown): number | null {
  const seconds = asNumber(value);
  return seconds === null ? null : seconds * 1000;
}

function windowLabel(minutes: number): string {
  return minutes >= MINUTES_PER_DAY ? `${Math.round(minutes / MINUTES_PER_DAY)}d` : `${Math.round(minutes / 60)}h`;
}

/** A `rate_limit_event` line from `claude -p --output-format stream-json`. */
export function parseClaudeRateLimit(raw: unknown, now: number): AgentUsage | null {
  const line = asObject(raw);
  if (line?.type !== 'rate_limit_event') return null;
  const unified = asObject(asObject(line.rate_limit_info)?.unifiedWindows);
  if (!unified) return null;
  const windows = Object.entries(unified).flatMap(([key, value]): UsageWindow[] => {
    const info = asObject(value);
    const utilization = asNumber(info?.utilization);
    if (utilization === null) return [];
    return [{ label: CLAUDE_WINDOW_LABELS[key] ?? key, percent: utilization * 100, resetsAt: secondsToMs(info?.resetsAt) }];
  });
  return windows.length ? { windows, seenAt: now } : null;
}

function codexWindow(value: unknown): UsageWindow[] {
  const info = asObject(value);
  const percent = asNumber(info?.used_percent);
  const minutes = asNumber(info?.window_minutes);
  if (percent === null || minutes === null) return [];
  return [{ label: windowLabel(minutes), percent, resetsAt: secondsToMs(info?.resets_at) }];
}

/** A `~/.codex/sessions/**.jsonl` line whose `payload.rate_limits` is set. */
export function parseCodexRateLimit(raw: unknown, seenAt: number): AgentUsage | null {
  const limits = asObject(asObject(asObject(raw)?.payload)?.rate_limits);
  if (!limits) return null;
  const windows = [...codexWindow(limits.primary), ...codexWindow(limits.secondary)];
  return windows.length ? { windows, seenAt } : null;
}

const AGY_GROUP = 'Gemini Models';
const AGY_WINDOW_LABELS: Record<string, string> = { 'Five Hour Limit Remaining': '5h', 'Weekly Limit Remaining': '7d' };
const AGY_WINDOW_ORDER = ['5h', '7d'];

/** `agy usage` output: tab-separated `group, limit, N% remaining, reset time (optional)`.
 *  Only the Gemini group is kept (agy's own models); remaining is flipped to used to match the others. */
export function parseAgyUsage(text: string, now: number): AgentUsage | null {
  const windows = text.split('\n').flatMap((line): UsageWindow[] => {
    const [group, limit, remaining, resets] = line.split('\t').map((cell) => cell.trim());
    const label = AGY_WINDOW_LABELS[limit];
    const left = Number.parseFloat(remaining ?? '');
    if (group !== AGY_GROUP || !label || !Number.isFinite(left)) return [];
    const resetsAt = resets ? Date.parse(resets) : Number.NaN;
    return [{ label, percent: 100 - left, resetsAt: Number.isFinite(resetsAt) ? resetsAt : null }];
  });
  windows.sort((a, b) => AGY_WINDOW_ORDER.indexOf(a.label) - AGY_WINDOW_ORDER.indexOf(b.label));
  return windows.length ? { windows, seenAt: now } : null;
}

/** Windows that haven't reset since they were read — a reset one's percent is stale. */
export function liveWindows(usage: AgentUsage | null, now: number): UsageWindow[] {
  return usage?.windows.filter((window) => window.resetsAt === null || window.resetsAt > now) ?? [];
}
