import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { usePanelLayoutStore } from '../layout/panelLayoutStore';
import { shellQuote } from '../terminal/terminalAgentPrompt';
import { CHAT_INSTRUCTIONS } from './chatInstructions';
import { archiveChat, type PastChat } from './pastChats';

/** `terminal`: the agent's own TUI in a pty · `chat`: Auxin's chat view over stream-json. */
export type AgentMode = 'terminal' | 'chat';

/** Live state of a chat session, for the list: `waiting` = a prompt or question needs the user,
 *  `unread` = a turn finished while another session was selected. Not saved. */
export type AgentStatus = 'idle' | 'working' | 'waiting' | 'unread';

/** One agent in the Agents layer. Each (re)start is a new "run" with its own
 *  process id, so a mode switch never races the previous run's shutdown. */
export interface AgentSession {
  id: string;
  label: string;
  /** The preset's command, e.g. `claude --dangerously-skip-permissions`. */
  baseCommand: string;
  /** Sent with the first run only ("ask agent about this"). */
  initialPrompt: string | null;
  /** Claude Code's conversation id — set only for claude, which is what makes
   *  chat mode and switching views possible. */
  claudeSessionId: string | null;
  codexThreadId?: string;
  /** Antigravity's conversation id, learned from its first `init` event. */
  agyConversationId?: string;
  mode: AgentMode;
  run: number;
  /** This run continues a saved conversation (`--resume`). */
  isResume: boolean;
  /** The full command line this run executes. */
  runCommand: string;
  hasExited: boolean;
}

const CHAT_FLAGS =
  '-p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --permission-prompt-tool stdio';

export function isClaudeCommand(command: string): boolean {
  return /^claude(\s|$)/.test(command);
}

export const isCodexCommand = (command: string): boolean => /^codex(\s|$)/.test(command);

export const isAgyCommand = (command: string): boolean => /^agy(\s|$)/.test(command);

export type AgentProvider = 'claude' | 'codex' | 'agy';

export function agentProvider(command: string): AgentProvider | undefined {
  if (isClaudeCommand(command)) return 'claude';
  if (isCodexCommand(command)) return 'codex';
  if (isAgyCommand(command)) return 'agy';
}

/** The CLI's own id for this conversation, once it has one — what resuming needs. */
export function conversationIdOf(session: AgentSession): string | undefined {
  return session.claudeSessionId ?? session.codexThreadId ?? session.agyConversationId;
}

/** `-p=` goes last: agy's `-p` otherwise swallows the next flag as its prompt. */
const AGY_CHAT_FLAGS = '--input-format stream-json --output-format stream-json -p=';

export function codexPreset(command: string): { flags: string; bypass: boolean } {
  const flags = command.slice('codex'.length).trim();
  const bypass = flags === '--dangerously-bypass-approvals-and-sandbox';
  return { flags: bypass ? '' : flags, bypass };
}

/** The process id of a session's current run. */
export function processIdOf(session: AgentSession): string {
  return `${session.id}:${session.run}`;
}

export function buildRunCommand(session: AgentSession, mode: AgentMode, isResume: boolean): string {
  const { baseCommand, claudeSessionId, initialPrompt, run } = session;
  if (isCodexCommand(baseCommand)) {
    const { flags } = codexPreset(baseCommand);
    if (mode === 'chat') return ['codex', 'app-server', flags].filter(Boolean).join(' ');
    if (session.codexThreadId) return `${baseCommand} resume ${shellQuote(session.codexThreadId)}`;
  }
  if (isAgyCommand(baseCommand)) {
    const conversation = session.agyConversationId ? ` --conversation ${shellQuote(session.agyConversationId)}` : '';
    if (mode === 'chat') return `${baseCommand}${conversation} ${AGY_CHAT_FLAGS}`;
    const prompt = run === 0 && initialPrompt ? ` -i ${shellQuote(initialPrompt)}` : '';
    return `${baseCommand}${conversation}${prompt}`;
  }
  const idFlag = claudeSessionId ? ` ${isResume ? '--resume' : '--session-id'} ${claudeSessionId}` : '';
  // Chat sends the prompt as its first message instead (see ChatView).
  if (mode === 'chat') return `${baseCommand} ${CHAT_FLAGS} --append-system-prompt ${shellQuote(CHAT_INSTRUCTIONS)}${idFlag}`;
  const prompt = run === 0 && initialPrompt ? ` ${shellQuote(initialPrompt)}` : '';
  return `${baseCommand}${idFlag}${prompt}`;
}

