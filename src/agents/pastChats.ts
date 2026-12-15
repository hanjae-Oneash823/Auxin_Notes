/** Closed agent chats: no process, just enough to show the transcript and resume it. */

/** Oldest past chats drop off past this; the CLI's own transcript files stay on disk. */
export const MAX_PAST_CHATS = 200;

export interface Archivable {
  id: string;
}

export type PastChat<T extends Archivable> = T & { closedAt: number };

/** `session` at the front of `past` (once), newest first, capped. */
export function archiveChat<T extends Archivable>(past: PastChat<T>[], session: T, closedAt: number): PastChat<T>[] {
  const rest = past.filter((chat) => chat.id !== session.id);
  return [{ ...session, closedAt }, ...rest].slice(0, MAX_PAST_CHATS);
}

/** "14:05" today, "Dec 3" this year, "Dec 3, 2025" before. */
export function closedLabel(closedAt: number, now: number = Date.now()): string {
  const closed = new Date(closedAt);
  const today = new Date(now);
  if (closed.toDateString() === today.toDateString()) {
    return closed.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  const isThisYear = closed.getFullYear() === today.getFullYear();
  return closed.toLocaleDateString(undefined, isThisYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}
