import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Channel, invoke } from '@tauri-apps/api/core';
import { agentProvider, buildRunCommand, isAgyCommand, isCodexCommand, processIdOf, useAgentSessions, type AgentSession } from './agentSessions';
import { agyConversationId, agySpilledStep, agyUserLine, applyAgyLine, fillAgyToolResult } from './agyChat';
import { AGY_CHAT_INSTRUCTIONS, CHAT_INSTRUCTIONS } from './chatInstructions';
import {
  EMPTY_CHAT,
  addNotice,
  addUserMessage,
  attachRetrieval,
  applyLine,
  applyLines,
  decidePermission,
  answerQuestions,
  questionAnswerLine,
  ASK_TOOL,
  groupToolRuns,
  initializeLine,
  interruptLine,
  permissionResponseLine,
  setModelLine,
  unsupportedRequestLine,
  userLine,
  type ChatRow,
  type ChatState,
  type PermissionDecision,
} from './chatStream';
import { ChatComposer } from './ChatComposer';
import { useSmoothWheelScroll } from '../layout/useSmoothWheelScroll';
import { MarkdownContent } from '../ui/MarkdownContent';
import { ArrowDown } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { PacedMarkdown, type RevealMemory } from './PacedMarkdown';
import { splitTldr } from './tldr';
import { NoticePill, WorkingLine } from './ChatPills';
import { ANSWER_GAP, PermissionCard, ToolGroup, ToolRow, TurnSummary } from './ChatTools';
import { QuestionCard } from './ChatQuestion';
import { parseClaudeRateLimit } from './usageParse';
import { useCodexChat } from './useCodexChat';
import { finishCodexTurn } from './codexChat';
import { useUsageStore } from './usageStore';
import { useSettingsStore } from '../app/settings/settingsStore';
import { lightTrace, parseCitation, parseTraceResult, withVaultContext, type RetrievalTrace } from '../rag/ragContext';
import { SearchTrace, ToolSearchTrace, VaultRun } from '../rag/SearchTrace';
import { VAULT_SEARCH_TOOL, DB_QUERY_TOOL, DB_SCHEMA_TOOL, withAuxinMcp, type McpEndpoint } from './agentMcp';
import { WebCard } from './WebCard';
import { DatabaseCard, DatabaseRun, SchemaLine } from './DatabaseCard';
import { parseDatabaseResult, schemaSummary } from './databaseView';
import { useRagMapStore } from '../rag/ragMapStore';

/** What `chat_spawn`'s channel carries (Rust `ChatEvent`). */
type ChatEvent = { line: string } | { stderr: string } | 'exit';

interface ChatViewProps {
  session: AgentSession;
  vaultRoot?: string;
  onExit: () => void;
  /** Opens a vault file (vault-relative path): sources and [[citations]]. */
  onOpenPath?: (relativePath: string) => void;
}

const TEXT_STYLE = { fontSize: 'var(--font-size-sm)' };
/** New output keeps the list scrolled down unless the reader is more than this many
 *  lines above the bottom; then a jump-to-bottom button shows instead. */
const FOLLOW_WITHIN_LINES = 6;
/** For a computed `line-height: normal`. */
const NORMAL_LINE_HEIGHT = 1.5;

function lineHeightOf(element: HTMLElement): number {
  const style = getComputedStyle(element);
  const lineHeight = parseFloat(style.lineHeight);
  return Number.isNaN(lineHeight) ? parseFloat(style.fontSize) * NORMAL_LINE_HEIGHT : lineHeight;
}

interface ChatRowViewProps {
  row: ChatRow;
  onDecide: (id: string, decision: PermissionDecision) => void;
  onAnswer: (id: string, answers: Record<string, string>) => void;
  onSwitchModel: () => void;
  onOpenWikilink: (target: string) => void;
  onOpenPath?: (relativePath: string) => void;
  /** Set for replies that arrive while this view is open: they come in paragraph by paragraph. */
  revealMemory?: RevealMemory;
}

const SMALL_STYLE = { fontSize: 'var(--font-size-xs)' };

/** A long reply's summary, lifted out of its `<tldr>` tags (agents/tldr.ts): a recessed
 *  well like tool output (`bg-bg`, ChatTools), with brighter text than the reply. */
