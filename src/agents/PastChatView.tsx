import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { ArrowCounterClockwise } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { useSmoothWheelScroll } from '../layout/useSmoothWheelScroll';
import { parseCitation } from '../rag/ragContext';
import { EMPTY_CHAT, applyLines, groupToolRuns, type ChatState } from './chatStream';
import { ChatRowView } from './ChatView';
import { agentProvider, type AgentSession } from './agentSessions';

interface PastChatViewProps {
  chat: AgentSession;
  onResume: () => void;
  onOpenPath?: (relativePath: string) => void;
}

const TEXT_STYLE = { fontSize: 'var(--font-size-sm)' };
const noop = () => {};

type Transcript = { state: 'loading' } | { state: 'loaded'; chat: ChatState } | { state: 'none'; reason: string };

/** A closed chat, read-only: its saved transcript and a button to continue it. Starts no process. */
export function PastChatView({ chat, onResume, onOpenPath }: PastChatViewProps) {
  const [transcript, setTranscript] = useState<Transcript>({ state: 'loading' });
  const listRef = useRef<HTMLDivElement>(null);
  useSmoothWheelScroll(listRef, true);

  useEffect(() => {
    let isCancelled = false;
    // ponytail: Codex has no transcript reader (its history loads over app-server on resume); add one if Codex past chats get common.
    if (!chat.claudeSessionId) {
      setTranscript({ state: 'none', reason: 'No preview for this agent. Resume the thread to keep going; it remembers the conversation.' });
      return;
    }
    invoke<string | null>('claude_transcript_read', { sessionUuid: chat.claudeSessionId })
      .then((text) => {
        if (isCancelled) return;
        setTranscript(text === null
          ? { state: 'none', reason: 'The saved conversation is gone.' }
          : { state: 'loaded', chat: applyLines(EMPTY_CHAT, text) });
      })
      .catch((error: unknown) => {
        if (!isCancelled) setTranscript({ state: 'none', reason: `Couldn't read the conversation: ${String(error)}` });
      });
    return () => {
      isCancelled = true;
    };
  }, [chat.claudeSessionId]);

  // Open at the end of the conversation, like an active chat.
  useEffect(() => {
    const list = listRef.current;
    if (transcript.state === 'loaded' && list) list.scrollTop = list.scrollHeight;
  }, [transcript]);

  const rows = useMemo(() => (transcript.state === 'loaded' ? groupToolRuns(transcript.chat.items) : []), [transcript]);
  const openCitation = (target: string) => {
    const citation = parseCitation(target);
    if (citation) onOpenPath?.(citation.path);
  };

  let body: ReactNode;
  if (transcript.state === 'loading') body = <p className="text-fg-faint" style={TEXT_STYLE}>Loading…</p>;
  else if (transcript.state === 'none') body = <p className="text-fg-faint" style={TEXT_STYLE}>{transcript.reason}</p>;
  else {
    body = rows.map((row) => (
      <ChatRowView key={row.id} row={row} onDecide={noop} onAnswer={noop} onSwitchModel={noop} onOpenWikilink={openCitation} onOpenPath={onOpenPath} />
    ));
  }

  return (
    <div data-agent-provider={agentProvider(chat.baseCommand)} className="agent-chat flex min-h-0 flex-1 flex-col gap-3">
      <div ref={listRef} className="chat-messages sidebar-scroll flex min-h-0 flex-1 select-text flex-col overflow-y-auto px-1.5 py-1">
        <div className="agent-content-column flex flex-col gap-2">{body}</div>
      </div>
      <div className="agent-content-column shrink-0">
        <button
          type="button"
          onClick={onResume}
          className="flex w-full items-center justify-center gap-1.5 rounded-chat border-2 border-border-subtle bg-bg px-2.5 py-2 text-fg-muted transition-colors duration-panel ease-panel hover:border-border-strong hover:text-fg-prominent"
          style={TEXT_STYLE}
        >
          <ArrowCounterClockwise size={ICON_SIZE.sm} />
          Resume this thread
        </button>
      </div>
    </div>
  );
}
