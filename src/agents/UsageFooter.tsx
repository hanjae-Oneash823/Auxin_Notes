import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { AnimatePresence, MotionConfig, motion, type Transition, type Variants } from 'framer-motion';
import { PresetIcon } from '../terminal/TerminalPresetBar';
import { liveWindows, parseAgyUsage, parseCodexRateLimit, type AgentUsage, type UsageWindow } from './usageParse';
import { useUsageStore, type UsageAgent } from './usageStore';

const CODEX_POLL_MS = 60_000;
/** `agy usage` starts a login shell and asks the server, so it runs less often than the codex file read. */
const AGY_POLL_MS = 5 * 60_000;
const WARNING_PERCENT = 80;
const DANGER_PERCENT = 95;
/** Older than this, the numbers are shown faded. */
const STALE_MS = 60 * 60_000;
const AGENTS: UsageAgent[] = ['claude', 'codex', 'agy'];
const AGENT_NAMES: Record<UsageAgent, string> = { claude: 'Claude', codex: 'Codex', agy: 'Antigravity (Gemini)' };
const WINDOW_NAMES: Record<string, string> = { '5h': '5-hour limit', '7d': 'Weekly limit' };

// Popover motion: springs up from the footer corner; sections and bars follow.
const POPOVER_SPRING: Transition = { type: 'spring', stiffness: 520, damping: 34, mass: 0.7 };
const POPOVER_VARIANTS: Variants = {
  closed: { opacity: 0, y: 8, scale: 0.96, transition: { duration: 0.12, ease: 'easeIn' } },
  open: { opacity: 1, y: 0, scale: 1, transition: { ...POPOVER_SPRING, staggerChildren: 0.05, delayChildren: 0.04 } },
};
const SECTION_VARIANTS: Variants = {
  closed: { opacity: 0, y: 4 },
  open: { opacity: 1, y: 0, transition: { duration: 0.2, ease: 'easeOut' } },
};
const BAR_FILL_TRANSITION: Transition = { duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: 0.1 };

async function refreshCodexUsage(): Promise<void> {
  try {
    const found = await invoke<[string, number] | null>('codex_rate_limits_read');
    if (!found) return;
    const usage = parseCodexRateLimit(JSON.parse(found[0]), found[1]);
    if (usage) useUsageStore.getState().setUsage('codex', usage);
  } catch (error: unknown) {
    console.warn('[agents] reading codex usage failed:', error);
  }
}

let isReadingAgy = false;

async function refreshAgyUsage(): Promise<void> {
  const last = useUsageStore.getState().usage.agy;
  if (isReadingAgy || (last && Date.now() - last.seenAt < AGY_POLL_MS)) return;
  isReadingAgy = true;
  try {
    const output = await invoke<string | null>('agy_usage_read');
    const usage = output ? parseAgyUsage(output, Date.now()) : null;
    if (usage) useUsageStore.getState().setUsage('agy', usage);
  } catch (error: unknown) {
    console.warn('[agents] reading agy usage failed:', error);
  } finally {
    isReadingAgy = false;
  }
}

