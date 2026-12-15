/**
 * Comments on a log entry live at the end of its body as quote lines, so they stay plain markdown:
 *   > 💬 2026-11-10 09:12 · text
 * They carry their own date because they're often added days after the entry.
 */

export interface LabComment {
  date: string;
  time: string;
  text: string;
}

const COMMENT_LINE = /^> 💬 (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) · (.*)$/;

/** Separates an entry body into its own text and its comments (in the order written). */
export function splitComments(body: string): { text: string; comments: LabComment[] } {
  const comments: LabComment[] = [];
  const kept = body.split('\n').filter((line) => {
    const match = line.match(COMMENT_LINE);
    if (match) comments.push({ date: match[1], time: match[2], text: match[3] });
    return !match;
  });
  return { text: kept.join('\n').trim(), comments };
}

/** Appends a comment; a blank line keeps the first one from joining the entry's last paragraph. Line breaks become spaces. */
export function addComment(body: string, comment: LabComment): string {
  const text = comment.text.replace(/\s*\n\s*/g, ' ').trim();
  if (!text) return body;
  const line = `> 💬 ${comment.date} ${comment.time} · ${text}`;
  const trimmed = body.trimEnd();
  const hasComments = splitComments(trimmed).comments.length > 0;
  return `${trimmed}${hasComments ? '\n' : '\n\n'}${line}`;
}

/** Removes the `index`-th comment. */
export function removeComment(body: string, index: number): string {
  let seen = -1;
  const kept = body.split('\n').filter((line) => !(COMMENT_LINE.test(line) && (seen += 1) === index));
  return kept.join('\n').trimEnd();
}
