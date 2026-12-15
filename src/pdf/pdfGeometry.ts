// Pure page-geometry math for the PDF viewer (links, destinations, dark-mode
// image boxes, high-zoom tiles). No pdf.js imports, so the check script runs in node.

export interface PageSize {
  width: number;
  height: number;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The bits of a pdf.js PageViewport this module needs. */
export interface ViewportLike {
  width: number;
  height: number;
  convertToViewportPoint(x: number, y: number): number[];
}

/** A PDF-space rect ([x1, y1, x2, y2], y up) as a box in % of the page, from its top-left.
 *  (pdf.js 6 dropped convertToViewportRectangle, so the two corners convert separately.) */
export function rectToPercent(rect: number[], viewport: ViewportLike): Box {
  const [x1, y1] = viewport.convertToViewportPoint(rect[0], rect[1]);
  const [x2, y2] = viewport.convertToViewportPoint(rect[2], rect[3]);
  return {
    left: (Math.min(x1, x2) / viewport.width) * 100,
    top: (Math.min(y1, y2) / viewport.height) * 100,
    width: (Math.abs(x2 - x1) / viewport.width) * 100,
    height: (Math.abs(y2 - y1) / viewport.height) * 100,
  };
}

/** The PDF-space y an explicit destination puts at the top of the view, if it names one.
 *  [page, /XYZ, left, top, zoom] · [page, /FitH|/FitBH, top] · [page, /FitR, l, b, r, top]. */
function destTop(explicit: readonly unknown[]): number | null {
  const kind = (explicit[1] as { name?: unknown } | null | undefined)?.name;
  const top = kind === 'XYZ' ? explicit[3] : kind === 'FitH' || kind === 'FitBH' ? explicit[2] : kind === 'FitR' ? explicit[5] : null;
  return typeof top === 'number' && Number.isFinite(top) ? top : null;
}

/** How far down the page (0 = top, 1 = bottom) an explicit destination points; null = page top. */
export function destFraction(explicit: readonly unknown[], viewport: ViewportLike): number | null {
  const top = destTop(explicit);
  if (top === null) return null;
  const [, y] = viewport.convertToViewportPoint(0, top);
  return Math.min(1, Math.max(0, y / viewport.height));
}

/** Image boxes worth keeping un-inverted in dark mode: clipped to the page, and
 *  dropping any that cover more than `maxCoverage` of it (a scanned page is one big image). */
export function photoBoxes(images: readonly Box[], page: PageSize, maxCoverage: number): Box[] {
  const pageArea = page.width * page.height;
  return images.flatMap((image) => {
    const left = Math.max(0, image.left);
    const top = Math.max(0, image.top);
    const width = Math.min(page.width, image.left + image.width) - left;
    const height = Math.min(page.height, image.top + image.height) - top;
    if (width <= 0 || height <= 0 || width * height > pageArea * maxCoverage) return [];
    return [{ left, top, width, height }];
  });
}

/** Device-pixel scale for a page bitmap: `desired`, lowered so the bitmap stays under `maxPixels`. */
export function cappedPixelScale(page: PageSize, desired: number, maxPixels: number): number {
  return Math.min(desired, Math.sqrt(maxPixels / (page.width * page.height)));
}

type ClientRect = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;

/** The part of `slot` inside `view`, in slot-local px; null when they don't overlap. */
export function visibleRect(slot: ClientRect, view: ClientRect): Box | null {
  const left = Math.max(slot.left, view.left);
  const top = Math.max(slot.top, view.top);
  const right = Math.min(slot.right, view.right);
  const bottom = Math.min(slot.bottom, view.bottom);
  if (right <= left || bottom <= top) return null;
  return { left: left - slot.left, top: top - slot.top, width: right - left, height: bottom - top };
}

/** Saved reading position: a page and how far down it the view's top edge sits. */
export interface ReadingSpot {
  page: number;
  fraction: number;
}

/** Parses a stored spot, rejecting anything malformed (storage is user-editable). */
export function parseSpot(raw: string | null): ReadingSpot | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const { page, fraction } = value as Record<string, unknown>;
    if (typeof page !== 'number' || !Number.isInteger(page) || page < 1) return null;
    if (typeof fraction !== 'number' || !Number.isFinite(fraction)) return null;
    return { page, fraction };
  } catch {
    return null;
  }
}