function TldrBox({ text, isLive, onOpenWikilink }: { text: string; isLive: boolean; onOpenWikilink: (target: string) => void }) {
  return (
    <section aria-label="Summary" className={`${isLive ? 'chat-tldr ' : ''}mt-1 rounded-chat border border-border-subtle bg-bg px-2.5 py-2 [&>div]:text-fg-prominent`}>
      <span className="mb-1 block font-mono text-fg-faint" style={SMALL_STYLE}>tl;dr</span>
      <MarkdownContent text={text} onOpenWikilink={onOpenWikilink} />
    </section>
  );
}

interface ReplyTextProps {
  text: string;
  isComplete: boolean;
  /** Set for live replies, which come in paragraph by paragraph. */
  revealMemory?: RevealMemory;
  onOpenWikilink: (target: string) => void;
}

function ReplyText({ text, isComplete, revealMemory, onOpenWikilink }: ReplyTextProps) {
  const { tldr, body } = splitTldr(text);
  return (
    <div className="flex flex-col gap-1.5" style={TEXT_STYLE}>
      {revealMemory ? (
        <PacedMarkdown
          text={body}
          isComplete={isComplete}
          memory={revealMemory}
          onOpenWikilink={onOpenWikilink}
          footer={tldr && <TldrBox text={tldr} isLive onOpenWikilink={onOpenWikilink} />}
        />
      ) : (
        <>
          <MarkdownContent text={body} onOpenWikilink={onOpenWikilink} />
          {tldr && <TldrBox text={tldr} isLive={false} onOpenWikilink={onOpenWikilink} />}
        </>
      )}
    </div>
  );
}

/** A vault search for one sent message, keyed by its row id. */
interface VaultSearch {
  startedAt: number;
  /** Null while the search runs. */
  elapsedMs: number | null;
}

/** Sent from this view (vs. loaded from a transcript, whose ids are uuids). */
const isJustSent = (id: string) => id.startsWith('local-') || id === 'initial-prompt';

export function ChatRowView({ row, onDecide, onAnswer, onSwitchModel, onOpenWikilink, onOpenPath, revealMemory }: ChatRowViewProps) {
  switch (row.kind) {
    case 'user':
      return (
        <div
          className={`${isJustSent(row.id) ? 'chat-sent ' : ''}ml-auto max-w-[80%] self-end whitespace-pre-wrap break-words rounded-chat bg-[color-mix(in_srgb,var(--agent-accent,var(--fg-faint))_14%,var(--color-packet-active-bg))] px-2 py-1 text-fg-prominent`}
          style={TEXT_STYLE}
        >
          {row.text}
        </div>
      );
    case 'text':
      return (
        <ReplyText text={row.text} isComplete revealMemory={revealMemory} onOpenWikilink={onOpenWikilink} />
      );
    case 'tool':
      // An error result isn't a trace: it falls back to the plain row, which shows the message.
      if (row.name === VAULT_SEARCH_TOOL && (row.result === undefined || parseTraceResult(row.result))) {
        return <ToolSearchTrace result={row.result} onOpen={onOpenPath} />;
      }
      if (row.name === DB_QUERY_TOOL && (row.result === undefined || parseDatabaseResult(row.result))) {
        return <DatabaseCard input={row.input} result={row.result} />;
      }
      if (row.name === DB_SCHEMA_TOOL && (row.result === undefined || schemaSummary(row.result))) {
        return <SchemaLine result={row.result} />;
      }
      return <ToolRow item={row} />;
    case 'web':
      return <WebCard tools={row.tools} />;
    case 'vault':
      return <VaultRun tools={row.tools} onOpen={onOpenPath} />;
    case 'database':
      return <DatabaseRun tools={row.tools} />;
    case 'group':
      return <ToolGroup tools={row.tools} />;
    case 'permission':
      if (row.toolName === ASK_TOOL) return <QuestionCard item={row} onAnswer={(answers) => onAnswer(row.id, answers)} onSkip={() => onDecide(row.id, 'deny')} />;
      return <PermissionCard item={row} onDecide={(decision) => onDecide(row.id, decision)} />;
    case 'summary':
      return <TurnSummary item={row} />;
    case 'notice':
      return <NoticePill text={row.text} isClassifier={row.isClassifier === true} onSwitchModel={onSwitchModel} />;
  }
}

