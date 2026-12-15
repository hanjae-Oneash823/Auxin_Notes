import { useState, type MouseEvent, type ReactNode } from 'react';
import { GearSix, SidebarSimple } from '@phosphor-icons/react';
import { platform } from '@tauri-apps/plugin-os';
import { ICON_SIZE } from '../design/icons';
import { SettingsPanel } from '../app/settings/SettingsPanel';
import { BrandGlyph } from './BrandGlyph';
import { AgentStatusMark, useAgentMarkWidth } from './AgentStatusMark';
import { WorkspaceMenu } from './WorkspaceMenu';
import { workspaceLogoTint } from './workspaces';
import { SIDEBAR_TOGGLE_EASING, SIDEBAR_TOGGLE_MS, usePanelLayoutStore, type SidebarSide } from './panelLayoutStore';

/** Left inset clearing the macOS traffic lights. */
const TRAFFIC_LIGHTS_INSET_PX = 78;
/** Cluster width while the left sidebar is hidden: just enough for the
 *  inset + logo + the two buttons, so the buttons sit right after the logo
 *  instead of floating over the content at the old sidebar edge. */
const COLLAPSED_CLUSTER_WIDTH_PX = 176;

/** The collapsed cluster's width, grown by the agent mark while it shows. */
function useCollapsedClusterWidth(): number {
  return COLLAPSED_CLUSTER_WIDTH_PX + useAgentMarkWidth();
}

const CHROME_BUTTON_CLASS =
  'pointer-events-auto flex h-6 w-6 items-center justify-center rounded-row transition-colors duration-panel ease-panel hover:bg-border-subtle hover:text-fg-prominent';

/** Height of the strip reserved at the top of each sidebar for the macOS
 *  traffic lights and the floating toggles (Tailwind `h-9` / `pt-9`). */
export const CHROME_STRIP_CLASS = 'h-9';

/** True where the window uses an overlay title bar (macOS — see
 *  src-tauri/src/lib.rs) and therefore has no header of its own: content
 *  runs to the top edge and this file's floating controls stand in for it.
 *  Other platforms keep their native title bar and need none of this. */
export function hasWindowChrome(): boolean {
  return platform() === 'macos';
}

/** Sidebar glyph for the given side. Phosphor's `mirrored` prop is not used:
 *  it sets a `transform` attribute on the root <svg>, which WebKit ignores,
 *  so the right-hand icon rendered un-flipped. A CSS transform works. */
export function SidebarSideIcon({ side, size = 16 }: { side: SidebarSide; size?: number }) {
  return <SidebarSimple size={size} style={side === 'right' ? { transform: 'scaleX(-1)' } : undefined} />;
}

interface PanelToggleProps {
  side: SidebarSide;
}

function PanelToggle({ side }: PanelToggleProps) {
  const isOpen = usePanelLayoutStore((state) => (side === 'left' ? state.isLeftSidebarOpen : state.isRightSidebarOpen));
  const toggleSidebar = usePanelLayoutStore((state) => state.toggleSidebar);
  const label = `${isOpen ? 'Hide' : 'Show'} ${side === 'left' ? 'sidebar' : 'right panel'}`;

  return (
    <button
      type="button"
      data-tauri-drag-region="false"
      onClick={() => toggleSidebar(side)}
      aria-label={label}
      title={label}
      className={`${CHROME_BUTTON_CLASS} ${isOpen ? 'text-fg-faint' : 'text-fg-muted'}`}
    >
      <SidebarSideIcon side={side} />
    </button>
  );
}

function SettingsButton() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        data-tauri-drag-region="false"
        onClick={() => setIsOpen((open) => !open)}
        aria-label="Settings"
        aria-expanded={isOpen}
        title="Settings"
        className={`${CHROME_BUTTON_CLASS} ${isOpen ? 'text-fg-prominent' : 'text-fg-faint'}`}
      >
        <GearSix size={ICON_SIZE.lg} />
      </button>
      {isOpen && (
        <div className="pointer-events-auto absolute right-0 top-full z-50 mt-1">
          <SettingsPanel />
        </div>
      )}
    </div>
  );
}

/** Gap between the logo and the workspace menu that drops below it. */
const WORKSPACE_MENU_GAP_PX = 6;

export interface WorkspacePickerProps {
  names: string[];
  current: string;
  colors: Record<string, string | null>;
  onSelect: (name: string) => void;
}

/** Mycelium mark, tinted via CSS mask so it follows `--fg-full` in both
 *  themes (white on dark) rather than shipping a pre-colored PNG. Takes the
 *  current workspace's color, and opens a menu of workspaces on click. */
function BrandMark({ names, current, colors, onSelect }: WorkspacePickerProps) {
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const color = workspaceLogoTint(colors[current] ?? null);

  function openMenu(event: MouseEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    setMenuAt((open) => (open ? null : { x: rect.left, y: rect.bottom + WORKSPACE_MENU_GAP_PX }));
  }

  return (
    <>
      <button
        type="button"
        aria-label="switch workspace"
        aria-haspopup="menu"
        aria-expanded={menuAt !== null}
        onClick={openMenu}
        // Keeps the menu's outside-click listener from closing it first, so a click here toggles.
        onPointerDown={(event) => event.stopPropagation()}
        className="group pointer-events-auto flex shrink-0 items-center"
      >
        {/* A workspace color overrides the grey and its hover lift; it spins on a workspace change. */}
        <BrandGlyph color={color} hoverColor={color} spinKey={current} className="h-[15px] w-5" />
      </button>
      <AgentStatusMark />
      <WorkspaceMenu
        anchor={menuAt}
        names={names}
        current={current}
        colors={colors}
        onSelect={onSelect}
        onClose={() => setMenuAt(null)}
      />
    </>
  );
}

