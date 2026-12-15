import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { TextLayer, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { findPageImages } from './pdfImages';
import { highlightSpans } from './pdfSearch';
import { cappedPixelScale, photoBoxes, visibleRect, type Box, type PageSize } from './pdfGeometry';
import { loadPageLinks, type PageLink } from './pdfNavigation';

/** Render pages this far outside the viewport so scrolling never shows blanks. */
const RENDER_MARGIN_PX = 800;
// White pages on a black app are glaring — a plain CSS invert reads as "dark mode".
export const INVERT_FILTER = 'invert(0.92) hue-rotate(180deg)';
/** Full-page bitmaps stop growing here (WebKit refuses huge canvases); past it a sharp tile covers the visible part. */
const MAX_CANVAS_PIXELS = 16_000_000;
/** In dark mode, images covering more of the page than this get inverted too (scanned pages). */
const MAX_PHOTO_COVERAGE = 0.8;
const CANCELLATION_ERRORS: ReadonlySet<string> = new Set(['RenderingCancelledException', 'AbortException']);

function isCancellation(error: unknown): boolean {
  return error instanceof Error && CANCELLATION_ERRORS.has(error.name);
}

/** Copies `boxes` (scale-1 page units) from `source` onto `target`, sized to match. `origin` is
 *  where the source's top-left sits on the page, `pxPerUnit` the source's resolution. */
function copyRegions(target: HTMLCanvasElement, source: HTMLCanvasElement, boxes: Box[], origin: Pick<Box, 'left' | 'top'>, pxPerUnit: number) {
  target.width = source.width;
  target.height = source.height;
  const context = target.getContext('2d');
  if (!context) return;
  for (const box of boxes) {
    const x0 = Math.max(0, Math.floor((box.left - origin.left) * pxPerUnit));
    const y0 = Math.max(0, Math.floor((box.top - origin.top) * pxPerUnit));
    const x1 = Math.min(source.width, Math.ceil((box.left + box.width - origin.left) * pxPerUnit));
    const y1 = Math.min(source.height, Math.ceil((box.top + box.height - origin.top) * pxPerUnit));
    if (x1 > x0 && y1 > y0) context.drawImage(source, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  }
}

function percentStyle(box: Box, page: PageSize) {
  return {
    left: `${(box.left / page.width) * 100}%`,
    top: `${(box.top / page.height) * 100}%`,
    width: `${(box.width / page.width) * 100}%`,
    height: `${(box.height / page.height) * 100}%`,
  };
}

interface PdfPageProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  /** Scale the bitmap is drawn at; lags `scale` during a zoom so the old bitmap just stretches. */
  renderScale: number;
  /** Page size at scale 1 — the first page's, until this page reports its own. */
  baseSize: PageSize;
  scroller: HTMLDivElement | null;
  /** Bumped when scrolling settles: the high-zoom tile re-renders for the new visible area. */
  settleVersion: number;
  isInverted: boolean;
  /** Active search text ('' = none) and which of this page's hits is the current one. */
  query: string;
  currentOrdinal: number | null;
  /** Bumped on every search navigation so the current hit scrolls into view once per jump. */
  focusNonce: number;
  onContextMenu: (event: ReactMouseEvent, page: number) => void;
  onLink: (link: PageLink) => void;
}

/** One page: a fixed-size slot that only holds a rendered canvas while it is
 *  near the viewport, so a long document never keeps hundreds of canvases. */
export function PdfPage({
  doc,
  pageNumber,
  scale,
  renderScale,
  baseSize,
  scroller,
  settleVersion,
  isInverted,
  query,
  currentOrdinal,
  focusNonce,
  onContextMenu,
  onLink,
}: PdfPageProps) {
  const slotRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const tileRef = useRef<HTMLDivElement>(null);
  const tileCanvasRef = useRef<HTMLCanvasElement>(null);
  const tileOverlayRef = useRef<HTMLCanvasElement>(null);
  /** Where the current tile sits (scale-1 units) and its resolution, for the dark-mode overlay. */
  const tileBoxRef = useRef<{ box: Box; pxPerUnit: number } | null>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const spansRef = useRef<HTMLElement[]>([]);
  const lastFocusRef = useRef(0);
  const [textVersion, setTextVersion] = useState(0);
  const [bitmapVersion, setBitmapVersion] = useState(0);
  const [tileVersion, setTileVersion] = useState(0);
  const [isNear, setIsNear] = useState(false);
  const [isCapped, setIsCapped] = useState(false);
  const [ownSize, setOwnSize] = useState<PageSize | null>(null);
  const [links, setLinks] = useState<PageLink[]>([]);

  useEffect(() => {
    const slot = slotRef.current;
    if (!slot || !scroller) return;
    const observer = new IntersectionObserver(([entry]) => setIsNear(entry.isIntersecting), {
      root: scroller,
      rootMargin: `${RENDER_MARGIN_PX}px 0px`,
    });
    observer.observe(slot);
    return () => observer.disconnect();
  }, [scroller]);

  useEffect(() => {
    if (!isNear) return;
    let isCancelled = false;
    const cancels: (() => void)[] = [];

    async function render() {
      const page = await doc.getPage(pageNumber);
      const canvas = canvasRef.current;
      if (isCancelled || !canvas) return;
      const natural = page.getViewport({ scale: 1 });
      const size = { width: natural.width, height: natural.height };
      setOwnSize(size);
      const desired = renderScale * (window.devicePixelRatio || 1);
      const pixelScale = cappedPixelScale(size, desired, MAX_CANVAS_PIXELS);
      setIsCapped(pixelScale < desired);
      const viewport = page.getViewport({ scale: pixelScale });
      // Draw offscreen, then copy: resizing the visible canvas would blank it mid-render.
      const offscreen = document.createElement('canvas');
      offscreen.width = Math.floor(viewport.width);
      offscreen.height = Math.floor(viewport.height);
      const task = page.render({ canvas: offscreen, viewport });
      cancels.push(() => task.cancel());
      await Promise.all([task.promise, renderText(page)]);
      if (isCancelled) return;
      canvas.width = offscreen.width;
      canvas.height = offscreen.height;
      canvas.getContext('2d')?.drawImage(offscreen, 0, 0);
      setBitmapVersion((version) => version + 1);
    }

    /** Invisible, selectable text laid over the canvas (copy + search hits). */
    async function renderText(page: PDFPageProxy) {
      const container = textRef.current;
      if (!container) return;
      container.replaceChildren();
      const textLayer = new TextLayer({
        textContentSource: page.streamTextContent(),
        container,
        viewport: page.getViewport({ scale: renderScale }),
      });
      cancels.push(() => textLayer.cancel());
      await textLayer.render();
      if (isCancelled) return;
      spansRef.current = textLayer.textDivs;
      setTextVersion((version) => version + 1);
    }

    render().catch((error: unknown) => {
      // A cancelled render (zoom changed / scrolled away) is expected, not a
      // failure: the canvas task rejects with RenderingCancelledException, the
      // text layer's stream with AbortException — and once this effect has
      // been cleaned up, whatever it rejects with is a cancellation.
      if (isCancelled || isCancellation(error)) return;
      console.error(`[pdf] failed to render page ${pageNumber}`, error);
    });
    return () => {
      isCancelled = true;
      spansRef.current = [];
      cancels.forEach((cancel) => cancel());
    };
  }, [doc, pageNumber, renderScale, isNear]);

  // Past the canvas cap, render just the visible part at full resolution on top.
  useEffect(() => {
    const slot = slotRef.current;
    const tile = tileRef.current;
    const tileCanvas = tileCanvasRef.current;
    if (!isNear || !isCapped || !ownSize || !slot || !tile || !tileCanvas || !scroller) return;
    const slotRect = slot.getBoundingClientRect();
    const visible = visibleRect(slotRect, scroller.getBoundingClientRect());
    if (!visible) {
      tile.hidden = true;
      return;
    }
    const cssScale = slotRect.width / ownSize.width;
    const pxPerUnit = renderScale * (window.devicePixelRatio || 1);
    const left = visible.left / cssScale;
    const top = visible.top / cssScale;
    const pixelWidth = Math.ceil((visible.width / cssScale) * pxPerUnit);
    const pixelHeight = Math.ceil((visible.height / cssScale) * pxPerUnit);
    const pageSize = ownSize;
    let isCancelled = false;
    let cancel: (() => void) | null = null;

    async function render(tileElement: HTMLDivElement, target: HTMLCanvasElement) {
      const page = await doc.getPage(pageNumber);
      if (isCancelled) return;
      const offscreen = document.createElement('canvas');
      offscreen.width = pixelWidth;
      offscreen.height = pixelHeight;
      const task = page.render({
        canvas: offscreen,
        viewport: page.getViewport({ scale: pxPerUnit }),
        transform: [1, 0, 0, 1, -left * pxPerUnit, -top * pxPerUnit],
      });
      cancel = () => task.cancel();
      await task.promise;
      if (isCancelled) return;
      target.width = offscreen.width;
      target.height = offscreen.height;
      target.getContext('2d')?.drawImage(offscreen, 0, 0);
      const box = { left, top, width: pixelWidth / pxPerUnit, height: pixelHeight / pxPerUnit };
      Object.assign(tileElement.style, percentStyle(box, pageSize));
      tileElement.hidden = false;
      tileBoxRef.current = { box, pxPerUnit };
      setTileVersion((version) => version + 1);
    }

    render(tile, tileCanvas).catch((error: unknown) => {
      if (isCancelled || isCancellation(error)) return;
      console.error(`[pdf] failed to render the sharp tile of page ${pageNumber}`, error);
    });
    return () => {
      isCancelled = true;
      cancel?.();
    };
  }, [doc, pageNumber, isNear, isCapped, ownSize, renderScale, settleVersion, scroller]);

  // Dark mode: un-inverted copies of the page's figures over the inverted bitmap(s).
  useEffect(() => {
    if (!isInverted || !ownSize) return;
    let isCancelled = false;
    doc
      .getPage(pageNumber)
      .then((page) => findPageImages(doc, page))
      .then((images) => {
        if (isCancelled) return;
        const boxes = photoBoxes(images, ownSize, MAX_PHOTO_COVERAGE);
        const canvas = canvasRef.current;
        const overlay = overlayRef.current;
        if (canvas && overlay && canvas.width > 0) copyRegions(overlay, canvas, boxes, { left: 0, top: 0 }, canvas.width / ownSize.width);
        const tile = tileBoxRef.current;
        const tileCanvas = tileCanvasRef.current;
        const tileOverlay = tileOverlayRef.current;
        if (tile && tileCanvas && tileOverlay) copyRegions(tileOverlay, tileCanvas, boxes, tile.box, tile.pxPerUnit);
      })
      .catch((error: unknown) => console.error(`[pdf] failed to find the images on page ${pageNumber}`, error));
    return () => {
      isCancelled = true;
    };
  }, [doc, pageNumber, isInverted, ownSize, bitmapVersion, tileVersion]);

  useEffect(() => {
    if (!isNear) return;
    let isCancelled = false;
    doc
      .getPage(pageNumber)
      .then(loadPageLinks)
      .then((loaded) => {
        if (!isCancelled) setLinks(loaded);
      })
      .catch((error: unknown) => console.error(`[pdf] failed to load the links on page ${pageNumber}`, error));
    return () => {
      isCancelled = true;
    };
  }, [doc, pageNumber, isNear]);

  // Text spans are positioned in % but sized by this var, so it tracks the live scale.
  useEffect(() => {
    textRef.current?.style.setProperty('--total-scale-factor', `${scale}`);
  }, [scale, isNear]);

  useEffect(() => {
    const mark = highlightSpans(spansRef.current, query, currentOrdinal);
    if (!mark || focusNonce === lastFocusRef.current) return;
    lastFocusRef.current = focusNonce;
    mark.scrollIntoView({ block: 'center', inline: 'nearest' });
  }, [query, currentOrdinal, focusNonce, textVersion]);

  const size = ownSize ?? baseSize;
  const filter = isInverted ? INVERT_FILTER : undefined;
  return (
    <div
      ref={slotRef}
      data-page={pageNumber}
      onContextMenu={(event) => onContextMenu(event, pageNumber)}
      className="relative shrink-0 bg-white shadow-[0_0_0_1px_var(--border-subtle)]"
      style={{ width: size.width * scale, height: size.height * scale }}
    >
      {isNear && (
        <>
          <canvas ref={canvasRef} className="block h-full w-full" style={{ filter }} />
          {isInverted && <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full" />}
          {isCapped && (
            <div ref={tileRef} hidden className="pointer-events-none absolute">
              <canvas ref={tileCanvasRef} className="block h-full w-full" style={{ filter }} />
              {isInverted && <canvas ref={tileOverlayRef} className="absolute inset-0 h-full w-full" />}
            </div>
          )}
          <div ref={textRef} className="pdf-text-layer" />
          {links.map((link, index) => (
            <button
              key={index}
              type="button"
              title={link.url ?? undefined}
              aria-label={link.url ?? 'go to link destination'}
              onClick={() => onLink(link)}
              className="absolute cursor-pointer rounded-[2px] outline-none hover:bg-[rgba(77,200,242,0.12)] focus-visible:ring-1 focus-visible:ring-accent-link"
              style={{ left: `${link.box.left}%`, top: `${link.box.top}%`, width: `${link.box.width}%`, height: `${link.box.height}%` }}
            />
          ))}
        </>
      )}
    </div>
  );
}
