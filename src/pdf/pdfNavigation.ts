import { openUrl } from '@tauri-apps/plugin-opener';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { destFraction, parseSpot, rectToPercent, type Box, type ReadingSpot } from './pdfGeometry';

/** A named destination (string) or an explicit one ([pageRef | pageIndex, /Kind, ...args]). */
export type PdfDest = string | unknown[];

/** A clickable link area on a page, positioned in % of the page. */
export interface PageLink {
  box: Box;
  url: string | null;
  dest: PdfDest | null;
}

/** Only schemes the system should open — never file:, javascript:, or app-internal ones. */
const EXTERNAL_URL = /^(https?:|mailto:)/i;
const POSITION_KEY_PREFIX = 'auxin.pdf.position:';

export async function loadPageLinks(page: PDFPageProxy): Promise<PageLink[]> {
  const annotations: unknown[] = await page.getAnnotations();
  const viewport = page.getViewport({ scale: 1 });
  return annotations.flatMap((raw) => {
    const annotation = raw as { subtype?: unknown; rect?: unknown; url?: unknown; dest?: unknown };
    if (annotation.subtype !== 'Link' || !Array.isArray(annotation.rect)) return [];
    const url = typeof annotation.url === 'string' ? annotation.url : null;
    const dest = typeof annotation.dest === 'string' || Array.isArray(annotation.dest) ? (annotation.dest as PdfDest) : null;
    if (!url && !dest) return [];
    return [{ box: rectToPercent(annotation.rect as number[], viewport), url, dest }];
  });
}

/** Where a destination points: its 1-based page, and how far down it (null = the page top). */
export async function resolveDest(doc: PDFDocumentProxy, dest: PdfDest): Promise<{ page: number; fraction: number | null } | null> {
  const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
  if (!explicit || explicit.length === 0) return null;
  const target = explicit[0] as unknown;
  // Most PDFs reference the page object; some use a 0-based page index.
  const index =
    typeof target === 'number'
      ? target
      : target && typeof target === 'object' && 'num' in target
        ? await doc.getPageIndex(target as { num: number; gen: number })
        : null;
  if (index === null || !Number.isInteger(index) || index < 0 || index >= doc.numPages) return null;
  const page = await doc.getPage(index + 1);
  return { page: index + 1, fraction: destFraction(explicit, page.getViewport({ scale: 1 })) };
}

export function openExternal(url: string): void {
  if (!EXTERNAL_URL.test(url)) {
    console.warn(`[pdf] not opening link with unsupported scheme: ${url}`);
    return;
  }
  openUrl(url).catch((error: unknown) => console.error('[pdf] failed to open link', error));
}

export function loadSpot(path: string): ReadingSpot | null {
  try {
    return parseSpot(window.localStorage.getItem(POSITION_KEY_PREFIX + path));
  } catch {
    return null;
  }
}

export function saveSpot(path: string, spot: ReadingSpot): void {
  try {
    window.localStorage.setItem(POSITION_KEY_PREFIX + path, JSON.stringify(spot));
  } catch (error: unknown) {
    console.warn('[pdf] could not save the reading position', error);
  }
}
