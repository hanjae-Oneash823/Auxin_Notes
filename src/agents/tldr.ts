// The TL;DR box on long replies: the agent is asked to end a long reply with a
// <tldr> summary (Claude: --append-system-prompt; Codex: developerInstructions),
// and the chat lifts it out of the text into its own box under the reply.

export const TLDR_INSTRUCTION = [
  'Formatting rule for this chat UI: when a reply is long (more than about 150 words), end it with a blank line',
  'and then a summary wrapped in <tldr></tldr> tags. Short replies get no summary and no tags.',
  'Write about 75% of the summary in ASD-STE100 Simplified Technical English: short sentences (20 words or fewer),',
  'one idea per sentence, active voice, simple common words, no idioms. Use at most 6 sentences; a short list is fine.',
  'Use rich formatting in the summary: **bold** for key terms, *italics* for nuance, ==highlight== for the single most',
  'important point, colored text as {green|text}, {red|text}, {yellow|text}, {orange|text}, {blue|text} or {purple|text}',
  '(plain text inside; e.g. green = good or done, red = problem, yellow = caution), and symbols such as → ✓ ✗ ⚠ ★.',
].join(' ');

const OPEN = '<tldr>';
const CLOSE = '</tldr>';

export interface TldrSplit {
  /** Null when the reply has none, or while it is still streaming in. */
  tldr: string | null;
  body: string;
}

/** Lifts the (last) `<tldr>…</tldr>` out of a reply. While the summary is still
 *  streaming (no closing tag yet), the reply shows only the text before it. */
export function splitTldr(text: string): TldrSplit {
  const start = text.lastIndexOf(OPEN);
  if (start === -1) return { tldr: null, body: text };
  const before = text.slice(0, start).trimEnd();
  const end = text.indexOf(CLOSE, start);
  if (end === -1) return { tldr: null, body: before };
  const tldr = text.slice(start + OPEN.length, end).trim();
  const after = text.slice(end + CLOSE.length).trim();
  return { tldr: tldr || null, body: [before, after].filter(Boolean).join('\n\n') };
}
