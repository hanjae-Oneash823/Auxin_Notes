import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { RetrievalTrace } from './ragContext';
import { useRagMapStore } from './ragMapStore';
import { RagStatusLine } from './RagStatusLine';
import { unpackVectors, type MapPoint, type Vec3 } from './vectorMap';
import type { ProjectReply, ProjectRequest } from './vectorMap.worker';
import { KIND_COLORS, MAP_RADIUS, VectorMapScene, type PlacedPoint } from './VectorMapScene';

const SMALL_STYLE = { fontSize: 'var(--font-size-xs)' };
const CAMERA = { position: [0, MAP_RADIUS, MAP_RADIUS * 3] as Vec3, near: 0.1, far: MAP_RADIUS * 10 };

interface Progress {
  done: number;
  total: number;
}

/** Runs the UMAP worker once; `signal` stops it (panel closed mid-run). */
function projectInWorker(vectors: number[][], onProgress: (progress: Progress) => void, signal: AbortSignal): Promise<Vec3[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./vectorMap.worker.ts', import.meta.url), { type: 'module' });
    const finish = () => worker.terminate();
    signal.addEventListener('abort', () => {
      finish();
      reject(new Error('cancelled'));
    });
    worker.onerror = (event) => {
      finish();
      reject(new Error(event.message));
    };
    worker.onmessage = (event: MessageEvent<ProjectReply>) => {
      const reply = event.data;
      if (reply.kind === 'progress') return onProgress(reply);
      finish();
      if (reply.kind === 'done') resolve(reply.positions);
      else reject(new Error(reply.message));
    };
    worker.postMessage({ vectors, radius: MAP_RADIUS } satisfies ProjectRequest);
  });
}

interface VectorMapPanelProps {
  vaultRoot: string;
  /** Opens a vault file (vault-relative path). */
  onSelect: (relativePath: string) => void;
}

/** Every indexed chunk as a point in 3D: UMAP of the embeddings, so nearby points mean similar text.
 *  A projection, so distances are approximate. Searches (here or from the chat) show as a query star. */
export function VectorMapPanel({ vaultRoot, onSelect }: VectorMapPanelProps) {
  const trace = useRagMapStore((state) => state.trace);
  const showTrace = useRagMapStore((state) => state.showTrace);
  const setOpen = useRagMapStore((state) => state.setOpen);
  const [points, setPoints] = useState<MapPoint[] | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const hasAutoProjectedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(
    () =>
      invoke<MapPoint[]>('rag_map_points', { vaultRoot })
        .then(setPoints)
        .catch((reason: unknown) => setError(`Couldn't load the map: ${String(reason)}`)),
    [vaultRoot],
  );
  useEffect(() => {
    void load();
    return () => abortRef.current?.abort();
  }, [load]);

  const project = useCallback(async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setProgress({ done: 0, total: 1 });
    setError(null);
    try {
      const { ids, vectors } = unpackVectors(await invoke<ArrayBuffer>('rag_map_vectors', { vaultRoot }));
      const positions = await projectInWorker(vectors, setProgress, controller.signal);
      await invoke('rag_map_save', { vaultRoot, ids, positions: positions.flat() });
      await load();
    } catch (reason: unknown) {
      if (!controller.signal.aborted) setError(`Couldn't build the map: ${String(reason)}`);
    } finally {
      if (!controller.signal.aborted) setProgress(null);
    }
  }, [vaultRoot, load]);

  const placed = useMemo(() => (points ?? []).filter((point): point is PlacedPoint => point.position !== null), [points]);
  const unplacedCount = (points?.length ?? 0) - placed.length;

  // First open: nothing is on the map yet, so build it without waiting for a click.
  useEffect(() => {
    if (!points || points.length === 0 || placed.length > 0 || hasAutoProjectedRef.current) return;
    hasAutoProjectedRef.current = true;
    void project();
  }, [points, placed.length, project]);

  async function search(text: string) {
    if (!text.trim()) return;
    setIsSearching(true);
    try {
      showTrace(await invoke<RetrievalTrace>('rag_search', { vaultRoot, query: text }));
      setError(null);
    } catch (reason: unknown) {
      setError(`Search failed: ${String(reason)}`);
    } finally {
      setIsSearching(false);
    }
  }

  const placedIds = useMemo(() => new Set(placed.map((point) => point.id)), [placed]);
  const offMapHits = trace ? trace.hits.filter((hit) => !placedIds.has(hit.id)).length : 0;

  return (
    <div className="relative flex h-full w-full flex-col">
      <div className="flex items-center gap-3 border-b border-border-subtle px-3 py-1.5 text-fg-faint" style={SMALL_STYLE}>
        <form
          className="min-w-0 flex-1"
          onSubmit={(event) => {
            event.preventDefault();
            void search(query);
          }}
        >
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="search the map by meaning — nothing is sent to Claude"
            className="w-full bg-transparent text-fg-prominent outline-none placeholder:text-fg-faint"
          />
        </form>
        {isSearching && <span>searching…</span>}
        {trace && (
          <button type="button" onClick={() => showTrace(null)} className="shrink-0 hover:text-fg-prominent" title={trace.query}>
            [clear query]
          </button>
        )}
        <button type="button" onClick={() => setOpen(false)} className="shrink-0 hover:text-fg-prominent">
          [close]
        </button>
      </div>

      <div className="relative min-h-0 flex-1">
        {placed.length > 0 && (
          <Canvas orthographic frameloop="demand" camera={CAMERA}>
            <VectorMapScene points={placed} hits={trace?.hits ?? null} onSelect={(point) => onSelect(point.sourcePath)} />
            <OrbitControls makeDefault enableDamping={false} />
          </Canvas>
        )}
        {placed.length === 0 && (
          <div className="flex h-full items-center justify-center text-fg-faint" style={{ fontSize: 'var(--font-size-sm)' }}>
            {points === null ? 'loading…' : points.length === 0 ? 'nothing indexed yet — turn on [vault] in the chat' : progress ? 'building the map…' : ''}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border-subtle px-3 py-1.5 text-fg-faint" style={SMALL_STYLE}>
        {Object.entries(KIND_COLORS).map(([kind, color]) => (
          <span key={kind} className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ background: color }} />
            {kind}
          </span>
        ))}
        <span>{placed.length.toLocaleString()} points</span>
        {trace && (
          <span className="truncate" title={trace.query}>
            query: {trace.hits.length} hits{offMapHits > 0 && ` (${offMapHits} not on the map)`} · ring = matched by words only
          </span>
        )}
        {progress ? (
          <span>projecting {Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%</span>
        ) : (
          <button type="button" onClick={() => void project()} className="hover:text-fg-prominent" disabled={!points?.length}>
            [refresh map{unplacedCount > 0 ? ` · ${unplacedCount.toLocaleString()} new` : ''}]
          </button>
        )}
        <RagStatusLine vaultRoot={vaultRoot} />
        {error && <span className="text-accent-link-broken">{error}</span>}
      </div>
    </div>
  );
}
