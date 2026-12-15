import type { ToolItem } from './chatStream.ts';

export interface WebPage { url: string; title: string; read: boolean }
export interface WebStep { id: string; kind: 'search' | 'read' | 'find'; label: string; pages: WebPage[]; working: boolean; error?: string }
const obj = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const str = (value: unknown): string => typeof value === 'string' ? value : '';
export function isWebTool(item: ToolItem): boolean { return ['WebSearch', 'WebFetch', 'webSearch'].includes(item.name); }
export function domain(url: string): string { try { const parsed = new URL(url); return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.hostname.replace(/^www\./, '') : ''; } catch { return ''; } }
function pagesFromResult(result: string | undefined, structured: unknown): WebPage[] {
  const pages: WebPage[] = [];
  const add = (url: string, title: string) => { if (domain(url) && !pages.some((p) => p.url === url)) pages.push({ url, title: title || domain(url), read: false }); };
  if (Array.isArray(structured)) for (const entry of structured) { const page = obj(entry); add(str(page.url), str(page.title)); }
  if (!result) return pages;
  const links = result.match(/\bLinks:\s*(\[[^\n]*\])/);
  if (links) try { const list: unknown = JSON.parse(links[1]); if (Array.isArray(list)) for (const entry of list) { const page = obj(entry); add(str(page.url), str(page.title)); } } catch { /* Other result formats are handled below. */ }
  for (const match of result.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g)) add(match[2], match[1]);
  return pages;
}
export function webSteps(tools: ToolItem[]): WebStep[] {
  const steps: WebStep[] = [];
  for (const tool of tools) {
    const input = obj(tool.input);
    const action = obj(input.action);
    const type = tool.name === 'WebSearch' ? 'search' : tool.name === 'WebFetch' ? 'openPage' : str(action.type) || 'search';
    const working = tool.result === undefined;
    const error = tool.isError ? tool.result || 'Web request failed' : undefined;
    if (type === 'search') {
      const queries = Array.isArray(action.queries) ? action.queries.filter((q): q is string => typeof q === 'string' && !!q) : [];
      const query = str(action.query) || str(input.query);
      if (query && !queries.length) queries.push(query);
      const pages = error ? [] : pagesFromResult(tool.result, input.results);
      for (const [i, label] of (queries.length ? queries : ['Web search']).entries()) steps.push({ id: `${tool.id}-${i}`, kind: 'search', label, pages: i === 0 ? pages : [], working, error });
    } else {
      const url = str(action.url) || str(input.url);
      if (type === 'findInPage' && url) { steps.push({ id: tool.id, kind: 'find', label: url, pages: [], working, error }); continue; }
      // Codex opens pages by reference: open + find in one call reports findInPage with no url, a bare open
      // reports "other"; the opened pages are then only in its results.
      const opened = url ? [url] : pagesFromResult(undefined, input.results).map((page) => page.url);
      if (!opened.length && type === 'openPage') opened.push('Page');
      for (const [i, label] of opened.entries()) steps.push({ id: `${tool.id}-${i}`, kind: 'read', label, pages: [], working, error });
    }
  }
  const read = new Set(steps.filter((step) => step.kind === 'read' && !step.working && !step.error).map((step) => step.label));
  return steps.map((step) => ({ ...step, pages: step.pages.map((page) => ({ ...page, read: read.has(page.url) })) }));
}

/** Spread page markers across the dial, shrinking them as the result count grows. */
export function radarDot(index: number, count: number): { x: number; y: number; size: number } {
  const total = Math.max(1, count);
  const size = Math.min(5, 19 / Math.sqrt(total));
  const radius = (15 - size / 2) * Math.sqrt((index + 0.5) / total);
  const angle = index * Math.PI * (3 - Math.sqrt(5));
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, size };
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : /(s|sh|ch|x)$/.test(noun) ? 'es' : 's'}`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** Pages found so far, each url once, in the order they came. */
export function uniquePages(steps: WebStep[]): WebPage[] {
  return [...new Map(steps.flatMap((step) => step.pages).map((page) => [page.url, page])).values()];
}

/** `2 searches · 4 pages · read 2 · 3.6 s` (time left out when unknown, e.g. a reopened chat). */
export function webReceipt(steps: WebStep[], pageCount: number, elapsedMs: number | null): string {
  const searches = steps.filter((step) => step.kind === 'search').length;
  const reads = new Set(steps.filter((step) => step.kind === 'read' && !step.working && !step.error).map((step) => step.label)).size;
  const parts = [plural(searches, 'search'), plural(pageCount, 'page'), `read ${reads}`];
  return [...parts, ...(elapsedMs === null ? [] : [seconds(elapsedMs)])].join(' · ');
}

/** The header caption: what the agent is doing right now, then the receipt once settled. */
export function webCaption(steps: WebStep[], pageCount: number, isWorking: boolean, elapsedMs: number | null): string {
  const current = [...steps].reverse().find((step) => step.working);
  if (current?.kind === 'search') return `Searching “${current.label}”`;
  if (current) return `Reading ${domain(current.label) || current.label}`;
  if (isWorking) return pageCount ? `Found ${plural(pageCount, 'page')}` : 'Searching the web';
  return webReceipt(steps, pageCount, elapsedMs);
}

export const formatSeconds = seconds;