interface AgentSessionsState {
  sessions: AgentSession[];
  activeId: string | null;
  statuses: Record<string, AgentStatus>;
  /** Closed chats with a saved conversation, newest first. No process. */
  pastChats: PastChat<AgentSession>[];
  /** The past chat shown read-only instead of the active session, if any. */
  viewedPastId: string | null;
  /** Shows a past chat's transcript without starting it. */
  viewPast: (id: string) => void;
  /** Moves a past chat back to the active list and continues its conversation. */
  resumePast: (id: string) => void;
  /** Drops the record; the CLI's own transcript file stays. */
  forgetPast: (id: string) => void;
  /** Starts a session and shows the Agents layer. Claude and Codex open in chat. */
  start: (baseCommand: string, label: string, initialPrompt?: string, showSidebar?: boolean) => void;
  select: (id: string) => void;
  /** Deselects every chat, which shows the new-chat view; running sessions keep running. */
  showNewChat: () => void;
  /** Ends the current run and restarts the same conversation in `mode`. */
  switchMode: (id: string, mode: AgentMode) => Promise<void>;
  /** Kills the process (if still running) and moves the session to past chats. */
  close: (id: string) => void;
  rememberCodexThread: (id: string, run: number, threadId: string) => void;
  rememberAgyConversation: (id: string, run: number, conversationId: string) => void;
  markExited: (id: string) => void;
  /** Reported by ChatView; a finish while unselected becomes `unread`. */
  setStatus: (id: string, status: AgentStatus) => void;
}

function showAgentsLayer(): void {
  const layout = usePanelLayoutStore.getState();
  if (!layout.isRightSidebarOpen) layout.toggleSidebar('right');
  if (layout.activeRightLayer !== 'agents') layout.setRightLayer('agents');
}

function stopRun(session: AgentSession) {
  const id = processIdOf(session);
  const command = session.mode === 'chat' ? 'chat_close' : 'terminal_close';
  return invoke(command, { id }).catch((error: unknown) => console.error('[agents] stop failed', error));
}

const SESSION_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Restore saved conversations by UUID, which can also be passed to the CLI. */
function isRestorable(value: unknown): value is AgentSession {
  const session = value as AgentSession | null;
  if (typeof session?.id !== 'string' || typeof session.baseCommand !== 'string') return false;
  return SESSION_UUID.test(session.claudeSessionId ?? '') ||
    (isCodexCommand(session.baseCommand) && SESSION_UUID.test(session.codexThreadId ?? '')) ||
    (isAgyCommand(session.baseCommand) && SESSION_UUID.test(session.agyConversationId ?? ''));
}

/** After a reload: stop the saved run (the Rust side outlives a webview
 *  reload, so it may still be running) and resume the conversation in a new
 *  run. A conversation with nothing sent has no transcript — ChatView then
 *  starts it fresh instead. */
function resumeAfterReload(session: AgentSession): AgentSession {
  stopRun(session);
  const next: AgentSession = {
    ...session,
    run: session.run + 1,
    isResume: true,
    hasExited: false,
    initialPrompt: null,
  };
  return { ...next, runCommand: buildRunCommand(next, next.mode, true) };
}

/** Only a conversation the CLI saved can be shown or resumed later; an unsent chat has none. */
async function hasConversation(session: AgentSession): Promise<boolean> {
  if (session.claudeSessionId) {
    return (await invoke<string | null>('claude_transcript_read', { sessionUuid: session.claudeSessionId }).catch(() => null)) !== null;
  }
  return SESSION_UUID.test(session.codexThreadId ?? session.agyConversationId ?? '');
}

interface SavedSessions {
  sessions?: unknown[];
  activeId?: string | null;
  pastChats?: unknown[];
}

function isPastChat(value: unknown): value is PastChat<AgentSession> {
  return isRestorable(value) && typeof (value as { closedAt?: unknown }).closedAt === 'number';
}

