import { Fire, HourglassMedium, Snowflake } from '@phosphor-icons/react';
import type { Icon } from '@phosphor-icons/react';
import type { Pool } from '../db/queries/planner/types';

// Shared constants for the Dashboard (DashboardView + DashboardQuickInput).

export interface PoolStyle {
  label: string;
  Icon: Icon;
  color: string;
  emptyText: string;
}

/** One column, top to bottom, in priority order. */
export const POOL_ORDER: readonly Pool[] = ['now', 'later', 'someday'];


export const POOL_STYLES: Record<Pool, PoolStyle> = {
  now: { label: 'Now', Icon: Fire, color: 'var(--bin-now)', emptyText: 'Nothing for now. Capture a task above.' },
  later: { label: 'Later', Icon: HourglassMedium, color: 'var(--bin-later)', emptyText: 'Nothing for later.' },
  someday: { label: 'Someday', Icon: Snowflake, color: 'var(--bin-someday)', emptyText: 'Nothing parked for someday.' },
};

/** Row index of each pool in the single on-screen column, top to bottom. */
const ROW_OF = Object.fromEntries(POOL_ORDER.map((pool, index) => [pool, index])) as Record<Pool, number>;

/** The arrow that points from one pool's panel toward another's on screen. */
export function arrowBetween(from: Pool, to: Pool): string {
  return ROW_OF[to] > ROW_OF[from] ? '↓' : '↑';
}

/** The pools a row offers a move button for. */
export const MOVE_BUTTONS: Record<Pool, readonly Pool[]> = {
  now: ['later', 'someday'],
  later: ['now', 'someday'],
  someday: ['now', 'later'],
};

export type MoveKey = 'ArrowUp' | 'ArrowDown';

/** Where an arrow key sends a focused task: one panel up or down the column. */
export const KEY_TARGETS: Record<Pool, Partial<Record<MoveKey, Pool>>> = {
  now: { ArrowDown: 'later' },
  later: { ArrowUp: 'now', ArrowDown: 'someday' },
  someday: { ArrowUp: 'later' },
};

/** Matches `@now`, `@later` or `@someday` as a whole word in the quick input. */
export const POOL_TOKEN = /(^|\s)@(now|later|someday)(?=\s|$)/i;
