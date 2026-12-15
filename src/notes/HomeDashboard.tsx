import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { getDb } from '../db/client';
import { getRecentNotesRich, type RecentNoteEntry } from '../db/queries/dashboard';
import { useVaultStore } from '../vault/vaultStore';
import { useSettingsStore } from '../app/settings/settingsStore';
import { flyCardToTab } from '../layout/flyToTab';
import { workspaceTint } from '../layout/workspaces';
import { usePanelLayoutStore } from '../layout/panelLayoutStore';
import { useSmoothWheelScroll } from '../layout/useSmoothWheelScroll';
import { listPdfSummaries } from '../pdf/pdfEngine';
import { notePathForPdf } from '../pdf/pdfFiles';
import { fillGreeting, randomGreeting } from './home/greetings';
import { ContinueCard } from './home/ContinueCard';
import { NowSection } from './home/NowSection';
import { RecentGrid } from './home/RecentGrid';
import { SectionLabel } from './home/SectionLabel';
import { TodaySection } from './home/TodaySection';
import { WeatherChip } from './home/WeatherChip';
import { BADGES } from '../badges/badges';

/** Zoom for the 88×31 buttons on the dashboard. */
const BADGE_SCALE = 2;

/** "Pick up where you left off": two lead notes, then a grid of notes, canvases and PDFs. */
const LEAD_NOTES_COUNT = 2;
const RECENT_GRID_COUNT = 4;
/** Notes fetched before dropping the ones fused to a PDF (those are reached
 *  through the PDF), so enough remain to fill the grid. */
const RECENT_NOTES_FETCH_LIMIT = 40;

interface HomeDashboardProps {
  vaultRoot: string;
  onSelect: (path: string) => void;
  onNewNote: () => void;
  onNewCanvas: () => void;
  onImportPdf: () => void;
  onOpenPlanner: () => void;
  onOpenHealth: () => void;
  workspaceNames: string[];
  currentWorkspace: string;
  workspaceColors: Record<string, string | null>;
  onSwitchWorkspace: (name: string) => void;
}

interface HeaderActionProps {
  children: ReactNode;
  onClick: () => void;
  /** Tints the label with the PDF red. */
  isRed?: boolean;
}

/** A bracketed text button, matching the app's other `[...]` labels. */
function HeaderAction({ children, onClick, isRed = false }: HeaderActionProps) {
  const tone = isRed ? 'text-accent-link-broken hover:brightness-125' : 'text-fg-faint hover:text-fg-prominent';
  return (
    <button type="button" onClick={onClick} className={`transition-colors duration-panel ease-panel ${tone}`}>
      [{children}]
    </button>
  );
}

interface WorkspaceSwitcherProps {
  names: string[];
  current: string;
  colors: Record<string, string | null>;
  onSwitch: (name: string) => void;
}

