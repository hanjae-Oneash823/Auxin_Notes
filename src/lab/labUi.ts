import { questionRef, type EntryKind } from './labFormat';
import type { HighlightColor } from './labHighlight';
import type { StoredEntry } from './labIndex';

/** One small colour per entry kind, from existing accent tokens, and nothing more. */
export const KIND_COLOR: Record<EntryKind, string> = {
  memo: 'var(--fg-muted)',
  plan: 'var(--accent-info)',
  analysis: 'var(--accent-tag)',
  decision: 'var(--accent-link)',
  question: 'var(--accent-warning)',
  deadend: 'var(--accent-link-broken)',
};

/** Entry titles: black text on an off-white tag. */
export const TITLE_TAG = 'truncate bg-[#ecebe8] px-1.5 font-semibold leading-5 text-black';
/** A `==highlight==` in a log entry: bright highlighter-pen fill with black text, readable on dark and light themes alike. */
export const HIGHLIGHT_MARK = 'px-0.5 text-black';
export const HIGHLIGHT_FILL: Record<HighlightColor, string> = {
  yellow: '#ffe234',
  red: '#ff7a7a',
  green: '#86f0a2',
  blue: '#98d4ff',
};

export const CHIP ='inline-flex shrink-0 items-center gap-1 rounded-tab border border-border-subtle px-1.5 leading-5 text-fg-muted';
export const SECTION_LABEL = 'uppercase tracking-label text-fg-faint';
export const CARD = 'rounded-tab border border-border-subtle bg-bg-dashboard-card';
export const TEXT_BUTTON = 'inline-flex items-center gap-1 text-fg-faint transition-colors duration-panel ease-panel hover:text-fg-prominent';
export const ACTION_BUTTON =
  'inline-flex items-center gap-1.5 rounded-tab border border-border-subtle px-3 py-1.5 text-fg-muted transition-colors duration-panel ease-panel hover:border-border-strong hover:text-fg-prominent';

export const nowHHMM = (date: Date = new Date()) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/** Refs of every question some later entry answers with an `answers:` line. */
export function answeredQuestionRefs(entries: StoredEntry[]): Set<string> {
  const answered = new Set<string>();
  for (const entry of entries) {
    for (const match of entry.body.matchAll(/^answers:.*$/gim)) {
      for (const ref of match[0].matchAll(/\[\[\d{4}-\d{2}-\d{2}#\d{2}:\d{2} question\]\]/g)) answered.add(ref[0]);
    }
  }
  return answered;
}

export const isAnswered = (entry: StoredEntry, answered: Set<string>) => answered.has(questionRef(entry.date, entry.time));

/** "Mon 2 Nov 2026" */
export const formatLongDate = (dateKey: string) =>
  new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
/** "2 Nov" */
export const formatShortDate = (dateKey: string) =>
  new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
