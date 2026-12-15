import { addNotice, type ChatState, type ChatItem, type ToolItem } from './chatStream.ts';

export type RpcId = string | number;

export function codexRequest(id: RpcId, method: string, params: object): string {
  return JSON.stringify({ id, method, params });
}

export function codexTurn(threadId: string, text: string, model: string | null): string {
  return codexRequest('turn', 'turn/start', { threadId, input: [{ type: 'text', text, text_elements: [] }], model });
}

export interface CodexItem {
  id: string;
  type: string;
  text?: string;
  content?: Array<{ type: string; text?: string }>;
  command?: string;
  changes?: Array<{ path: string; diff: string }>;
  aggregatedOutput?: string;
  tool?: string;
  server?: string;
  arguments?: unknown;
  query?: string;
  action?: unknown;
  results?: unknown[] | null;
  result?: { content?: Array<{ type?: string; text?: string }> } | null;
  error?: { message?: string } | null;
  status?: string;
}

export function codexItem(item: CodexItem, isComplete = true): ChatItem | null {
  switch (item.type) {
    case 'userMessage': {
      const text = item.content?.filter((part) => part.type === 'text').map((part) => part.text).join('\n');
      return text ? { kind: 'user', id: item.id, text } : null;
    }
    case 'agentMessage':
      return item.text ? { kind: 'text', id: item.id, text: item.text } : null;
    default: {
      const tool: ToolItem = { kind: 'tool', id: item.id, name: item.type, summary: '', input: item.arguments, isError: item.status === 'failed', result: isComplete ? '' : undefined };
      if (item.type === 'commandExecution') {
        return { ...tool, name: 'Bash', summary: item.command ?? '', input: { command: item.command }, result: item.aggregatedOutput ?? tool.result };
      }
      if (item.type === 'fileChange') {
        return { ...tool, name: 'Edit', summary: item.changes?.map((change) => change.path).join(', ') ?? '', result: item.changes?.map((change) => change.diff).join('\n') ?? tool.result };
      }
      if (item.type === 'mcpToolCall') {
        // Same name Claude uses (`mcp__auxin__vault_search`), so one card renders both.
        const name = item.server && item.tool ? `mcp__${item.server}__${item.tool}` : item.tool ?? item.type;
        const text = item.error?.message ?? item.result?.content?.flatMap((part) => (part.type === 'text' && part.text ? [part.text] : [])).join('\n');
        return { ...tool, name, result: isComplete ? (text ?? '') : undefined };
      }
      if (item.type === 'webSearch') return { ...tool, name: 'webSearch', input: { query: item.query, action: item.action, results: item.results } };
      if (item.type === 'dynamicToolCall') return { ...tool, name: item.tool ?? item.type };
      return null;
    }
  }
}

export function applyCodexItem(state: ChatState, item: CodexItem, isComplete: boolean): ChatState {
  // User messages are added locally and loaded from history on resume.
  if (item.type === 'userMessage') return state;
  const row = codexItem(item, isComplete);
  if (!row) return state;
  const items = state.items.some((existing) => existing.id === row.id)
    ? state.items.map((existing) => existing.id === row.id ? row : existing)
    : [...state.items, row];
  return { ...state, items, streamingText: isComplete && row.kind === 'text' ? '' : state.streamingText };
}

export function finishCodexTurn(state: ChatState, error?: string): ChatState {
  const next = { ...state, isWorking: false, streamingText: '', items: state.items.filter((item) => item.kind !== 'permission' || item.decision) };
  return error ? addNotice(next, error) : next;
}