/** Shared chat view for agent runs. Kept mounted while hidden. */
export function ChatView({ session, vaultRoot, onExit, onOpenPath }: ChatViewProps) {
  const processId = processIdOf(session);
  const isCodex = isCodexCommand(session.baseCommand);
  const isAgy = isAgyCommand(session.baseCommand);
  /** One user turn in this CLI's stream-json dialect (Codex sends turns over its own RPC). */
  // A resumed agy conversation already holds the rules.
  const hasSentAgyRules = useRef(Boolean(session.agyConversationId));
  /** Whether agy has Auxin's tools (connected in Settings); checked before spawn. */
  const hasAgyTools = useRef(false);
  const turnLine = (text: string) => {
    if (!isAgy) return userLine(text);
    const rules = hasSentAgyRules.current ? undefined : hasAgyTools.current ? CHAT_INSTRUCTIONS : AGY_CHAT_INSTRUCTIONS;
    hasSentAgyRules.current = true;
    return agyUserLine(text, rules);
  };
  const rememberAgyConversation = useAgentSessions((state) => state.rememberAgyConversation);
  const [isReady, setIsReady] = useState(!isCodex);
  const [chat, setChat] = useState<ChatState>(EMPTY_CHAT);
  const [queued, setQueued] = useState<string[]>([]);
  const [modelMenuRequest, setModelMenuRequest] = useState(0);
  const [searches, setSearches] = useState<Record<string, VaultSearch>>({});
  /** When the running turn began, for the working line's timer. */
  const [turnStartedAt, setTurnStartedAt] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const isStuckToBottomRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const startFollowRef = useRef(() => {});
  const [isFarFromBottom, setIsFarFromBottom] = useState(false);
  const revealMemory = useRef<RevealMemory>(new Map()).current;
  useSmoothWheelScroll(listRef, true);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;

  const send = (line: string) =>
    invoke('chat_send', { id: processId, line }).catch((error: unknown) => {
      const message = `Couldn't reach the agent: ${String(error)}`;
      setChat((current) => isCodex ? finishCodexTurn(current, message) : addNotice(current, message));
      if (isCodex) onExitRef.current();
    });
  const codex = useCodexChat(session, setChat, send);
  const codexRef = useRef(codex);
  codexRef.current = codex;

  const mcpArguments = () => ({ vaultRoot: vaultRoot ?? null, searchEnabled: useSettingsStore.getState().isRagEnabled });

  /** The message as sent: with the vault excerpts that match it when vault search is on.
   *  A failed search is shown in the chat, and the message goes out without context. */
  async function withRetrieval(id: string, text: string): Promise<string> {
    if (!vaultRoot || !useSettingsStore.getState().isRagEnabled) return text;
    const startedAt = Date.now();
    setSearches((current) => ({ ...current, [id]: { startedAt, elapsedMs: null } }));
    try {
      const trace = lightTrace(await invoke<RetrievalTrace>('rag_search', { vaultRoot, query: text }));
      setSearches((current) => ({ ...current, [id]: { startedAt, elapsedMs: Date.now() - startedAt } }));
      setChat((current) => attachRetrieval(current, id, trace));
      useRagMapStore.getState().showTrace(trace);
      return withVaultContext(text, trace);
    } catch (error: unknown) {
      // The notice says what happened; the search indicator just goes away.
      setSearches(({ [id]: _failed, ...rest }) => rest);
      setChat((current) => addNotice(current, `Vault search failed, sent without notes: ${String(error)}`));
      return text;
    }
  }

  /** `command` plus Auxin's MCP server (agentMcp.ts). Without it the agent still runs, just without the vault tool. */
  async function withMcpFlags(command: string): Promise<string> {
    try {
      const endpoint = await invoke<McpEndpoint>('agent_mcp_endpoint', mcpArguments());
      if (isAgy) hasAgyTools.current = await invoke<boolean>('agy_mcp_connected');
      return withAuxinMcp(command, endpoint);
    } catch (error: unknown) {
      setChat((current) => addNotice(current, `Vault tools unavailable this run: ${String(error)}`));
      return command;
    }
  }

  // The tools follow the [vault] toggle mid-session; the flags stay, and a search while off returns an error.
  const isRagEnabled = useSettingsStore((state) => state.isRagEnabled);
  useEffect(() => {
    void invoke('agent_mcp_endpoint', mcpArguments()).catch((error: unknown) => console.error('[agents] mcp vault update failed', error));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRagEnabled, vaultRoot]);

  useEffect(() => {
    let isCancelled = false;
    let hasSpawned = false;
    let lastStderr = '';
    const channel = new Channel<ChatEvent>((event) => {
      // A cancelled run's killed process still reports its exit; it isn't this session's.
      if (isCancelled) return;
      if (event === 'exit') {
        setChat((current) => isCodex
          ? finishCodexTurn(current, lastStderr || 'The Codex process ended.')
          : addNotice({ ...current, isWorking: false }, 'The agent process ended.'));
        if (isCodex) void invoke('chat_close', { id: processId }).catch(() => {});
        onExitRef.current();
        return;
      }
      if ('stderr' in event) {
        lastStderr = event.stderr || lastStderr;
        console.warn('[agents] stderr:', event.stderr);
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.line);
      } catch {
        return;
      }
      if (isCodex) {
        codexRef.current.handle(parsed, () => {
          if (session.run === 0 && session.initialPrompt) {
            const text = session.initialPrompt;
            setChat((current) => addUserMessage(current, 'initial-prompt', text));
            void withRetrieval('initial-prompt', text).then(codex.run);
          }
          setIsReady(true);
        }, () => {
          onExitRef.current();
          void invoke('chat_close', { id: processId }).catch(() => {});
        });
        return;
      }
      if (isAgy) {
        const conversationId = agyConversationId(parsed);
        if (conversationId) rememberAgyConversation(session.id, session.run, conversationId);
        setChat((current) => applyAgyLine(current, parsed));
        const spilled = agySpilledStep(parsed);
        if (spilled !== null && conversationId) {
          invoke<string>('agy_step_output', { conversationId, step: spilled }).then(
            (output) => setChat((current) => fillAgyToolResult(current, spilled, output)),
            (error: unknown) => console.error('[agents] agy tool output unreadable', error),
          );
        }
        return;
      }
      const reply = unsupportedRequestLine(parsed);
      if (reply) void send(reply);
      const usage = parseClaudeRateLimit(parsed, Date.now());
      if (usage) useUsageStore.getState().setUsage('claude', usage);
      setChat((current) => applyLine(current, parsed));
    });

    async function startRun() {
      await Promise.resolve();
      if (isCancelled) return;
      let command = session.runCommand;
      if (session.isResume && session.claudeSessionId) {
        const transcript = await invoke<string | null>('claude_transcript_read', { sessionUuid: session.claudeSessionId });
        // Nothing was ever sent, so there is nothing to `--resume`: start it fresh.
        if (transcript === null) command = buildRunCommand(session, 'chat', false);
        else if (!isCancelled) setChat((current) => applyLines(current, transcript));
      }
      // StrictMode's dev double-mount (or a fast close) cancels the first run
      // mid-await. Both runs share `processId`, so a cancelled run that kept
      // going would write into the live run's process — sending the prompt
      // twice. Bail out after every await.
      if (isCancelled) return;
      command = await withMcpFlags(command);
      if (isCancelled) return;
      await invoke('chat_spawn', { id: processId, channel, cwd: vaultRoot ?? null, command });
      hasSpawned = true;
      if (isCancelled) {
        await invoke('chat_close', { id: processId });
        return;
      }
      if (isCodex) {
        await codex.initialize();
        return;
      }
      if (isAgy) {
        // ponytail: agy has no transcript reader, so a resumed chat starts blank; read its conversation store if that gets annoying.
        if (session.isResume) setChat((current) => addNotice(current, 'Earlier messages aren’t shown for agy, but it remembers them.'));
      } else {
        await send(initializeLine());
        if (isCancelled) return;
      }
      if (session.run === 0 && session.initialPrompt) {
        setChat((current) => addUserMessage(current, 'initial-prompt', session.initialPrompt ?? ''));
        const outgoing = await withRetrieval('initial-prompt', session.initialPrompt);
        if (isCancelled) return;
        await send(turnLine(outgoing));
      }
    }
    startRun().catch((error: unknown) => {
      if (isCancelled) return;
      setChat((current) => addNotice(current, `Couldn't start the agent: ${String(error)}`));
      onExitRef.current();
    });

    return () => {
      isCancelled = true;
      if (hasSpawned) void invoke('chat_close', { id: processId }).catch(() => {});
    };
    // One process per run; the parent remounts this view (keyed by run) for a new one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setTurnStartedAt(chat.isWorking ? Date.now() : null);
  }, [chat.isWorking]);

  // Follow the moving bottom with one animation, including when a reply grows every frame.
  useEffect(() => {
    const content = contentRef.current;
    const list = listRef.current;
    if (!content || !list) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let previousTime = 0;
    function follow(time: number) {
      frame = 0;
      if (!list || !isStuckToBottomRef.current) return;
      const bottom = list.scrollHeight - list.clientHeight;
      const remaining = bottom - list.scrollTop;
      if (remaining <= 1 || reducedMotion.matches) {
        list.scrollTop = bottom;
        return;
      }
      const fraction = 1 - Math.exp(-(time - previousTime) / 65);
      list.scrollTop += Math.max(1, remaining * fraction);
      previousTime = time;
      frame = requestAnimationFrame(follow);
    }
    function start() {
      if (frame || !isStuckToBottomRef.current) return;
      previousTime = performance.now();
      frame = requestAnimationFrame(follow);
    }
    // The jump-to-bottom button rides this same loop: a native smooth scroll would fight it.
    startFollowRef.current = start;
    const observer = new ResizeObserver(start);
    observer.observe(content);
    return () => {
      startFollowRef.current = () => {};
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  function sendMessage(text: string) {
    isStuckToBottomRef.current = true;
    setIsFarFromBottom(false);
    const id = `local-${Date.now()}`;
    setChat((current) => addUserMessage(current, id, text));
    void withRetrieval(id, text).then((outgoing) => (isCodex ? codex.run(outgoing) : send(turnLine(outgoing))));
  }

  // A queued message goes out as soon as the current turn finishes.
  useEffect(() => {
    if (chat.isWorking || session.hasExited || queued.length === 0) return;
    sendMessage(queued[0]);
    setQueued((current) => current.slice(1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.isWorking, queued, session.hasExited]);

  function submit(text: string) {
    if (chat.isWorking) setQueued((current) => [...current, text]);
    else sendMessage(text);
  }

  function decide(id: string, decision: PermissionDecision) {
    const item = chat.items.find((candidate) => candidate.id === id);
    if (item?.kind !== 'permission' || item.decision) return;
    setChat((current) => decidePermission(current, id, decision));
    if (isCodex) codex.reply(id, decision);
    else void send(permissionResponseLine(id, decision, item.input, item.suggestions));
  }

  const rows = useMemo(() => groupToolRuns(chat.items), [chat.items]);
  /** Rows after the last message sent from this view are live replies; older ones
   *  (a resumed transcript) show at once. */
  const lastSentRow = rows.map((row) => row.kind === 'user' && isJustSent(row.id)).lastIndexOf(true);
  const firstLiveRow = lastSentRow === -1 ? rows.length : lastSentRow + 1;
  /** A `[[path#locator]]` citation in a reply. */
  function openCitation(target: string) {
    const citation = parseCitation(target);
    if (!onOpenPath) return;
    if (citation) onOpenPath(citation.path);
    else setChat((current) => addNotice(current, `Can't open [[${target}]]: not a path in this vault.`));
  }
  const history = useMemo(() => chat.items.flatMap((item) => (item.kind === 'user' ? [item.text] : [])), [chat.items]);
  function answer(id: string, answers: Record<string, string>) {
    const item = chat.items.find((candidate) => candidate.id === id);
    if (item?.kind !== 'permission' || item.decision) return;
    setChat((current) => answerQuestions(current, id, answers));
    if (isCodex) codex.reply(id, 'allow', answers);
    else void send(questionAnswerLine(id, item.input, answers));
  }

  const pendingPrompt = chat.items.find((item) => item.kind === 'permission' && !item.decision);
  const status = pendingPrompt ? 'waiting' : chat.isWorking ? 'working' : 'idle';
  const setStatus = useAgentSessions((state) => state.setStatus);
  useEffect(() => setStatus(session.id, status), [session.id, status, setStatus]);
  // y / a / n keys only answer allow prompts; a question needs its options picked.
  const pendingPermission = pendingPrompt?.kind === 'permission' && pendingPrompt.toolName !== ASK_TOOL ? pendingPrompt : undefined;

  // Source cards stay inline, under the question they answered.
  const messages: ReactNode[] = [];
  rows.forEach((row, index) => {
    // Every message after the first follows an answer (the turn summary isn't always shown, so the gap lives here).
    if (row.kind === 'user' && index > 0) messages.push(<div key={`gap-${row.id}`} aria-hidden style={{ height: ANSWER_GAP }} />);
    messages.push(
      <ChatRowView
        key={row.id}
        row={row}
        onDecide={decide}
        onAnswer={answer}
        onSwitchModel={() => setModelMenuRequest((count) => count + 1)}
        onOpenWikilink={openCitation}
        onOpenPath={onOpenPath}
        revealMemory={index >= firstLiveRow ? revealMemory : undefined}
      />,
    );
    const search = row.kind === 'user' ? searches[row.id] : undefined;
    if (row.kind === 'user' && search) {
      messages.push(<SearchTrace key={`retrieval-${row.id}`} {...search} trace={row.retrieval ?? null} onOpen={onOpenPath} />);
    }
  });

  return (
    <div data-agent-provider={agentProvider(session.baseCommand)} className="agent-chat flex min-h-0 flex-1 flex-col gap-3">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          ref={listRef}
          onScroll={(event) => {
            // Only the reader scrolling up unsticks, even a little near the bottom (else the
            // follow pulls them back every frame). The follow only scrolls down, and content
            // shrinking clamps scrollTop to the very bottom, so neither counts as scrolling up.
            const list = event.currentTarget;
            const distance = list.scrollHeight - list.scrollTop - list.clientHeight;
            const isScrollingUp = list.scrollTop < lastScrollTopRef.current && distance > 1;
            if (isScrollingUp) isStuckToBottomRef.current = false;
            else if (distance <= FOLLOW_WITHIN_LINES * lineHeightOf(list)) isStuckToBottomRef.current = true;
            lastScrollTopRef.current = list.scrollTop;
            setIsFarFromBottom(!isStuckToBottomRef.current);
          }}
          className="chat-messages no-scrollbar flex min-h-0 flex-1 select-text flex-col overflow-y-auto overflow-x-hidden overscroll-none px-1.5 py-1"
        >
          <div ref={contentRef} className="agent-content-column flex flex-col gap-2">
            {messages}
            {chat.streamingText && (
              <ReplyText text={chat.streamingText} isComplete={false} revealMemory={revealMemory} onOpenWikilink={openCitation} />
            )}
            {chat.isWorking && turnStartedAt !== null && !pendingPrompt && (
              <WorkingLine startedAt={turnStartedAt} isWriting={chat.streamingText !== ''} />
            )}
          </div>
        </div>
        {isFarFromBottom && (
          <button
            type="button"
            aria-label="Jump to bottom"
            title="Jump to bottom"
            onClick={() => {
              isStuckToBottomRef.current = true;
              setIsFarFromBottom(false);
              startFollowRef.current();
            }}
            className="absolute bottom-2 left-1/2 flex h-7 w-7 -translate-x-1/2 items-center justify-center rounded-full border border-border-subtle bg-[var(--color-packet-bg)] text-fg-muted shadow-sm hover:text-fg-prominent"
          >
            <ArrowDown size={ICON_SIZE.sm} weight="bold" />
          </button>
        )}
      </div>
      <div className="agent-content-column shrink-0">
        <ChatComposer
          isDisabled={!isReady || session.hasExited}
          isWorking={chat.isWorking}
          model={chat.model}
          models={chat.models}
          modelMenuRequest={modelMenuRequest}
          history={history}
          queued={queued}
          vaultRoot={vaultRoot}
          onSend={submit}
          onModelChange={(model) => {
            setChat((current) => ({ ...current, model }));
            if (isCodex) codex.setModel(model);
            else void send(setModelLine(model));
          }}
          onStop={() => {
            if (isCodex) codex.stop();
            // ponytail: agy's stream input has no interrupt message; stop would need a kill + `--conversation` restart.
            else if (isAgy) setChat((current) => addNotice(current, 'agy can’t be stopped mid-turn yet.'));
            else void send(interruptLine());
          }}
          onCancelQueued={(index) => setQueued((current) => current.filter((_, i) => i !== index))}
          onPermissionKey={pendingPermission ? (decision) => decide(pendingPermission.id, decision) : null}
          onError={(message) => setChat((current) => addNotice(current, message))}
        />
      </div>
    </div>
  );
}
