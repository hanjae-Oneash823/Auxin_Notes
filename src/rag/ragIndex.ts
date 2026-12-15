// Keeps the RAG index (src-tauri/src/commands/rag.rs) in step with the vault:
// a startup backfill of new/changed files, then one update per file change.
// All work runs one file at a time on a queue, so indexing never competes
// with itself for the embedding model. Nothing runs while RAG is off in settings.
import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import { getAppConfig } from '../app/appConfig';
import { useSettingsStore } from '../app/settings/settingsStore';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import { loadPdfDocument } from '../pdf/loadPdfDocument';
import { CANVAS_EXTENSION } from '../vault/canvasTypes';
import { DOC_EXTENSION, docSearchableText, parseDocFile } from '../vault/docTypes';
import { titleFromPath } from '../vault/noteTitle';
import { parseCanvasDocument } from '../vault/parseCanvas';
import { toRelativePath } from '../vault/syncEngine';
import type { VaultFile } from '../vault/types';
import { chunkCanvas, chunkMarkdown, chunkPages, chunkPlain, type Chunk } from './chunker';

type SourceKind = 'note' | 'pdf' | 'canvas' | 'doc';

interface IndexedFile {
  path: string;
  modifiedMs: number;
}

function sourceKindOf(path: string): SourceKind | null {
  if (path.endsWith('.md')) return 'note';
  if (path.endsWith('.pdf')) return 'pdf';
  if (path.endsWith(CANVAS_EXTENSION)) return 'canvas';
  if (path.endsWith(DOC_EXTENSION)) return 'doc';
  return null;
}

async function pdfPageTexts(absolutePath: string): Promise<string[]> {
  const loadingTask = loadPdfDocument(absolutePath);
  try {
    const pdf = await loadingTask.promise;
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const content = await (await pdf.getPage(pageNumber)).getTextContent();
      const text = content.items
        .filter((item): item is TextItem => 'str' in item)
        .map((item) => item.str + (item.hasEOL ? '\n' : ' '))
        .join('');
      pages.push(text);
    }
    return pages;
  } finally {
    await loadingTask.destroy();
  }
}

async function chunksFor(absolutePath: string, kind: SourceKind): Promise<Chunk[]> {
  const title = titleFromPath(absolutePath);
  if (kind === 'pdf') return chunkPages(title, await pdfPageTexts(absolutePath));

  const raw = await invoke<string>('read_note', { path: absolutePath });
  if (kind === 'canvas') return chunkCanvas(title, parseCanvasDocument(raw));
  if (kind === 'doc') return chunkPlain(title, docSearchableText(parseDocFile(raw).content));
  return chunkMarkdown(title, raw);
}

/** Files waiting in the queue, for the composer's status line (rag/RagStatusLine.tsx). */
export const useRagIndexStore = create<{ pending: number }>(() => ({ pending: 0 }));
const addPending = (delta: number) => useRagIndexStore.setState((state) => ({ pending: state.pending + delta }));

let queueTail: Promise<void> = Promise.resolve();

/** Runs `task` after every task queued before it. A failure is logged with
 *  `label` and never stops the tasks behind it. Tasks still queued when RAG
 *  is switched off are skipped; the next backfill catches up. */
function enqueue(label: string, task: () => Promise<void>): Promise<void> {
  addPending(1);
  queueTail = queueTail
    .then(() => (useSettingsStore.getState().isRagEnabled ? task() : undefined))
    .catch((error: unknown) => {
      console.error(`[rag] ${label} failed:`, error);
    })
    .finally(() => addPending(-1));
  return queueTail;
}

/** Re-chunks one file; the Rust side embeds only chunks whose text changed. */
export function queueRagIndex(vaultRoot: string, absolutePath: string, modifiedMs: number): void {
  const kind = sourceKindOf(absolutePath);
  if (!kind) return;
  const path = toRelativePath(vaultRoot, absolutePath);
  void enqueue(`indexing ${path}`, async () => {
    const chunks = await chunksFor(absolutePath, kind);
    await invoke('rag_index_file', { vaultRoot, path, kind, modifiedMs, chunks });
  });
}

export function queueRagRemove(vaultRoot: string, absolutePath: string): void {
  if (!sourceKindOf(absolutePath)) return;
  const path = toRelativePath(vaultRoot, absolutePath);
  void enqueue(`removing ${path}`, () => invoke('rag_remove_file', { vaultRoot, path }));
}

/** Startup pass, like `reconcileVault`: index files that are new or changed
 *  since they were last indexed, and drop files that are gone from disk. */
export async function backfillRagIndex(vaultRoot: string): Promise<void> {
  // The config file, not the store: at startup this can run before settings load.
  if ((await getAppConfig()).rag_enabled === false) return;
  const [diskFiles, indexed] = await Promise.all([
    invoke<VaultFile[]>('list_vault_files', { root: vaultRoot }),
    invoke<IndexedFile[]>('rag_indexed_files', { vaultRoot }),
  ]);
  const indexedAt = new Map(indexed.map((file) => [file.path, file.modifiedMs]));
  const onDisk = new Set<string>();

  for (const file of diskFiles) {
    if (!sourceKindOf(file.path)) continue;
    const path = toRelativePath(vaultRoot, file.path);
    onDisk.add(path);
    const lastIndexed = indexedAt.get(path);
    if (lastIndexed === undefined || file.modified_ms > lastIndexed) {
      queueRagIndex(vaultRoot, file.path, file.modified_ms);
    }
  }
  for (const path of indexedAt.keys()) {
    if (!onDisk.has(path)) queueRagRemove(vaultRoot, `${vaultRoot}/${path}`);
  }
}
