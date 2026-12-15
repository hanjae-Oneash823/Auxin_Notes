import { listen } from '@tauri-apps/api/event';
import { create } from 'zustand';
import type { RetrievalTrace } from './ragContext';

interface RagMapState {
  /** The vector map replaces the main panel while open (App.tsx). */
  isOpen: boolean;
  /** The latest search, from the chat or the map's own search box: drawn as the query star. */
  trace: RetrievalTrace | null;
  setOpen: (isOpen: boolean) => void;
  showTrace: (trace: RetrievalTrace | null) => void;
}

export const useRagMapStore = create<RagMapState>((set) => ({
  isOpen: false,
  trace: null,
  setOpen: (isOpen) => set({ isOpen }),
  showTrace: (trace) => set({ trace }),
}));

// Every agent `vault_search` (Rust agent_mcp.rs) lights the map too, not only the pre-search.
void listen<RetrievalTrace>('agent-vault-search', (event) => useRagMapStore.getState().showTrace(event.payload))
  .catch((error: unknown) => console.error('[rag] map listener failed', error));
