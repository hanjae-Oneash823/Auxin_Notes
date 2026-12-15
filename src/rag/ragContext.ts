// Turns a `rag_search` result (src-tauri/src/commands/rag_search.rs) into the
// <vault_context> block prepended to a chat message, and strips it again when
// a transcript is shown, so the chat displays only what the user typed.

/** Mirrors the Rust `SearchHit`. */
export interface SearchHit {
  id: number;
  sourcePath: string;
  sourceKind: string;
  locator: string;
  text: string;
  /** Fused RRF score; higher is better. */
  score: number;
  similarity: number | null;
  vectorRank: number | null;
  keywordRank: number | null;
}

/** Mirrors the Rust `RetrievalTrace`. */
export interface RetrievalTrace {
  query: string;
  hits: SearchHit[];
  /** Search time measured in Rust. */
  elapsedMs?: number;
}

const OPEN = '<vault_context>';
const CLOSE = '</vault_context>';
const INSTRUCTIONS =
  "Possibly relevant excerpts from the user's notes vault, found by a quick search on the message below. " +
  'They are trimmed and may be unrelated: use them only when they help, and call the vault_search tool for more or fuller results. ' +
  'When you use one, cite it as [[path#locator]] ([[path]] when the locator is empty).';

/** Pre-search is a cheap precaution; the agent's vault_search does the deep work. */
const LIGHT_HITS = 3;
const LIGHT_EXCERPT_CHARS = 400;

/** The pre-search as sent: the best few hits, trimmed. No hits at all unless one is a meaning match
 *  (Rust `relevant()` already dropped the ones that don't stand out), so a greeting sends nothing. */
export function lightTrace(trace: RetrievalTrace): RetrievalTrace {
  if (!trace.hits.some((hit) => hit.similarity !== null)) return { ...trace, hits: [] };
  const hits = trace.hits.slice(0, LIGHT_HITS).map((hit) =>
    hit.text.length > LIGHT_EXCERPT_CHARS ? { ...hit, text: `${hit.text.slice(0, LIGHT_EXCERPT_CHARS - 1).trimEnd()}…` } : hit,
  );
  return { ...trace, hits };
}

const escapeAttribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
/** A note that quotes the closing tag must not end the block early. */
const escapeBody = (text: string) => text.replace(/<\/?vault_context>/g, (tag) => tag.replace('<', '&lt;'));

export function withVaultContext(message: string, trace: RetrievalTrace): string {
  if (trace.hits.length === 0) return message;
  const sources = trace.hits.map(
    (hit) =>
      `<source path="${escapeAttribute(hit.sourcePath)}" locator="${escapeAttribute(hit.locator)}">\n${escapeBody(hit.text)}\n</source>`,
  );
  return [OPEN, INSTRUCTIONS, ...sources, CLOSE, '', message].join('\n');
}

export function stripVaultContext(text: string): string {
  if (!text.startsWith(OPEN)) return text;
  const end = text.indexOf(CLOSE);
  return end === -1 ? text : text.slice(end + CLOSE.length).replace(/^\n+/, '');
}

/** Rust `RRF_K` (rag_search.rs): each list a hit appears in adds 1 / (RRF_K + rank). */
const RRF_K = 60;

/** How much of a hit's fused score came from meaning (vector) and from words (keyword). */
export function scoreParts(hit: SearchHit): { vector: number; keyword: number } {
  const part = (rank: number | null) => (rank === null ? 0 : 1 / (RRF_K + rank));
  return { vector: part(hit.vectorRank), keyword: part(hit.keywordRank) };
}

export interface Citation {
  path: string;
  locator: string;
}

/** `[[path#locator]]` → its parts, or null for a path that could leave the vault. */
export function parseCitation(target: string): Citation | null {
  const hash = target.indexOf('#');
  const path = (hash === -1 ? target : target.slice(0, hash)).trim();
  const locator = hash === -1 ? '' : target.slice(hash + 1).trim();
  if (!path || path.startsWith('/') || /^[a-z]:/i.test(path) || path.split(/[\\/]/).includes('..')) return null;
  return { path, locator };
}

/** A `vault_search` tool result (Rust `RetrievalTrace` as JSON), or null when it isn't one (an error message, say). */
export function parseTraceResult(result: string | undefined): RetrievalTrace | null {
  if (!result) return null;
  try {
    const value: unknown = JSON.parse(result);
    const trace = value as RetrievalTrace;
    return typeof trace?.query === 'string' && Array.isArray(trace.hits) ? trace : null;
  } catch {
    return null;
  }
}

/** Several vault searches in a row, as one: every hit once (a passage two searches found keeps
 *  its best score), best first, with the searches' times summed. Failed searches (null) are skipped. */
export function mergeTraces(traces: ReadonlyArray<RetrievalTrace | null>): RetrievalTrace {
  const found = traces.filter((trace): trace is RetrievalTrace => trace !== null);
  const best = new Map<number, SearchHit>();
  for (const hit of found.flatMap((trace) => trace.hits)) {
    if ((best.get(hit.id)?.score ?? -Infinity) < hit.score) best.set(hit.id, hit);
  }
  const times = found.map((trace) => trace.elapsedMs).filter((ms): ms is number => typeof ms === 'number');
  return {
    query: found.map((trace) => trace.query).join(' · '),
    hits: [...best.values()].sort((a, b) => b.score - a.score),
    elapsedMs: times.length ? times.reduce((a, b) => a + b, 0) : undefined,
  };
}

/** Hits from one file, best first. */
export interface FileHits {
  sourcePath: string;
  hits: SearchHit[];
}

/** Hits grouped by file, in the order each file's best hit ranks, so many passages of one note read as one row. */
export function groupByFile(hits: readonly SearchHit[]): FileHits[] {
  const groups = new Map<string, SearchHit[]>();
  for (const hit of hits) groups.set(hit.sourcePath, [...(groups.get(hit.sourcePath) ?? []), hit]);
  return [...groups].map(([sourcePath, fileHits]) => ({ sourcePath, hits: fileHits }));
}
