import { type ReactNode, useRef, useState } from 'react';
import { ChatCircle, Plus, TerminalWindow, X } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { ResizeHandle } from '../layout/ResizeHandle';
import { PacketIconButton, SidebarPacket } from '../layout/SidebarPacket';
import { ContextMenu, type ContextMenuItem } from '../ui/ContextMenu';
import { TerminalPanel } from '../terminal/TerminalPanel';
import { loadFontSize, loadThemeId } from '../terminal/TerminalPane';
import { PresetIcon } from '../terminal/TerminalPresetBar';
import { isRiskyCommand, useTerminalPresets } from '../terminal/terminalPresets';
import { ChatView } from './ChatView';
import { NewChatHome } from './NewChatHome';
import { PastChatView } from './PastChatView';
import { closedLabel, type PastChat } from './pastChats';
import { agentProvider, conversationIdOf, processIdOf, useAgentSessions, type AgentMode, type AgentSession, type AgentStatus } from './agentSessions';

interface AgentsPaneProps {
  vaultRoot?: string;
  isMain?: boolean;
  /** The current workspace's color (null = none), for the start screen's logo. */
  workspaceColor?: string | null;
  /** Opens a vault file from a chat (sources, citations). */
  onOpenPath?: (relativePath: string) => void;
}

interface SessionRowProps {
  session: AgentSession;
  status: AgentStatus;
  isActive: boolean;
  onSelect: () => void;
  onClose: () => void;
}

/** Labels are `preset · topic`; the topic is what tells sessions apart. */
function topicOf(label: string): string {
  const separator = label.indexOf(' · ');
  return separator === -1 ? label : label.slice(separator + 3);
}

/** The row's leading mark: live state when there is one, else the preset's icon. */
function StatusMark({ session, status }: { session: AgentSession; status: AgentStatus }) {
  if (status === 'working' && !session.hasExited) {
    return (
      <span className="working-dots flex items-end gap-[3px]" aria-label="working">
        <span />
        <span />
        <span />
      </span>
    );
  }
  if (status === 'waiting') return <span className="size-2 animate-pulse rounded-full bg-[var(--agent-accent,var(--accent-link))]" aria-label="needs you" />;
  if (status === 'unread') return <span className="size-1.5 rounded-full bg-[var(--agent-accent,var(--fg-prominent))]" aria-label="new reply" />;
  return (
    <span className={session.hasExited ? 'opacity-40' : ''}>
      <PresetIcon command={session.baseCommand} />
    </span>
  );
}

interface ArmedXButtonProps {
  label: string;
  /** Classes for the idle X (hover reveal); dropped while armed so the red X stays visible. */
  idleClassName: string;
  onConfirm: () => void;
}

/** Two-click X: the first click arms it (red, "really?"), the second acts. Leaving or blurring disarms. */
function ArmedXButton({ label, idleClassName, onConfirm }: ArmedXButtonProps) {
  const [isArmed, setIsArmed] = useState(false);
  return (
    <button
      type="button"
      aria-label={isArmed ? `Really ${label.toLowerCase()}?` : label}
      title={label}
      onClick={() => (isArmed ? onConfirm() : setIsArmed(true))}
      onMouseLeave={() => setIsArmed(false)}
      onBlur={() => setIsArmed(false)}
      className={`flex shrink-0 items-center gap-1 ${isArmed ? 'text-red-400' : idleClassName}`}
    >
      {isArmed && <span style={{ fontSize: 'var(--font-size-xs)' }}>really?</span>}
      <X size={ICON_SIZE.sm} />
    </button>
  );
}

function SessionRow({ session, status, isActive, onSelect, onClose }: SessionRowProps) {
  const isUnread = status === 'unread';
  return (
    <div
      data-agent-provider={agentProvider(session.baseCommand)}
      className={`group/session flex items-center gap-2 rounded-row px-1.5 py-1 transition-colors duration-panel ease-panel ${
        isActive ? 'bg-bg-packet-active text-fg-prominent' : 'text-fg-muted hover:bg-[color-mix(in_srgb,var(--color-packet-active-bg)_50%,transparent)] hover:text-fg-prominent'
      }`}
      style={{ fontSize: 'var(--font-size-sm)' }}
    >
      <button
        type="button"
        onClick={onSelect}
        title={`${session.label}\n${session.baseCommand}${session.hasExited ? '\n(exited)' : ''}`}
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
      >
        <span className="flex w-[18px] shrink-0 items-center justify-center">
          <StatusMark session={session} status={status} />
        </span>
        <span className={`truncate ${session.hasExited ? 'text-fg-faint' : ''} ${isUnread ? 'font-semibold text-fg-prominent' : ''}`}>
          {topicOf(session.label)}
        </span>
      </button>
      <ArmedXButton
        label={session.hasExited ? 'Close session' : 'End session'}
        idleClassName="text-fg-faint opacity-0 transition-opacity hover:text-fg-prominent group-hover/session:opacity-100"
        onConfirm={onClose}
      />
    </div>
  );
}

