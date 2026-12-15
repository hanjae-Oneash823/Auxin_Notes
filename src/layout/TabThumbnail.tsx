import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { CanvasThumbnail } from '../canvas/CanvasThumbnail';
import { getDb } from '../db/client';
import { getHubNotes } from '../db/queries/hub';
import { parseTabs } from '../editor/noteTabs';
import { MarkdownContent } from '../ui/MarkdownContent';
import { loadPdfDocument } from '../pdf/loadPdfDocument';
import { loadSpot } from '../pdf/pdfNavigation';
import { docSearchableText, parseDocFile } from '../vault/docTypes';
import { extractLegacyFrontmatter } from '../vault/parseFrontmatter';
import { parseHubBlock } from '../vault/parseHubBlock';
import { dirname } from '../vault/noteTitle';
import { toRelativePath } from '../vault/syncEngine';
import type { TabItem } from './TabBar';
import { tabThumbnailBounds } from './tabThumbnailBounds';

export const TAB_THUMBNAIL_EXIT_MS = 110;

type Preview = { text: string } | { titles: string[] };

async function loadPreview(tab: TabItem, vaultRoot: string): Promise<Preview> {
  const raw = await invoke<string>('read_note', { path: tab.id });
  if (tab.kind === 'hub') {
    const path = toRelativePath(vaultRoot, tab.id);
    const config = parseHubBlock(raw);
    const db = await getDb(vaultRoot);
    const notes = await getHubNotes(db, { folder: config?.folder ?? dirname(path), recursive: config?.recursive ?? true }, path);
    return { titles: notes.slice(0, 5).map((note) => note.title) };
  }
  if (tab.kind === 'document') {
    return { text: docSearchableText(parseDocFile(raw).content).slice(0, 750) };
  }
  const { body } = extractLegacyFrontmatter(raw);
  const section = parseTabs(body.slice(0, 4096)).find(({ text }) => text.trim());
  return { text: section?.text.trim() ?? '' };
}

function PreviewMessage({ children }: { children: string }) {
  return <div className="m-auto text-fg-faint">{children}</div>;
}

function TextThumbnail({ tab, vaultRoot }: { tab: TabItem; vaultRoot: string }) {
  const [preview, setPreview] = useState<Preview | 'error' | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadPreview(tab, vaultRoot).then(
      (result) => { if (!cancelled) setPreview(result); },
      () => { if (!cancelled) setPreview('error'); },
    );
    return () => { cancelled = true; };
  }, [tab.id, tab.kind, vaultRoot]);

  if (preview === null) return <PreviewMessage>Loading preview…</PreviewMessage>;
  if (preview === 'error') return <PreviewMessage>Preview unavailable</PreviewMessage>;
  if ('titles' in preview) {
    if (!preview.titles.length) return <PreviewMessage>No notes in this hub</PreviewMessage>;
    return (
      <ul className="min-w-0 divide-y divide-border-subtle self-stretch px-3">
        {preview.titles.map((title, index) => <li key={index} className="truncate py-1.5 text-fg">{title}</li>)}
      </ul>
    );
  }
  if (!preview.text) return <PreviewMessage>No text to preview</PreviewMessage>;
  return (
    <div className="min-w-0 overflow-hidden px-3 pt-2.5 [mask-image:linear-gradient(to_bottom,black_80%,transparent)]">
      {tab.kind === 'note' ? (
        <MarkdownContent text={preview.text} />
      ) : (
        <p className="whitespace-pre-line break-words leading-relaxed text-fg-muted">{preview.text}</p>
      )}
    </div>
  );
}

function PdfThumbnail({ path }: { path: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    const loading = loadPdfDocument(path);
    let cancelled = false;
    let cancelRender: (() => void) | undefined;

    async function render() {
      const doc = await loading.promise;
      if (cancelled) return;
      const page = await doc.getPage(Math.min(loadSpot(path)?.page ?? 1, doc.numPages));
      const canvas = canvasRef.current;
      if (cancelled || !canvas) return;
      const size = page.getViewport({ scale: 1 });
      const scale = Math.min(230 / size.width, 136 / size.height);
      const viewport = page.getViewport({ scale: scale * window.devicePixelRatio });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.style.width = `${size.width * scale}px`;
      const task = page.render({ canvas, viewport });
      cancelRender = () => task.cancel();
      await task.promise;
      if (!cancelled) setStatus('ready');
    }

    void render().catch(() => { if (!cancelled) setStatus('error'); });
    return () => {
      cancelled = true;
      cancelRender?.();
      void loading.destroy().catch(() => {});
    };
  }, [path]);

  return (
    <>
      {status !== 'ready' && <PreviewMessage>{status === 'error' ? 'Preview unavailable' : 'Loading preview…'}</PreviewMessage>}
      <canvas ref={canvasRef} hidden={status !== 'ready'} className="m-auto h-auto max-h-full max-w-full rounded-[2px] bg-white object-contain" />
    </>
  );
}

export function TabThumbnail({ tab, vaultRoot, anchor, sidebar, isOpen }: {
  tab: TabItem;
  vaultRoot: string;
  anchor: DOMRect;
  sidebar: DOMRect;
  isOpen: boolean;
}) {
  const { left, top, width, height } = tabThumbnailBounds(anchor, sidebar, window.innerWidth, window.innerHeight);
  const relativePath = toRelativePath(vaultRoot, tab.id);
  return createPortal(
    <div
      inert
      aria-hidden="true"
      className="tab-thumbnail-position pointer-events-none fixed left-0 top-0 z-40"
      style={{
        width,
        height,
        transform: `translate3d(${left}px, ${top}px, 0)`,
        opacity: isOpen ? 1 : 0,
        transitionDuration: `140ms, ${TAB_THUMBNAIL_EXIT_MS}ms`,
        fontSize: 'var(--font-size-xs)',
      }}
    >
      <div className="tab-thumbnail-enter flex h-full flex-col overflow-hidden rounded-[6px] border border-border bg-bg-packet shadow-[var(--shadow-float)]">
        <div className="shrink-0 truncate border-b border-border-subtle px-2.5 py-1.5 font-semibold text-fg-prominent">{tab.label}</div>
        <div key={`${tab.kind}:${tab.id}`} className="flex min-h-0 flex-1 overflow-hidden bg-bg">
          {tab.kind === 'canvas' ? (
            <div className="m-auto flex max-w-full items-center justify-center [&>svg]:!m-0 [&>svg]:max-w-full [&>svg]:!border-0 [&>div]:!m-0 [&>div]:max-w-full">
              <CanvasThumbnail vaultRoot={vaultRoot} path={relativePath} />
            </div>
          ) : tab.kind === 'pdf' ? (
            <PdfThumbnail path={tab.id} />
          ) : (
            <TextThumbnail tab={tab} vaultRoot={vaultRoot} />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
