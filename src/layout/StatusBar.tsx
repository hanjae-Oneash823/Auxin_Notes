import { useState } from 'react';
import { SettingsPanel } from '../app/settings/SettingsPanel';
import { TrashFooterButton } from './TrashFooterButton';
import { UsageFooter } from '../agents/UsageFooter';

interface StatusBarProps {
  vaultRoot: string;
  noteCount: number;
  unresolvedCount: number;
  /** Items currently in the bin. */
  trashCount: number;
  onOpenTrash: () => void;
  onEmptyTrash: () => void;
}

/** Terminal-prompt-style status line pinned to the bottom of the window —
 *  bracketed segments matching the `[label]` convention used throughout the
 *  sidebar panels. */
export function StatusBar({
  vaultRoot,
  noteCount,
  unresolvedCount,
  trashCount,
  onOpenTrash,
  onEmptyTrash,
}: StatusBarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <footer
      className="relative flex shrink-0 items-center gap-4 border-t border-t-border-subtle bg-bg-footer px-3 py-1.5 text-fg-footer"
      style={{ fontSize: 'var(--font-size-xs)' }}
    >
      <span className="truncate">[vault: {vaultRoot}]</span>
      <span>
        [{noteCount} {noteCount === 1 ? 'note' : 'notes'}]
      </span>
      {unresolvedCount > 0 && (
        <span className="text-accent-link-broken">
          [{unresolvedCount} unresolved {unresolvedCount === 1 ? 'link' : 'links'}]
        </span>
      )}
      <UsageFooter />
      <span className="ml-auto">
        <TrashFooterButton trashCount={trashCount} onOpenTrash={onOpenTrash} onEmptyTrash={onEmptyTrash} />
      </span>
      <button
        type="button"
        onClick={() => setSettingsOpen((open) => !open)}
        className="text-fg-footer transition-colors duration-panel ease-panel hover:text-fg-footer-prominent"
      >
        [settings]
      </button>
      {settingsOpen && (
        <div className="absolute bottom-full right-3 z-50 mb-1">
          <SettingsPanel />
        </div>
      )}
    </footer>
  );
}
