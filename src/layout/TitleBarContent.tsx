import { BookOpen, Moon, PencilLine, Sun } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { useSettingsStore } from '../app/settings/settingsStore';
import { useTocStore } from '../editor/tocStore';

const ICON_BUTTON_CLASS =
  'flex h-6 w-6 items-center justify-center rounded-row text-fg-faint transition-colors duration-panel ease-panel hover:bg-border-subtle hover:text-fg-prominent';

interface TitleBreadcrumbProps {
  /** Vault-relative folder of the active tab ("a/b", "" at the root), null for non-file tabs. */
  folderPath: string | null;
  label: string;
  onOpenFolder: (folderPath: string) => void;
}

/** Where you are: each folder segment opens that folder in the file browser;
 *  the last segment is the active tab itself. */
export function TitleBreadcrumb({ folderPath, label, onOpenFolder }: TitleBreadcrumbProps) {
  const segments = folderPath ? folderPath.split('/') : [];
  // The editor's own title already names the note while it's on screen.
  const isTitleVisible = useTocStore((state) => state.isTitleVisible);
  return (
    <nav aria-label="Location" className="flex min-w-0 items-center gap-1.5 text-sm">
      {segments.map((segment, index) => (
        <span key={index} className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenFolder(segments.slice(0, index + 1).join('/'))}
            className="text-fg-faint transition-colors duration-panel ease-panel hover:text-fg-prominent"
          >
            {segment}
          </button>
          <span aria-hidden className="text-fg-faint">/</span>
        </span>
      ))}
      <span
        className={`truncate text-fg-muted transition-opacity duration-panel ease-panel ${isTitleVisible ? 'opacity-0' : 'opacity-100'}`}
      >
        {label}
      </span>
    </nav>
  );
}

interface TitleBarActionsProps {
  isReadingMode: boolean;
  onToggleReadingMode: () => void;
}

/** View-level toggles for the content column (moved up from the status bar). */
export function TitleBarActions({ isReadingMode, onToggleReadingMode }: TitleBarActionsProps) {
  const themeId = useSettingsStore((state) => state.themeId);
  const setTheme = useSettingsStore((state) => state.setTheme);
  const isLight = themeId === 'light';
  const readingLabel = isReadingMode ? 'Reading mode — switch to writing' : 'Writing mode — switch to reading';
  const themeLabel = isLight ? 'Light mode — switch to dark' : 'Dark mode — switch to light';

  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={onToggleReadingMode} aria-label={readingLabel} title={readingLabel} className={ICON_BUTTON_CLASS}>
        {isReadingMode ? <BookOpen size={ICON_SIZE.md} /> : <PencilLine size={ICON_SIZE.md} />}
      </button>
      <button type="button" onClick={() => void setTheme(isLight ? 'dark' : 'light')} aria-label={themeLabel} title={themeLabel} className={ICON_BUTTON_CLASS}>
        {isLight ? <Sun size={ICON_SIZE.md} /> : <Moon size={ICON_SIZE.md} />}
      </button>
    </div>
  );
}