function WorkspaceSwitcher({ names, current, colors, onSwitch }: WorkspaceSwitcherProps) {
  if (names.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {names.map((name) => (
        <button
          key={name}
          type="button"
          onClick={() => onSwitch(name)}
          className={`rounded-row border px-2 py-0.5 transition-colors duration-panel ease-panel hover:border-border hover:bg-border-subtle hover:text-fg-prominent ${
            name === current ? 'border-border bg-border-subtle text-fg-prominent' : 'border-border-subtle text-fg-muted'
          }`}
          style={{ fontSize: 'var(--font-size-xs)', background: workspaceTint(colors[name], name === current ? 45 : 28) }}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

/** Most recent notes/canvases (minus PDF-fused notes) and PDFs, newest first. */
async function loadRecent(vaultRoot: string): Promise<{ notes: RecentNoteEntry[]; pdfs: RecentNoteEntry[] }> {
  const db = await getDb(vaultRoot);
  const [noteRows, pdfs] = await Promise.all([getRecentNotesRich(db, RECENT_NOTES_FETCH_LIMIT), listPdfSummaries(vaultRoot)]);
  const fusedNotePaths = new Set(pdfs.map((pdf) => notePathForPdf(pdf.path)));
  return {
    notes: noteRows.filter((note) => !fusedNotePaths.has(note.path)),
    pdfs: pdfs.map((pdf) => ({
      id: pdf.id, path: pdf.path, title: pdf.title, modified: pdf.modified, tags: [], excerpt: '',
      isHub: false, isCanvas: false, isPdf: true, sizeBytes: pdf.sizeBytes,
    })),
  };
}

/**
 * The HOME tab: a daily briefing for the whole suite. Header (date, weather,
 * greeting, creators), then Now (planner) beside Today (dial, habits, sleep),
 * then "pick up where you left off" across notes, canvases and PDFs.
 * Distinct from HubView, which is a folder-scoped notes dashboard.
 */
export function HomeDashboard({
  vaultRoot,
  onSelect,
  onNewNote,
  onNewCanvas,
  onImportPdf,
  onOpenPlanner,
  onOpenHealth,
  workspaceNames,
  currentWorkspace,
  workspaceColors,
  onSwitchWorkspace,
}: HomeDashboardProps) {
  // Re-rolled each time the dashboard mounts, i.e. every time Home is shown anew.
  const [greeting] = useState(randomGreeting);
  const [recentNotes, setRecentNotes] = useState<RecentNoteEntry[]>([]);
  const [recentPdfs, setRecentPdfs] = useState<RecentNoteEntry[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const syncVersion = useVaultStore((state) => state.syncVersion);
  const userName = useSettingsStore((state) => state.userName);
  // Extra side margin grows as sidepanes close: 0 / 1 / 2 closed → +0 / +24 / +48px.
  const closedPaneCount = usePanelLayoutStore(
    (state) => Number(!state.isLeftSidebarOpen) + Number(!state.isRightSidebarOpen),
  );
  const sideExtra = `${closedPaneCount * 24}px`;
  const scrollRef = useRef<HTMLDivElement>(null);
  useSmoothWheelScroll(scrollRef);

  /** Opens a note and flies the clicked card into its sidebar tab —
   *  the animation must start first, while `source` still exists. */
  function openNote(path: string, source: Element) {
    flyCardToTab(source, `${vaultRoot}/${path}`);
    onSelect(path);
  }

  useEffect(() => {
    let cancelled = false;
    loadRecent(vaultRoot)
      .then(({ notes, pdfs }) => {
        if (cancelled) return;
        setRecentNotes(notes);
        setRecentPdfs(pdfs);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
    };
  }, [vaultRoot, syncVersion]);

  const leadNotes = recentNotes.slice(0, LEAD_NOTES_COUNT);
  const gridItems = [...recentNotes.slice(LEAD_NOTES_COUNT), ...recentPdfs]
    .sort((a, b) => b.modified.localeCompare(a.modified))
    .slice(0, RECENT_GRID_COUNT);
  const dateLabel = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div
      ref={scrollRef}
      className="no-scrollbar mx-auto flex h-full flex-col gap-10 overflow-y-auto"
      style={{
        maxWidth: 'var(--width-dashboard-max)',
        transition: 'var(--transition-content-width)',
        padding: 'var(--space-content-lg)',
        paddingTop: 'calc(var(--space-content-lg) + 1rem)',
        paddingLeft: `calc(var(--space-content-lg) + ${sideExtra})`,
        paddingRight: `calc(var(--space-content-lg) + ${sideExtra})`,
      }}
    >
      <header className="flex flex-col gap-3">
        <WorkspaceSwitcher names={workspaceNames} current={currentWorkspace} colors={workspaceColors} onSwitch={onSwitchWorkspace} />
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1" style={{ fontSize: 'var(--font-size-sm)' }}>
          <span className="text-fg-muted">{dateLabel}</span>
          <WeatherChip />
        </div>
        {userName && (
          <h1 className="text-fg-prominent" style={{ fontSize: '2.4em', fontWeight: 700 }}>
            {fillGreeting(greeting, userName)}
          </h1>
        )}
        <div className="flex gap-3" style={{ fontSize: 'var(--font-size-sm)' }}>
          <HeaderAction onClick={onNewNote}>New note</HeaderAction>
          <HeaderAction onClick={onNewCanvas}>New canvas</HeaderAction>
          <HeaderAction onClick={onImportPdf} isRed>Import PDF</HeaderAction>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-x-10 gap-y-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <NowSection onOpenPlanner={onOpenPlanner} />
        <TodaySection onOpenHealth={onOpenHealth} />
      </div>

      <section className="flex flex-col gap-3 pb-6">
        <SectionLabel label="Pick up where you left off" />
        {loadError && (
          <span className="text-accent-link-broken" style={{ fontSize: 'var(--font-size-sm)' }}>
            couldn’t load recent notes: {loadError}
          </span>
        )}
        {!loadError && leadNotes.length === 0 && gridItems.length === 0 && (
          <span className="text-fg-faint" style={{ fontSize: 'var(--font-size-sm)' }}>nothing yet</span>
        )}
        {leadNotes.length > 0 && (
          <div className="grid grid-cols-1 gap-2 min-[560px]:grid-cols-2">
            {leadNotes.map((note) => (
              <ContinueCard key={note.path} note={note} onSelect={openNote} />
            ))}
          </div>
        )}
        {gridItems.length > 0 && <RecentGrid notes={gridItems} onSelect={openNote} />}
      </section>

      <section className="flex flex-col gap-3 pb-6">
        <SectionLabel label="Webring" />
        <div className="flex flex-wrap gap-3">
          {BADGES.map((Badge, index) => <Badge key={index} scale={BADGE_SCALE} />)}
        </div>
      </section>
    </div>
  );
}