/** Room the right-panel toggle takes in the strip's corner while that panel is hidden. */
const RIGHT_TOGGLE_INSET_PX = 48;
const STRIP_EDGE_PADDING_PX = 12;

interface ContentChromeStripProps {
  left: ReactNode;
  right: ReactNode;
}

/** Permanent top bar of the content column, level with the sidebar's own
 *  reserved strip, so content below never shifts when a panel toggles. On
 *  macOS it is also the window-drag region and insets its content around
 *  whichever floating controls (WindowChrome) land on it while a sidebar is
 *  hidden. */
export function ContentChromeStrip({ left, right }: ContentChromeStripProps) {
  const isLeftOpen = usePanelLayoutStore((state) => state.isLeftSidebarOpen);
  const isRightOpen = usePanelLayoutStore((state) => state.isRightSidebarOpen);
  const hasChrome = hasWindowChrome();
  const collapsedClusterWidth = useCollapsedClusterWidth();

  return (
    <div
      data-tauri-drag-region={hasChrome || undefined}
      className={`flex shrink-0 items-center gap-3 bg-bg-titlebar shadow-[inset_0_-1px_0_var(--border-default)] ${CHROME_STRIP_CLASS}`}
      style={{
        paddingLeft: hasChrome && !isLeftOpen ? collapsedClusterWidth : STRIP_EDGE_PADDING_PX,
        paddingRight: hasChrome && !isRightOpen ? RIGHT_TOGGLE_INSET_PX : STRIP_EDGE_PADDING_PX,
        transition: `padding ${SIDEBAR_TOGGLE_MS}ms ${SIDEBAR_TOGGLE_EASING}`,
      }}
    >
      {/* Tauri only drags when the pressed element itself carries the attribute. */}
      <div data-tauri-drag-region={hasChrome || undefined} className="min-w-0 flex-1">
        {left}
      </div>
      <div className="shrink-0">{right}</div>
    </div>
  );
}

/** Floating window controls for macOS, where there is no header bar: the
 *  Mycelium mark beside the traffic lights, settings + left-panel toggle
 *  pinned to the left sidebar's right edge (tracking resize and show/hide), the
 *  right-panel toggle in the opposite corner, and a thin drag strip along the
 *  top edge. Fixed to the window (not to a panel) so the toggles stay
 *  reachable while a panel is hidden. The wrapper layers ignore pointer
 *  events; only the buttons opt back in, so everything else under them —
 *  including each sidebar's own drag strip — still receives the mouse. */
interface WindowChromeProps {
  /** Drives the brand mark's color and its workspace menu. */
  workspacePicker: WorkspacePickerProps;
}

export function WindowChrome({ workspacePicker }: WindowChromeProps) {
  const isRightOpen = usePanelLayoutStore((state) => state.isRightSidebarOpen);
  const isLeftOpen = usePanelLayoutStore((state) => state.isLeftSidebarOpen);
  const isToggling = usePanelLayoutStore((state) => state.isToggling);
  const isLeftPeeking = usePanelLayoutStore((state) => state.isLeftPeeking);
  const collapsedClusterWidth = useCollapsedClusterWidth();
  if (!hasWindowChrome()) return null;
  const isLeftShown = isLeftOpen || isLeftPeeking;

  return (
    <>
      <div data-tauri-drag-region className="fixed inset-x-0 top-0 z-30 h-2.5" />
      <div
        className={`pointer-events-none fixed left-0 top-0 z-40 flex ${CHROME_STRIP_CLASS} items-center gap-3 pr-2`}
        style={{
          paddingLeft: TRAFFIC_LIGHTS_INSET_PX,
          width: isLeftShown ? 'var(--width-sidebar-left)' : collapsedClusterWidth,
          // Only animate during show/hide and peeks (sidebar hidden), matching Sidebar.tsx —
          // a live resize drag writes the width var directly and must not lag.
          transition: isToggling || !isLeftOpen ? `width ${SIDEBAR_TOGGLE_MS}ms ${SIDEBAR_TOGGLE_EASING}` : 'none',
        }}
      >
        <BrandMark {...workspacePicker} />
        <div className="ml-auto flex items-center gap-1">
          <SettingsButton />
          <PanelToggle side="left" />
        </div>
      </div>
      {/* While the right panel is open its own icon bar carries the toggle;
          this one only exists so a hidden panel can be brought back. */}
      {!isRightOpen && (
        <div className={`pointer-events-none fixed right-0 top-0 z-40 flex ${CHROME_STRIP_CLASS} items-center pr-3`}>
          <PanelToggle side="right" />
        </div>
      )}
    </>
  );
}