export const useAgentSessions = create<AgentSessionsState>()(
  persist(
    (set, get) => {
      const update = (id: string, change: (session: AgentSession) => AgentSession) =>
        set({
          sessions: get().sessions.map((session) => (session.id === id ? change(session) : session)),
        });

      return {
        sessions: [],
        activeId: null,
        statuses: {},
        pastChats: [],
        viewedPastId: null,
        viewPast: (id) => set({ viewedPastId: id }),
        resumePast: (id) => {
          const past = get().pastChats.find((chat) => chat.id === id);
          if (!past) return;
          const { closedAt: _closedAt, ...session } = past;
          const next: AgentSession = { ...session, mode: 'chat', run: session.run + 1, isResume: true, hasExited: false, initialPrompt: null };
          set({
            sessions: [...get().sessions, { ...next, runCommand: buildRunCommand(next, 'chat', true) }],
            pastChats: get().pastChats.filter((chat) => chat.id !== id),
            activeId: id,
            viewedPastId: null,
          });
        },
        forgetPast: (id) =>
          set({
            pastChats: get().pastChats.filter((chat) => chat.id !== id),
            viewedPastId: get().viewedPastId === id ? null : get().viewedPastId,
          }),
        start: (baseCommand, label, initialPrompt, showSidebar = true) => {
          const isClaude = isClaudeCommand(baseCommand);
          const draft: AgentSession = {
            id: `agent-${crypto.randomUUID()}`,
            label,
            baseCommand,
            initialPrompt: initialPrompt ?? null,
            claudeSessionId: isClaude ? crypto.randomUUID() : null,
            mode: agentProvider(baseCommand) ? 'chat' : 'terminal',
            run: 0,
            isResume: false,
            runCommand: '',
            hasExited: false,
          };
          const session = {
            ...draft,
            runCommand: buildRunCommand(draft, draft.mode, false),
          };
          set({ sessions: [...get().sessions, session], activeId: session.id, viewedPastId: null });
          if (showSidebar) showAgentsLayer();
        },
        showNewChat: () => set({ activeId: null, viewedPastId: null }),
        select: (id) =>
          set({
            activeId: id,
            viewedPastId: null,
            statuses: get().statuses[id] === 'unread' ? { ...get().statuses, [id]: 'idle' } : get().statuses,
          }),
        switchMode: async (id, mode) => {
          const session = get().sessions.find((candidate) => candidate.id === id);
          if (!session || !conversationIdOf(session) || session.mode === mode) return;
          await stopRun(session);
          // Nothing sent yet means no saved conversation, so start it fresh.
          const isResume = session.claudeSessionId
            ? (await invoke<string | null>('claude_transcript_read', { sessionUuid: session.claudeSessionId }).catch(() => null)) !== null
            : true;
          const state = get();
          const current = state.sessions.find((candidate) => candidate.id === id);
          if (!current || current.run !== session.run) return;
          const next = { ...current, mode, run: current.run + 1, isResume, hasExited: false };
          set({
            sessions: state.sessions.map((candidate) =>
              candidate.id === id ? { ...next, runCommand: buildRunCommand(next, mode, isResume) } : candidate,
            ),
            statuses: { ...state.statuses, [id]: 'idle' },
          });
        },
        close: (id) => {
          const session = get().sessions.find((candidate) => candidate.id === id);
          if (session) {
            stopRun(session);
            void hasConversation(session).then((isSaved) => {
              if (isSaved) set({ pastChats: archiveChat(get().pastChats, session, Date.now()) });
            });
          }
          const sessions = get().sessions.filter((candidate) => candidate.id !== id);
          const activeId = get().activeId === id ? (sessions[sessions.length - 1]?.id ?? null) : get().activeId;
          set({ sessions, activeId });
        },
        rememberAgyConversation: (id, run, conversationId) => {
          const session = get().sessions.find((candidate) => candidate.id === id);
          if (SESSION_UUID.test(conversationId) && session?.run === run && session.agyConversationId !== conversationId) {
            update(id, (current) => ({ ...current, agyConversationId: conversationId }));
          }
        },
        rememberCodexThread: (id, run, threadId) => {
          if (SESSION_UUID.test(threadId)) {
            update(id, (session) => session.run === run ? { ...session, codexThreadId: threadId } : session);
          }
        },
        markExited: (id) => update(id, (session) => ({ ...session, hasExited: true })),
        setStatus: (id, status) => {
          const previous = get().statuses[id];
          const isFinishedUnseen = status === 'idle' && (previous === 'working' || previous === 'unread') && get().activeId !== id;
          const next = isFinishedUnseen ? 'unread' : status;
          if (previous !== next) set({ statuses: { ...get().statuses, [id]: next } });
        },
      };
    },
    {
      name: 'auxin.agentSessions',
      partialize: (state): SavedSessions => ({
        sessions: state.sessions,
        activeId: state.activeId,
        pastChats: state.pastChats,
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as SavedSessions;
        const sessions = (Array.isArray(saved.sessions) ? saved.sessions : []).filter(isRestorable).map(resumeAfterReload);
        const activeId = sessions.some((session) => session.id === saved.activeId) ? (saved.activeId ?? null) : (sessions[0]?.id ?? null);
        const pastChats = (Array.isArray(saved.pastChats) ? saved.pastChats : []).filter(isPastChat);
        return { ...current, sessions, activeId, pastChats };
      },
    },
  ),
);
