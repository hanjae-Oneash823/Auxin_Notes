import { CirclesThree, FilePdf, Flask, Heartbeat, House, Note, Robot } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { useStickyStore } from '../sticky/stickyStore';
import { NavRow } from './NavRow';
import { SidebarPacket } from './SidebarPacket';

const HEALTH_PINK = '#ec4899';
/** Sticky board is hidden for now; flip to bring its nav button back. */
const IS_STICKY_BOARD_VISIBLE = false;

interface SidebarNavProps {
  isHomeActive: boolean;
  onSelectHome: () => void;
  isHealthActive: boolean;
  onToggleHealth: () => void;
  isLabActive: boolean;
  onToggleLab: () => void;
  isStickyMode: boolean;
  onToggleStickyMode: () => void;
  isBubbleMode: boolean;
  onToggleBubbleMode: () => void;
  isPdfsOpen: boolean;
  onTogglePdfs: () => void;
  pdfCount: number;
  isAgentActive: boolean;
  onSelectAgent: () => void;
}

/** Top packet of the left sidebar. Its rows toggle a dock below it, a
 *  full-content-area mode (sticky board). Search and tags now live in the right panel's layers. The
 *  2D/3D graph views are hidden from here for now (still reachable as
 *  content-area modes, just not from this nav — see isGraphMode/
 *  isGraph2DMode in App.tsx), not removed outright. */
export function SidebarNav({
  isHomeActive,
  onSelectHome,
  isHealthActive,
  onToggleHealth,
  isLabActive,
  onToggleLab,
  isStickyMode,
  onToggleStickyMode,
  isBubbleMode,
  onToggleBubbleMode,
  isPdfsOpen,
  onTogglePdfs,
  pdfCount,
  isAgentActive,
  onSelectAgent,
}: SidebarNavProps) {
  const stickyCount = useStickyStore((state) => state.notes.length);

  return (
    <SidebarPacket>
      <div className="grid grid-cols-3 gap-1.5">
        <NavRow label="Home" isActive={isHomeActive} onClick={onSelectHome}>
          <House size={ICON_SIZE.xl} className="text-yellow-400" />
        </NavRow>
        <NavRow label="Agent" isActive={isAgentActive} onClick={onSelectAgent}>
          <Robot size={ICON_SIZE.xl} className="text-accent-link" />
        </NavRow>
        <NavRow label="Health & habits (⌘H)" isActive={isHealthActive} onClick={onToggleHealth}>
          <Heartbeat size={ICON_SIZE.xl} style={{ color: HEALTH_PINK }} />
        </NavRow>
        <NavRow label="Bubble Navigator" isActive={isBubbleMode} onClick={onToggleBubbleMode}>
          <CirclesThree size={ICON_SIZE.xl} className="text-accent-tag" />
        </NavRow>
        <NavRow label="Imported PDFs" isActive={isPdfsOpen} onClick={onTogglePdfs} count={pdfCount}>
          <FilePdf size={ICON_SIZE.xl} className="text-accent-link-broken" />
        </NavRow>
        <NavRow label="Lab notebook" isActive={isLabActive} onClick={onToggleLab}>
          <Flask size={ICON_SIZE.xl} className="text-accent-lab" />
        </NavRow>
        {IS_STICKY_BOARD_VISIBLE && (
          <NavRow label="Sticky board" isActive={isStickyMode} onClick={onToggleStickyMode} count={stickyCount}>
            <Note size={ICON_SIZE.xl} />
          </NavRow>
        )}
      </div>
    </SidebarPacket>
  );
}