/** `2h 14m`, `3d 4h`, `12m`. */
function formatSpan(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

function levelClass(percent: number): string {
  if (percent >= DANGER_PERCENT) return 'text-accent-link-broken';
  if (percent >= WARNING_PERCENT) return 'text-accent-warning';
  return 'text-fg-footer-prominent';
}

/** Track + fill; the fill takes the level color via `currentColor`. */
function UsageBar({ window, className, isAnimated = false }: { window: UsageWindow; className: string; isAnimated?: boolean }) {
  const percent = Math.min(100, Math.max(0, window.percent));
  return (
    <span
      role="progressbar"
      aria-label={`${window.label} usage`}
      aria-valuenow={Math.round(percent)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={`relative inline-block overflow-hidden rounded-full ${levelClass(percent)} ${className}`}
      style={{ background: 'var(--border-subtle)' }}
    >
      <motion.span
        className="absolute inset-y-0 left-0 rounded-full bg-current"
        initial={isAnimated ? { width: 0 } : false}
        animate={{ width: `${percent}%` }}
        transition={BAR_FILL_TRANSITION}
      />
    </span>
  );
}

function WindowDetail({ window, now }: { window: UsageWindow; now: number }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-fg-prominent">{WINDOW_NAMES[window.label] ?? window.label}</span>
        <span className={levelClass(window.percent)}>{Math.round(window.percent)}%</span>
      </div>
      <UsageBar window={window} className="h-1.5 w-full" isAnimated />
      {window.resetsAt && (
        <span className="text-fg-faint">
          resets in {formatSpan(window.resetsAt - now)} · {new Date(window.resetsAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
        </span>
      )}
    </div>
  );
}

function UsagePopover({ usage, now }: { usage: Record<UsageAgent, AgentUsage | null>; now: number }) {
  return (
    <motion.div
      role="dialog"
      aria-label="Agent usage"
      variants={POPOVER_VARIANTS}
      initial="closed"
      animate="open"
      exit="closed"
      className="absolute bottom-full right-0 z-50 mb-1.5 flex w-64 origin-bottom-right flex-col gap-3 rounded-row border border-border-strong bg-bg-footer p-3 shadow-lg"
      style={{ fontSize: 'var(--font-size-xs)' }}
    >
      {AGENTS.map((agent) => {
        const agentUsage = usage[agent];
        const windows = liveWindows(agentUsage, now);
        return (
          <motion.section key={agent} variants={SECTION_VARIANTS} className="flex flex-col gap-2">
            <header className="flex items-center gap-1.5">
              <PresetIcon command={agent} />
              <span className="text-fg-prominent">{AGENT_NAMES[agent]}</span>
              <span className="ml-auto text-fg-faint">{agentUsage ? `updated ${formatSpan(now - agentUsage.seenAt)} ago` : 'no data yet'}</span>
            </header>
            {windows.map((window) => (
              <WindowDetail key={window.label} window={window} now={now} />
            ))}
            {agentUsage && windows.length === 0 && <span className="text-fg-faint">limits have reset since the last reading</span>}
          </motion.section>
        );
      })}
      <motion.p variants={SECTION_VARIANTS} className="text-fg-faint">
        Claude updates from chat sessions; Codex from its session logs; Antigravity from agy usage every 5 minutes.
      </motion.p>
    </motion.div>
  );
}

/** Footer usage: agent icon + a mini bar per limit window; click for details. */
export function UsageFooter() {
  const usage = useUsageStore((state) => state.usage);
  const [now, setNow] = useState(Date.now);
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const tick = () => {
      setNow(Date.now());
      void refreshCodexUsage();
      void refreshAgyUsage();
    };
    tick();
    const timer = window.setInterval(tick, CODEX_POLL_MS);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const closeOnOutside = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isOpen]);

  const shown = AGENTS.filter((agent) => liveWindows(usage[agent], now).length > 0);
  if (shown.length === 0) return null;

  return (
    <span ref={rootRef} className="relative flex items-center">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        className="flex items-center gap-3 rounded-row px-1 transition-colors duration-panel ease-panel hover:text-fg-footer-prominent"
      >
        {shown.map((agent) => {
          const agentUsage = usage[agent];
          const isStale = agentUsage !== null && now - agentUsage.seenAt > STALE_MS;
          return (
            <span key={agent} className={`flex items-center gap-1.5 ${isStale ? 'opacity-50' : ''}`}>
              <PresetIcon command={agent} />
              {liveWindows(agentUsage, now).map((window) => (
                <span key={window.label} className="flex items-center gap-1">
                  <span>{window.label}</span>
                  <UsageBar window={window} className="h-1 w-7" />
                  <span className={window.percent >= WARNING_PERCENT ? levelClass(window.percent) : undefined}>{Math.round(window.percent)}%</span>
                </span>
              ))}
            </span>
          );
        })}
      </button>
      <MotionConfig reducedMotion="user">
        <AnimatePresence>{isOpen && <UsagePopover usage={usage} now={now} />}</AnimatePresence>
      </MotionConfig>
    </span>
  );
}
