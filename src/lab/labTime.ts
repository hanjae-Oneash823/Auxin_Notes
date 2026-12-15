import type { StoredEntry } from './labIndex';

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const DAYS_PER_WEEK = 7;
const entryTimeMs = (entry: Pick<StoredEntry, 'date' | 'time'>) => Date.parse(`${entry.date}T${entry.time}:00`);

/** "just now", "2 h ago", "yesterday", "5 days ago", "3 wk ago", "4 mo ago". */
export function timeAgo(entry: Pick<StoredEntry, 'date' | 'time'>, today: string, now: number = Date.now()): string {
  const hours = (now - entryTimeMs(entry)) / MS_PER_HOUR;
  if (entry.date === today) return hours < 1 ? 'just now' : `${Math.floor(hours)} h ago`;
  const days = Math.round((Date.parse(`${today}T12:00:00`) - Date.parse(`${entry.date}T12:00:00`)) / MS_PER_DAY);
  if (days <= 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / DAYS_PER_WEEK)} wk ago`;
  return `${Math.floor(days / 30)} mo ago`;
}

/** Entry counts per week for the last `weeks` weeks, oldest first; the last bucket is the 7 days ending today. */
export function weeklyCounts(entries: Pick<StoredEntry, 'date'>[], today: string, weeks: number): number[] {
  const counts = Array.from({ length: weeks }, () => 0);
  const end = Date.parse(`${today}T12:00:00`);
  for (const entry of entries) {
    const daysBack = Math.round((end - Date.parse(`${entry.date}T12:00:00`)) / MS_PER_DAY);
    const bucket = weeks - 1 - Math.floor(daysBack / DAYS_PER_WEEK);
    if (daysBack >= 0 && bucket >= 0) counts[bucket] += 1;
  }
  return counts;
}