interface ListSectionProps {
  label: string;
  count: number;
  emptyText: string;
  children: ReactNode;
}

/** A headed group in the chat list; stays visible when empty. */
function ListSection({ label, count, emptyText, children }: ListSectionProps) {
  const smallStyle = { fontSize: 'var(--font-size-xs)' };
  return (
    <section aria-label={`${label} chats`} className="flex flex-col gap-0.5 [&+&]:mt-2">
      <h3 className="px-1.5 py-0.5 font-mono font-normal text-fg-faint" style={smallStyle}>
        {label}{count > 0 && ` · ${count}`}
      </h3>
      {count > 0 ? children : <p className="px-1.5 text-fg-faint opacity-60" style={smallStyle}>{emptyText}</p>}
    </section>
  );
}

interface PastRowProps {
  chat: PastChat<AgentSession>;
  isActive: boolean;
  onView: () => void;
  onForget: () => void;
}

/** A closed chat: opening it shows the transcript; nothing runs until "Resume this thread". */
function PastRow({ chat, isActive, onView, onForget }: PastRowProps) {
  return (
    <div
      data-agent-provider={agentProvider(chat.baseCommand)}
      className={`group/session flex items-center gap-2 rounded-row px-1.5 py-1 transition-colors duration-panel ease-panel ${
        isActive ? 'bg-bg-packet-active text-fg-prominent' : 'text-fg-faint hover:bg-[color-mix(in_srgb,var(--color-packet-active-bg)_50%,transparent)] hover:text-fg-prominent'
      }`}
      style={{ fontSize: 'var(--font-size-sm)' }}
    >
      <button type="button" onClick={onView} title={chat.label} className="flex min-w-0 flex-1 items-center gap-2 text-left">
        <span className="flex w-[18px] shrink-0 items-center justify-center opacity-40">
          <PresetIcon command={chat.baseCommand} />
        </span>
        <span className="truncate">{topicOf(chat.label)}</span>
        <span className="ml-auto shrink-0 font-mono text-fg-faint group-hover/session:hidden" style={{ fontSize: 'var(--font-size-xs)' }}>
          {closedLabel(chat.closedAt)}
        </span>
      </button>
      <ArmedXButton
        label="Delete chat"
        idleClassName="hidden text-fg-faint hover:text-fg-prominent group-hover/session:flex"
        onConfirm={onForget}
      />
    </div>
  );
}

const RAIL_WIDTH_KEY = 'auxin.agentRailWidth';
const RAIL_WIDTH_VAR = '--width-agent-rail';

// Restore the dragged rail width once at load; the CSS var is the live value.
const savedRailWidth = Number(localStorage.getItem(RAIL_WIDTH_KEY));
if (savedRailWidth > 0) document.documentElement.style.setProperty(RAIL_WIDTH_VAR, `${savedRailWidth}px`);

const MODES: ReadonlyArray<{ mode: AgentMode; Icon: typeof ChatCircle }> = [
  { mode: 'chat', Icon: ChatCircle },
  { mode: 'terminal', Icon: TerminalWindow },
];

/** Chat ↔ terminal for an agent session — restarts the same conversation in the other view. */
function ModeToggle({ mode, onChange }: { mode: AgentMode; onChange: (mode: AgentMode) => void }) {
  return (
    <div className="flex border border-border">
      {MODES.map(({ mode: option, Icon }) => (
        <button
          key={option}
          type="button"
          title={`Show as ${option}`}
          aria-pressed={option === mode}
          onClick={() => onChange(option)}
          className={`flex h-5 w-6 items-center justify-center transition-colors duration-panel ease-panel ${
            option === mode ? 'bg-border-subtle text-fg-prominent' : 'text-fg-faint hover:text-fg-prominent'
          }`}
        >
          <Icon size={ICON_SIZE.sm} weight={option === mode ? 'fill' : 'regular'} />
        </button>
      ))}
    </div>
  );
}

/** The Agents right-panel layer: a list of agent sessions, each its own pty,
 *  and the selected one's terminal below. Every session's terminal stays
 *  mounted (hidden) so scrollback survives switching — see `TerminalPanel`. */
