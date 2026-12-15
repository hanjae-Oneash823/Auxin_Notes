import { useRef, type Dispatch, type SetStateAction } from 'react';
import { codexPreset, useAgentSessions, type AgentSession } from './agentSessions';
import { addNotice, ASK_TOOL, type ChatState, type PermissionDecision } from './chatStream';
import { CHAT_INSTRUCTIONS } from './chatInstructions';
import { applyCodexItem, codexItem, codexRequest, codexTurn, finishCodexTurn, type CodexItem, type RpcId } from './codexChat';

interface Question {
  id: string;
  question: string;
  header: string;
  options?: Array<{ label: string; description: string }>;
  isSecret?: boolean;
}

interface CodexTurn {
  id: string;
  items: CodexItem[];
  error?: { message: string };
  status: string;
}

interface CodexEvent {
  id?: RpcId;
  method?: string;
  error?: { message: string };
  result?: {
    thread?: { id: string; turns: CodexTurn[] };
    model?: string;
    data?: Array<{ model: string; displayName: string; hidden: boolean }>;
  };
  params?: {
    turn?: CodexTurn;
    item?: CodexItem;
    delta?: string;
    command?: string;
    reason?: string;
    grantRoot?: string;
    questions?: Question[];
    requestId?: RpcId;
  };
}

interface PendingRequest {
  id: RpcId;
  method: string;
  questions?: Question[];
}

export function useCodexChat(
  session: AgentSession,
  setChat: Dispatch<SetStateAction<ChatState>>,
  send: (line: string) => Promise<unknown>,
) {
  const thread = useRef<string | null>(null);
  const turn = useRef<string | null>(null);
  const requests = useRef(new Map<string, PendingRequest>());
  const stopRequested = useRef(false);
  const model = useRef<string | null>(null);

  function run(text: string) {
    if (thread.current) return send(codexTurn(thread.current, text, model.current));
  }

  function stop() {
    if (thread.current && turn.current) {
      void send(codexRequest('interrupt', 'turn/interrupt', { threadId: thread.current, turnId: turn.current }));
    } else {
      stopRequested.current = true;
    }
  }

  function reply(id: string, decision: PermissionDecision, answers: Record<string, string> = {}) {
    const request = requests.current.get(id);
    if (!request) return;
    requests.current.delete(id);
    const result = request.method === 'item/tool/requestUserInput'
      ? { answers: Object.fromEntries((request.questions ?? []).flatMap((question) =>
          answers[question.question] ? [[question.id, { answers: [answers[question.question]] }]] : [],
        )) }
      : { decision: decision === 'deny' ? 'decline' : 'accept' };
    void send(JSON.stringify({ id: request.id, result }));
  }

  function handle(raw: unknown, onReady: () => void, onFatal: () => void) {
    if (!raw || typeof raw !== 'object') return;
    const { id, method, params, result, error } = raw as CodexEvent;

    if (method && id !== undefined) {
      const requestId = `codex-request-${typeof id}-${id}`;
      const isQuestion = method === 'item/tool/requestUserInput';
      if (isQuestion && params?.questions?.some((question) => question.isSecret)) {
        void send(JSON.stringify({ id, result: { answers: {} } }));
        setChat((current) => addNotice(current, 'Use the terminal to answer a secret Codex prompt.'));
        return;
      }
      if (isQuestion || method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval') {
        requests.current.set(requestId, { id, method, questions: params?.questions });
        setChat((current) => ({
          ...current,
          items: [...current.items, {
            kind: 'permission',
            id: requestId,
            toolName: isQuestion ? ASK_TOOL : method === 'item/commandExecution/requestApproval' ? 'Bash' : 'Edit',
            description: params?.reason ?? 'Codex is requesting approval.',
            input: isQuestion ? { questions: params?.questions } : { command: params?.command, file_path: params?.grantRoot },
            suggestions: [],
          }],
        }));
      } else {
        void send(JSON.stringify({ id, error: { code: -32601, message: 'Request unsupported in Auxin chat' } }));
        setChat((current) => addNotice(current, `Codex request requires the terminal: ${method}`));
      }
      return;
    }

    if (error) {
      if (id === 'initialize' || id === 'thread') onFatal();
      if (id === 'turn') {
        turn.current = null;
        stopRequested.current = false;
      }
      setChat((current) => id === 'turn' ? finishCodexTurn(current, error.message) : addNotice(current, error.message));
      return;
    }

    if (id === 'initialize') {
      void send(JSON.stringify({ method: 'initialized' }));
      void send(codexRequest('models', 'model/list', {}));
      const preset = codexPreset(session.baseCommand);
      const options = preset.bypass ? { approvalPolicy: 'never', sandbox: 'danger-full-access' } : {};
      const threadId = session.codexThreadId;
      void send(codexRequest('thread', threadId ? 'thread/resume' : 'thread/start', { ...options, threadId, developerInstructions: CHAT_INSTRUCTIONS }));
    } else if (id === 'thread' && result?.thread) {
      thread.current = result.thread.id;
      model.current = result.model ?? null;
      const history = result.thread.turns.flatMap((entry) => entry.items.flatMap((item) => codexItem(item) ?? []));
      setChat((current) => ({ ...current, model: model.current, items: [...history, ...current.items] }));
      onReady();
    } else if (id === 'models' && result?.data) {
      const models = result.data.filter((entry) => !entry.hidden).map((entry) => ({ value: entry.model, label: entry.displayName }));
      setChat((current) => ({ ...current, models }));
    } else if (method === 'turn/started' && params?.turn) {
      turn.current = params.turn.id;
      if (stopRequested.current) stop();
    } else if (method === 'turn/completed') {
      turn.current = null;
      stopRequested.current = false;
      requests.current.clear();
      if (thread.current && params?.turn?.status !== 'failed') {
        useAgentSessions.getState().rememberCodexThread(session.id, session.run, thread.current);
      }
      const message = params?.turn?.error?.message;
      setChat((current) => finishCodexTurn(current, message));
    } else if (method === 'item/agentMessage/delta' && typeof params?.delta === 'string') {
      const { delta } = params;
      setChat((current) => ({ ...current, streamingText: current.streamingText + delta }));
    } else if ((method === 'item/started' || method === 'item/completed') && params?.item) {
      const { item } = params;
      setChat((current) => applyCodexItem(current, item, method === 'item/completed'));
    } else if (method === 'serverRequest/resolved' && params?.requestId !== undefined) {
      const requestId = `codex-request-${typeof params.requestId}-${params.requestId}`;
      requests.current.delete(requestId);
      setChat((current) => ({ ...current, items: current.items.filter((item) => item.id !== requestId || item.kind !== 'permission' || item.decision) }));
    }
  }

  return {
    handle,
    run,
    stop,
    reply,
    setModel: (value: string) => { model.current = value; },
    initialize: () => send(codexRequest('initialize', 'initialize', { clientInfo: { name: 'auxin', version: '0.1.0' } })),
  };
}
