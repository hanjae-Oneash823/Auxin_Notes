import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useRagIndexStore } from './ragIndex';

/** Mirrors the Rust `RagStatus` (src-tauri/src/commands/rag.rs). */
interface RagStatus {
  files: number;
  chunks: number;
  model: string;
  modelLoaded: boolean;
  modelDownloaded: boolean;
}

/** Counts refresh this often while files are being indexed. */
const POLL_MS = 2000;

function describe(status: RagStatus | null, pending: number): string {
  if (pending > 0 && status && !status.modelLoaded) {
    return status.modelDownloaded ? 'loading embedding model…' : 'downloading embedding model (first run)…';
  }
  if (pending > 0) return `indexing · ${pending} left`;
  if (!status) return '';
  return `${status.files.toLocaleString()} files · ${status.chunks.toLocaleString()} chunks`;
}

/** The vault index at a glance, under the chat box: model download, queue, counts. */
export function RagStatusLine({ vaultRoot }: { vaultRoot: string }) {
  const pending = useRagIndexStore((state) => state.pending);
  const isIndexing = pending > 0;
  const [status, setStatus] = useState<RagStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCancelled = false;
    const refresh = () =>
      invoke<RagStatus>('rag_status', { vaultRoot })
        .then((next) => {
          if (isCancelled) return;
          setStatus(next);
          setError(null);
        })
        .catch((reason: unknown) => {
          if (!isCancelled) setError(String(reason));
        });
    void refresh();
    const timer = isIndexing ? window.setInterval(() => void refresh(), POLL_MS) : undefined;
    return () => {
      isCancelled = true;
      window.clearInterval(timer);
    };
  }, [vaultRoot, isIndexing]);

  if (error) {
    return (
      <span className="truncate text-accent-link-broken" title={error}>
        index unavailable: {error}
      </span>
    );
  }
  const text = describe(status, pending);
  return (
    <span className="truncate" title={status ? `${text} · ${status.model}` : text}>
      {text}
    </span>
  );
}