export function AgentsPane({ vaultRoot, onOpenPath, isMain = false, workspaceColor = null }: AgentsPaneProps) {
  const { sessions, activeId, statuses, start, select, showNewChat, switchMode, close, markExited, pastChats, viewedPastId, viewPast, resumePast, forgetPast } = useAgentSessions();
  const viewedPast = pastChats.find((chat) => chat.id === viewedPastId) ?? null;
  const activeSession = viewedPast ? null : (sessions.find((session) => session.id === activeId) ?? null);
  const presets = useTerminalPresets((state) => state.presets);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const newButtonRef = useRef<HTMLSpanElement>(null);
  // Read once: the Terminal layer owns these settings.
  const [fontSize] = useState(loadFontSize);
  const [themeId] = useState(loadThemeId);

  const menuItems: ContextMenuItem[] = presets.map((preset) => ({
    label: preset.label,
    icon: <PresetIcon command={preset.command} />,
    isRisky: isRiskyCommand(preset.command),
    onSelect: () => start(preset.command, preset.label, undefined, !isMain),
  }));

  const emptyNote = (
    <NewChatHome vaultRoot={vaultRoot} workspaceColor={workspaceColor} onStart={(command, label, text) => start(command, label, text, !isMain)} />
  );
  const pastRows = pastChats.map((chat) => (
    <PastRow
      key={chat.id}
      chat={chat}
      isActive={chat.id === viewedPastId}
      onView={() => viewPast(chat.id)}
      onForget={() => forgetPast(chat.id)}
    />
  ));
  const pastView = viewedPast && (
    // Keyed by id: switching between past chats loads the other transcript.
    <PastChatView key={viewedPast.id} chat={viewedPast} onResume={() => resumePast(viewedPast.id)} onOpenPath={onOpenPath} />
  );
  const sessionRows = sessions.map((session) => (
    <SessionRow
      key={session.id}
      session={session}
      status={statuses[session.id] ?? 'idle'}
      isActive={!viewedPast && session.id === activeId}
      onSelect={() => select(session.id)}
      onClose={() => close(session.id)}
    />
  ));
  // Always shown, both headed, so past chats are one click away.
  const isNewChatShown = !activeSession && !viewedPast;
  const chatList = (
    <>
      <button
        type="button"
        onClick={showNewChat}
        aria-current={isNewChatShown ? 'page' : undefined}
        className={`mb-1 flex items-center gap-2 rounded-row px-2 py-1 transition-colors duration-panel ease-panel ${
          isNewChatShown ? 'bg-bg-packet-active text-fg-prominent' : 'text-fg-muted hover:bg-[color-mix(in_srgb,var(--color-packet-active-bg)_50%,transparent)] hover:text-fg-prominent'
        }`}
        style={{ fontSize: 'var(--font-size-sm)' }}
      >
        <Plus size={ICON_SIZE.sm} />
        new chat
      </button>
      <ListSection label="active" count={sessions.length} emptyText="none running">{sessionRows}</ListSection>
      <ListSection label="past" count={pastChats.length} emptyText="closed chats show here">{pastRows}</ListSection>
    </>
  );
  const sessionViews = sessions.map((session) => (
    // Keyed by run: a mode switch mounts a fresh view (and process) for the new run.
    <div key={processIdOf(session)} className={!viewedPast && session.id === activeId ? `flex min-h-0 flex-1 flex-col ${session.mode === 'terminal' ? 'agent-content-column' : ''}` : 'hidden'}>
      {session.mode === 'chat' ? (
        <ChatView session={session} vaultRoot={vaultRoot} onExit={() => markExited(session.id)} onOpenPath={onOpenPath} />
      ) : (
        <TerminalPanel
          sessionId={processIdOf(session)}
          command={session.runCommand}
          vaultRoot={vaultRoot}
          fontSize={fontSize}
          themeId={themeId}
          onExit={() => markExited(session.id)}
        />
      )}
    </div>
  ));

  return (
    <SidebarPacket
      title="Agents"
      isFill
      isTransparent={isMain}
      className={isMain ? 'main-agent-pane' : undefined}
      actions={
        <div className="flex items-center gap-2">
          {activeSession && conversationIdOf(activeSession) && (
            <ModeToggle mode={activeSession.mode} onChange={(mode) => void switchMode(activeSession.id, mode)} />
          )}
          <span ref={newButtonRef} className="flex">
            <PacketIconButton
              title="New agent session"
              onClick={() => {
                const rect = newButtonRef.current?.getBoundingClientRect();
                if (rect) setMenu({ x: rect.left, y: rect.bottom });
              }}
            >
              <Plus size={ICON_SIZE.sm} />
            </PacketIconButton>
          </span>
        </div>
      }
    >
      {/* One tree for both layouts (the wrappers collapse with `contents` in the sidebar): a different
          tree would remount every ChatView when the pane moves, restarting its process and resending its prompt. */}
      <div className={isMain ? 'flex min-h-0 flex-1' : 'contents'}>
        {/* Full view: sessions in a rail on the left, the chat at reading width beside it. */}
        <div className={isMain ? 'relative flex shrink-0 border-r border-border-subtle' : 'contents'} style={isMain ? { width: `var(${RAIL_WIDTH_VAR})` } : undefined}>
          <nav
            aria-label="Agent sessions"
            className={isMain
              ? 'sidebar-scroll flex min-w-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-1'
              : 'sidebar-scroll mb-2 flex max-h-48 shrink-0 flex-col gap-0.5 overflow-y-auto border-b border-border-subtle pb-2'}
          >
            {chatList}
          </nav>
          {isMain && <ResizeHandle side="left" cssVar={RAIL_WIDTH_VAR} onResizeEnd={(width) => localStorage.setItem(RAIL_WIDTH_KEY, String(width))} />}
        </div>
        <div className={isMain ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'contents'}>
          {isNewChatShown && emptyNote}
          {sessionViews}
          {pastView}
        </div>
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />}
    </SidebarPacket>
  );
}
