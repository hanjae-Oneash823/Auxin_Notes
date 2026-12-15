import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import {
  BookOpenText,
  CaretRight,
  Globe,
  MagnifyingGlass,
  Robot,
  ShieldWarning,
  TerminalWindow,
  WarningCircle,
  Wrench,
  type Icon,
} from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { familyCounts, familyOf, familyPhrase, type ToolFamily } from './toolFamilies';
import type { ToolItem } from './chatStream';

// Compact, tinted pills for the chat: tool calls, edits, notices, and the working line.
// One shell, colored by `--ink`, so every pill shares the edit pill's look.

const SMALL_STYLE = { fontSize: 'var(--font-size-xs)' };
const SECOND_MS = 1000;
/** A failed tool or a notice. */
export const ERROR_INK = 'var(--accent-link-broken)';

/** Literal classes (Tailwind only sees whole strings): fill and border are mixed from `--ink`. */
const PILL_CLASS =
  'inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-chat border-[1.5px] px-2 py-1 transition-colors duration-panel ease-panel ' +
  'bg-[color-mix(in_srgb,var(--ink)_8%,var(--color-packet-bg))] border-[color-mix(in_srgb,var(--ink)_35%,transparent)]';
const PILL_OPENABLE_CLASS =
  'cursor-pointer list-none hover:border-[color-mix(in_srgb,var(--ink)_65%,transparent)] group-open:border-[color-mix(in_srgb,var(--ink)_65%,transparent)]';

const FAMILY_LOOK: Record<ToolFamily, { Icon: Icon; ink: string }> = {
  read: { Icon: BookOpenText, ink: 'var(--accent-link)' },
  search: { Icon: MagnifyingGlass, ink: 'var(--accent-warning)' },
  run: { Icon: TerminalWindow, ink: 'var(--accent-tag)' },
  web: { Icon: Globe, ink: 'var(--accent-info)' },
  agent: { Icon: Robot, ink: 'var(--accent-lab)' },
  other: { Icon: Wrench, ink: 'var(--fg-muted)' },
};

interface PillProps {
  ink: string;
  children: ReactNode;
  /** Shown when the pill is clicked open; without it the pill is static. */
  expanded?: ReactNode;
}

/** The shared shell: a tinted, bordered chip that can open to more detail. */
export function Pill({ ink, children, expanded }: PillProps) {
  const style = { ...SMALL_STYLE, '--ink': ink } as CSSProperties;
  if (expanded === undefined) {
    return (
      <div className={`${PILL_CLASS} self-start text-fg-faint`} style={style}>
        {children}
      </div>
    );
  }
  return (
    <details className="group text-fg-faint" style={style}>
      <summary className={`chat-summary ${PILL_CLASS} ${PILL_OPENABLE_CLASS}`}>
        {children}
        <CaretRight size={ICON_SIZE.xs} weight="bold" className="shrink-0 text-fg-faint transition-transform duration-panel ease-panel group-open:rotate-90" />
      </summary>
      {expanded}
    </details>
  );
}

/** A tool call or a run of them, as one quiet line (no box): `📖 read 3 files · ⌨ ran 1 command  plan.md ›`.
 *  Only the edit pill and the source cards get a frame; everything else stays out of the way. */
export function ToolPill({ tools, children }: { tools: ToolItem[]; children: ReactNode }) {
  const counts = familyCounts(tools);
  const isPending = tools.some((tool) => tool.result === undefined);
  const isError = tools.some((tool) => tool.isError);
  const latest = tools[tools.length - 1];
  return (
    <details className="group min-w-0 max-w-full self-start text-fg-faint" style={SMALL_STYLE}>
      <summary className="chat-summary flex max-w-full cursor-pointer list-none items-center gap-1.5 py-0.5 transition-colors duration-panel ease-panel hover:text-fg-muted">
        {counts.map(({ family, count }, index) => {
          const { Icon } = FAMILY_LOOK[family];
          return (
            <span key={family} className="flex shrink-0 items-center gap-1">
              {index > 0 && <span>·</span>}
              <Icon size={ICON_SIZE.sm} className={isPending ? 'animate-pulse' : ''} />
              <span className={isPending ? 'working-shimmer' : ''}>{familyPhrase(family, count, isPending)}</span>
            </span>
          );
        })}
        {isError && <span className="shrink-0" style={{ color: ERROR_INK }}>failed</span>}
        <span className="min-w-0 truncate font-mono opacity-70" title={latest.summary}>
          {familyOf(latest.name) === 'read' ? latest.summary.split('/').pop() : latest.summary}
        </span>
        <CaretRight size={ICON_SIZE.xs} weight="bold" className="shrink-0 opacity-0 transition-[transform,opacity] duration-panel ease-panel group-hover:opacity-100 group-open:rotate-90 group-open:opacity-100" />
      </summary>
      {children}
    </details>
  );
}

interface NoticePillProps {
  text: string;
  isClassifier: boolean;
  /** Opens the model picker; offered on classifier stops, where another model may get through. */
  onSwitchModel: () => void;
}

/** Errors and stops as a red pill; a safety-classifier stop offers to switch models. */
export function NoticePill({ text, isClassifier, onSwitchModel }: NoticePillProps) {
  const Icon = isClassifier ? ShieldWarning : WarningCircle;
  return (
    <Pill ink={ERROR_INK}>
      <Icon size={ICON_SIZE.md} weight="duotone" className="shrink-0" style={{ color: ERROR_INK }} />
      <span className="min-w-0 break-words italic" style={{ color: ERROR_INK }}>
        {text}
      </span>
      {isClassifier && (
        <button type="button" onClick={onSwitchModel} className="shrink-0 text-fg-muted hover:text-fg-prominent">
          [try another model]
        </button>
      )}
    </Pill>
  );
}

export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / SECOND_MS);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** `••• thinking · 12s` (dots hop, the word shimmers) while a turn runs; `writing` once reply text streams. */
export function WorkingLine({ startedAt, isWriting }: { startedAt: number; isWriting: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), SECOND_MS);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="flex items-center gap-1.5 text-fg-faint" style={SMALL_STYLE}>
      <span className="working-dots flex shrink-0 items-end gap-[3px]" aria-hidden>
        <span />
        <span />
        <span />
      </span>
      <span className="working-shimmer italic">{isWriting ? 'writing' : 'thinking'}</span>
      <span className="font-mono">· {formatDuration(Math.max(0, now - startedAt))}</span>
    </div>
  );
}
