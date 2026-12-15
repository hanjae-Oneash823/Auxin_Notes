import { useState } from 'react';
import { FileDoc, FilePdf, FileText, SquaresFour, type Icon } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { scoreParts, type FileHits, type SearchHit } from './ragContext';
import { SourcePreview, type PreviewAnchor } from './SourcePreview';

const KIND_ICONS: Record<string, Icon> = { note: FileText, pdf: FilePdf, canvas: SquaresFour, doc: FileDoc };
/** One color per file kind: the search grid's lit cells and each row's marker. */
const KIND_COLORS: Record<string, string> = {
  note: 'var(--accent-warning)',
  pdf: 'var(--accent-link-broken)',
  canvas: 'var(--accent-link)',
  doc: 'var(--accent-tag)',
};
export const kindColor = (kind: string): string => KIND_COLORS[kind] ?? 'var(--fg-muted)';
/** `a/b/c.md` → file name `c.md` and folder `a/b` (empty at the vault root). */
export function splitPath(path: string): { name: string; folder: string } {
  const slash = path.lastIndexOf('/');
  return slash === -1 ? { name: path, folder: '' } : { name: path.slice(slash + 1), folder: path.slice(0, slash) };
}

/** Score-bar inks: purple and orange, kept apart from the file-kind colors. */
const MEANING_CLASS = 'bg-[var(--accent-lab)]';
const WORDS_CLASS = 'bg-[var(--accent-trash)]';

/** Fused score as a bar: the meaning part and the words part, scaled to the best hit. */
function ScoreBar({ hit, maxScore }: { hit: SearchHit; maxScore: number }) {
  const { vector, keyword } = scoreParts(hit);
  const percent = (part: number) => `${(part / maxScore) * 100}%`;
  return (
    <span className="flex h-1 w-12 shrink-0 overflow-hidden rounded-full bg-border-subtle" aria-hidden>
      <span className={MEANING_CLASS} style={{ width: percent(vector) }} />
      <span className={WORDS_CLASS} style={{ width: percent(keyword) }} />
    </span>
  );
}

interface SourceListProps {
  /** Hits grouped by file (ragContext.groupByFile): one row per file. */
  files: FileHits[];
  onOpen?: (relativePath: string) => void;
  /** Rows before this index are folded away (SearchTrace builds the list bottom-up). */
  shownFrom?: number;
}

/** One row per file: its best passage's locator, `+N` for the others, the best hit's score. */
export function SourceList({ files, onOpen, shownFrom = 0 }: SourceListProps) {
  const maxScore = Math.max(...files.map((file) => file.hits[0].score));
  const [preview, setPreview] = useState<PreviewAnchor | null>(null);
  const showPreview = (row: HTMLElement, hit: SearchHit) => {
    const rowRect = row.getBoundingClientRect();
    // Beside the search card itself; outside one, the reading column (never the whole pane,
    // which in the full view starts at the chat list).
    const box = row.closest('[data-source-card]') ?? row.closest('.agent-content-column') ?? row.closest('.agent-chat');
    const column = box?.getBoundingClientRect() ?? rowRect;
    setPreview({ hit, ...splitPath(hit.sourcePath), color: kindColor(hit.sourceKind), top: rowRect.top, columnLeft: column.left, columnRight: column.right });
  };
  return (
    <ol className="flex flex-col" onMouseLeave={() => setPreview(null)}>
      {preview && <SourcePreview anchor={preview} />}
      {files.map((file, index) => {
        const best = file.hits[0];
        const KindIcon = KIND_ICONS[best.sourceKind] ?? FileText;
        const { name, folder } = splitPath(file.sourcePath);
        const others = file.hits.slice(1).map((hit) => hit.locator).filter(Boolean);
        return (
          <li key={file.sourcePath} className="search-row" data-shown={index >= shownFrom}>
            <button
              type="button"
              disabled={!onOpen}
              title={others.length ? `Also: ${others.join(' · ')}` : undefined}
              onClick={() => onOpen?.(file.sourcePath)}
              onMouseEnter={(event) => showPreview(event.currentTarget, best)}
              onFocus={(event) => showPreview(event.currentTarget, best)}
              onBlur={() => setPreview(null)}
              className="flex w-full items-center gap-2 rounded-chat px-1 py-0.5 text-left enabled:hover:bg-bg enabled:hover:text-fg-muted"
            >
              <span className="w-3 shrink-0 text-right tabular-nums">{index + 1}</span>
              <span data-source-marker className="h-1.5 w-1.5 shrink-0 rounded-[1.5px]" style={{ background: kindColor(best.sourceKind) }} aria-hidden />
              <KindIcon size={ICON_SIZE.sm} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate">
                <span className="text-fg-muted">{name}</span>
                {best.locator && <> › {best.locator}</>}
                {file.hits.length > 1 && <span className="ml-1.5 font-mono text-fg-muted">+{file.hits.length - 1}</span>}
                {folder && <span className="ml-2 opacity-60">{folder}</span>}
              </span>
              <ScoreBar hit={best} maxScore={maxScore} />
            </button>
          </li>
        );
      })}
      <li className="search-row" data-shown={shownFrom <= 0}>
        <span className="flex gap-3 px-1 pt-0.5">
          <span className="flex items-center gap-1"><span className={`h-1 w-2 rounded-full ${MEANING_CLASS}`} />meaning</span>
          <span className="flex items-center gap-1"><span className={`h-1 w-2 rounded-full ${WORDS_CLASS}`} />words</span>
        </span>
      </li>
    </ol>
  );
}
