import { Fragment } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PageSize } from './pdfGeometry';
import { PdfThumbnails, THUMB_COLUMN_WIDTH_PX } from './PdfThumbnails';

export type SidebarTab = 'thumbnails' | 'contents';
export type OutlineItem = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>[number];

/** The Contents tab needs room for section titles, so the column widens for it. */
const CONTENTS_WIDTH_PX = 260;
const OUTLINE_INDENT_PX = 12;
const TABS: ReadonlyArray<{ id: SidebarTab; label: string }> = [
  { id: 'thumbnails', label: 'Thumbnails' },
  { id: 'contents', label: 'Contents' },
];

/** Column width for a tab; without an outline there is only the thumbnail strip. */
export function sidebarWidth(tab: SidebarTab, hasOutline: boolean): number {
  return hasOutline && tab === 'contents' ? CONTENTS_WIDTH_PX : THUMB_COLUMN_WIDTH_PX;
}

interface OutlineListProps {
  items: OutlineItem[];
  depth: number;
  onSelect: (item: OutlineItem) => void;
}

/** Every level stays expanded — ponytail: no collapse toggles until long outlines make it a pain. */
function OutlineList({ items, depth, onSelect }: OutlineListProps) {
  return items.map((item, index) => (
    <Fragment key={index}>
      <button
        type="button"
        title={item.title}
        onClick={() => onSelect(item)}
        className="block w-full truncate py-1 pr-3 text-left text-fg-muted outline-none transition-colors duration-panel ease-panel hover:bg-border-subtle hover:text-fg-prominent focus-visible:text-fg-prominent"
        style={{
          paddingLeft: OUTLINE_INDENT_PX * (depth + 1),
          fontSize: 'var(--font-size-sm)',
          fontWeight: item.bold ? 600 : undefined,
          fontStyle: item.italic ? 'italic' : undefined,
        }}
      >
        {item.title}
      </button>
      {item.items.length > 0 && <OutlineList items={item.items as OutlineItem[]} depth={depth + 1} onSelect={onSelect} />}
    </Fragment>
  ));
}

interface PdfSidebarProps {
  doc: PDFDocumentProxy;
  baseSize: PageSize;
  currentPage: number;
  matchCounts: number[];
  isInverted: boolean;
  invertFilter: string;
  /** The document's outline, or null when it has none (then the tabs are hidden). */
  outline: OutlineItem[] | null;
  tab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  onSelectPage: (page: number) => void;
  onSelectOutline: (item: OutlineItem) => void;
}

/** The viewer's left column: page thumbnails, plus a Contents tab when the PDF has an outline. */
export function PdfSidebar({
  doc,
  baseSize,
  currentPage,
  matchCounts,
  isInverted,
  invertFilter,
  outline,
  tab,
  onTabChange,
  onSelectPage,
  onSelectOutline,
}: PdfSidebarProps) {
  const shownTab = outline ? tab : 'thumbnails';
  return (
    <div
      className="flex h-full flex-col overflow-hidden border-r border-border-subtle bg-bg transition-[width] duration-panel ease-panel"
      style={{ width: sidebarWidth(shownTab, outline !== null) }}
    >
      {outline && (
        <div role="tablist" aria-label="Sidebar view" className="flex shrink-0 border-b border-border-subtle">
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={shownTab === id}
              onClick={() => onTabChange(id)}
              className={`min-w-0 flex-1 truncate py-1.5 outline-none transition-colors duration-panel ease-panel ${
                shownTab === id ? 'text-fg-prominent' : 'text-fg-muted hover:text-fg'
              }`}
              style={{ fontSize: 'var(--font-size-xs)' }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1">
        {shownTab === 'thumbnails' ? (
          <PdfThumbnails
            doc={doc}
            baseSize={baseSize}
            currentPage={currentPage}
            matchCounts={matchCounts}
            isInverted={isInverted}
            invertFilter={invertFilter}
            onSelect={onSelectPage}
          />
        ) : (
          // Fixed width so the list doesn't reflow while the column animates wider.
          <div className="pdf-scroll h-full overflow-y-auto overflow-x-hidden py-2" style={{ width: CONTENTS_WIDTH_PX - 1 }}>
            <OutlineList items={outline ?? []} depth={0} onSelect={onSelectOutline} />
          </div>
        )}
      </div>
    </div>
  );
}
