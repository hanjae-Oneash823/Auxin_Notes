import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { CountBadge } from '../ui/CountBadge';

const THUMB_WIDTH_PX = 96;
const COLUMN_PADDING_X_PX = 16;
/** Full column width (thumb + side padding + right border), fixed so it can slide in/out. */
export const THUMB_COLUMN_WIDTH_PX = THUMB_WIDTH_PX + COLUMN_PADDING_X_PX * 2 + 1;
/** Render thumbnails this far outside the sidebar's viewport. */
const THUMB_RENDER_MARGIN_PX = 400;

interface PageSize {
  width: number;
  height: number;
}

interface PdfThumbProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  baseSize: PageSize;
  root: HTMLDivElement | null;
  isCurrent: boolean;
  /** Search hits on this page (0 = no badge). */
  matchCount: number;
  isInverted: boolean;
  invertFilter: string;
  onSelect: (page: number) => void;
}

/** One page preview, rendered only once it nears the sidebar's viewport. */
function PdfThumb({ doc, pageNumber, baseSize, root, isCurrent, matchCount, isInverted, invertFilter, onSelect }: PdfThumbProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isNear, setIsNear] = useState(false);
  const [ownSize, setOwnSize] = useState<PageSize | null>(null);

  useEffect(() => {
    const button = buttonRef.current;
    if (!button || !root) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setIsNear(true);
      },
      { root, rootMargin: `${THUMB_RENDER_MARGIN_PX}px 0px` },
    );
    observer.observe(button);
    return () => observer.disconnect();
  }, [root]);

  useEffect(() => {
    if (!isNear) return;
    let isCancelled = false;
    let cancelRender: (() => void) | null = null;
    async function render() {
      const page = await doc.getPage(pageNumber);
      const canvas = canvasRef.current;
      if (isCancelled || !canvas) return;
      const natural = page.getViewport({ scale: 1 });
      setOwnSize({ width: natural.width, height: natural.height });
      const viewport = page.getViewport({
        scale: (THUMB_WIDTH_PX / natural.width) * (window.devicePixelRatio || 1),
      });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const task = page.render({ canvas, viewport });
      cancelRender = () => task.cancel();
      await task.promise;
    }
    render().catch((error: unknown) => {
      if (isCancelled || (error instanceof Error && error.name === 'RenderingCancelledException')) return;
      console.error(`[pdf] failed to render thumbnail ${pageNumber}`, error);
    });
    return () => {
      isCancelled = true;
      cancelRender?.();
    };
  }, [doc, pageNumber, isNear]);

  useEffect(() => {
    if (isCurrent) buttonRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [isCurrent]);

  const size = ownSize ?? baseSize;
  return (
    <button
      ref={buttonRef}
      type="button"
      title={`page ${pageNumber}`}
      onClick={() => onSelect(pageNumber)}
      className="flex shrink-0 flex-col items-center gap-1 outline-none"
    >
      <span
        className={`relative block rounded-[2px] bg-white ${isCurrent ? 'ring-[3px] ring-accent-link shadow-[0_0_10px_2px_color-mix(in_srgb,var(--accent-link)_45%,transparent)]' : 'shadow-[0_0_0_1px_var(--border-subtle)]'}`}
        style={{
          width: THUMB_WIDTH_PX,
          height: (size.height / size.width) * THUMB_WIDTH_PX,
        }}
      >
        <canvas ref={canvasRef} className="block h-full w-full" style={{ filter: isInverted ? invertFilter : undefined }} />
        {matchCount > 0 && <CountBadge count={matchCount} size="sm" className="absolute -right-1.5 -top-1.5" />}
      </span>
      <span className={isCurrent ? 'text-accent-link' : 'text-fg-muted'} style={{ fontSize: 'var(--font-size-sm)' }}>
        {pageNumber}
      </span>
    </button>
  );
}

interface PdfThumbnailsProps {
  doc: PDFDocumentProxy;
  baseSize: PageSize;
  currentPage: number;
  /** Search hits per page (index = page - 1); empty when not searching. */
  matchCounts: number[];
  isInverted: boolean;
  invertFilter: string;
  onSelect: (page: number) => void;
}

/** Preview-style page strip on the viewer's left edge. */
export function PdfThumbnails({ doc, baseSize, currentPage, matchCounts, isInverted, invertFilter, onSelect }: PdfThumbnailsProps) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  return (
    <div
      ref={setRoot}
      className="pdf-scroll flex h-full shrink-0 flex-col items-center gap-3 overflow-y-auto overflow-x-hidden py-3"
      // The sidebar draws the 1px right border.
      style={{ width: THUMB_COLUMN_WIDTH_PX - 1, paddingInline: COLUMN_PADDING_X_PX }}
    >
      {Array.from({ length: doc.numPages }, (_, index) => (
        <PdfThumb
          key={index + 1}
          doc={doc}
          pageNumber={index + 1}
          baseSize={baseSize}
          root={root}
          isCurrent={currentPage === index + 1}
          matchCount={matchCounts[index] ?? 0}
          isInverted={isInverted}
          invertFilter={invertFilter}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}
