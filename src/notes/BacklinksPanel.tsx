import { useEffect, useState } from 'react';
import { getDb } from '../db/client';
import { getBacklinks, type BacklinkEntry } from '../db/queries/links';
import { SidebarPacket } from '../layout/SidebarPacket';
import { useVaultStore } from '../vault/vaultStore';

interface BacklinksPanelProps {
  vaultRoot: string;
  noteId: string | null;
  /** Called with a vault-relative path when a backlink is chosen. */
  onSelect: (path: string) => void;
}

export function BacklinksPanel({ vaultRoot, noteId, onSelect }: BacklinksPanelProps) {
  const [backlinks, setBacklinks] = useState<BacklinkEntry[]>([]);
  const syncVersion = useVaultStore((state) => state.syncVersion);

  useEffect(() => {
    if (!noteId) {
      setBacklinks([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const db = await getDb(vaultRoot);
      const rows = await getBacklinks(db, noteId);
      if (!cancelled) setBacklinks(rows);
    })();
    return () => {
      cancelled = true;
    };
  }, [vaultRoot, noteId, syncVersion]);

  if (!noteId) {
    return (
      <SidebarPacket title="Backlinks">
        <span className="px-2 py-1 text-fg-faint" style={{ fontSize: 'var(--font-size-sm)' }}>
          Open a note to see its backlinks
        </span>
      </SidebarPacket>
    );
  }

  return (
    <SidebarPacket title="Backlinks">
      {backlinks.length === 0 ? (
        <span className="px-2 py-1 text-fg-faint" style={{ fontSize: 'var(--font-size-sm)' }}>
          No backlinks
        </span>
      ) : (
        backlinks.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => onSelect(entry.path)}
            className="truncate rounded-row px-2 py-1 text-left text-accent-link transition-colors duration-panel ease-panel hover:bg-border-subtle hover:text-fg-prominent"
            style={{ fontSize: 'var(--font-size-sm)' }}
          >
            {entry.title}
          </button>
        ))
      )}
    </SidebarPacket>
  );
}
