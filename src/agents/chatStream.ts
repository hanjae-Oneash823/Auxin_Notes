// Parses Claude Code's stream-json protocol (`claude -p --output-format
// stream-json`) and its saved transcripts (same message shapes) into chat
// items. Undocumented format: every field is read defensively and anything
// unknown is ignored. Pure — no Tauri imports — so `chatStream.check.ts` runs
// under plain node.
import { stripVaultContext, type RetrievalTrace } from '../rag/ragContext.ts';
import { isWebTool } from './webTrace.ts';
import { VAULT_SEARCH_TOOL, DB_SCHEMA_TOOL, DB_QUERY_TOOL } from './agentMcp.ts';

export type ChatItem =
  /** `retrieval`: the vault search sent along with this message (rag/ragContext.ts). */
  | { kind: 'user'; id: string; text: string; retrieval?: RetrievalTrace }
  | { kind: 'text'; id: string; text: string }
  | ToolItem
  | { kind: 'permission'; id: string; toolName: string; description: string; input: unknown; suggestions: unknown[]; decision?: PermissionDecision; answers?: Record<string, string> }
  | { kind: 'summary'; id: string; durationMs: number | null; outputTokens: number | null; costUsd: number | null }
  | { kind: 'notice'; id: string; text: string; isClassifier?: boolean };

export interface ToolItem {
  kind: 'tool';
  id: string;
  name: string;
  summary: string;
  input: unknown;
  result?: string;
  isError?: boolean;
}

/** `allow-always` also applies Claude's suggested rules — for this session only. */
export type PermissionDecision = 'allow' | 'allow-always' | 'deny';

/** A run of tool calls shown as one collapsible row. */
/** `web`, `vault` and `database` are runs of consecutive calls to one source, drawn as one card. */
export type ChatRow = ChatItem | { kind: 'group' | 'web' | 'vault' | 'database'; id: string; tools: ToolItem[] };

export interface ModelOption {
  /** What `set_model` takes: an alias (`opus`) or a full id (`claude-opus-5`). */
  value: string;
  label: string;
}

export interface ChatState {
  items: ChatItem[];
  /** Text of the reply block being streamed right now, before its final event. */
  streamingText: string;
  isWorking: boolean;
  model: string | null;
  /** Models the CLI can switch to, from its `initialize` reply. */
  models: ModelOption[];
  /** Assistant events seen per message id — each one carries one content block. */
  blockCounts: Record<string, number>;
}

export const EMPTY_CHAT: ChatState = { items: [], streamingText: '', isWorking: false, model: null, models: [], blockCounts: {} };

const SUMMARY_MAX_CHARS = 120;

type Json = Record<string, unknown>;

function asObject(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function truncate(text: string): string {
  return text.length > SUMMARY_MAX_CHARS ? `${text.slice(0, SUMMARY_MAX_CHARS - 1)}…` : text;
}

/** One line describing what a tool call is about (its path, command, ...). */
export function summarizeToolInput(input: unknown): string {
  const fields = asObject(input);
  if (!fields) return '';
  for (const key of ['file_path', 'command', 'pattern', 'url', 'query', 'description', 'prompt']) {
    const value = asString(fields[key]);
    if (value) return truncate(value.replace(/\s+/g, ' '));
  }
  return '';
}

/** Tool results are a string or a list of `{type:'text'}` blocks. */
function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => asString(asObject(block)?.text) ?? '')
    .filter(Boolean)
    .join('\n');
}

/** Adds `item`, or replaces the item with the same id (a resend must not duplicate). */
function upsert(items: ChatItem[], item: ChatItem): ChatItem[] {
  const index = items.findIndex((existing) => existing.id === item.id);
  return index === -1 ? [...items, item] : items.map((existing, i) => (i === index ? item : existing));
}

function applyAssistant(state: ChatState, message: Json): ChatState {
  const messageId = asString(message.id) ?? `msg-${state.items.length}`;
  const content = Array.isArray(message.content) ? message.content : [];
  let { items, blockCounts } = state;
  for (const rawBlock of content) {
    const block = asObject(rawBlock);
    if (!block) continue;
    const count = blockCounts[messageId] ?? 0;
    blockCounts = { ...blockCounts, [messageId]: count + 1 };
    if (block.type === 'text') {
      const text = asString(block.text) ?? '';
      if (text.trim()) items = upsert(items, { kind: 'text', id: `${messageId}:${count}`, text });
    } else if (block.type === 'tool_use') {
      const id = asString(block.id) ?? `${messageId}:${count}`;
      items = upsert(items, { kind: 'tool', id, name: asString(block.name) ?? 'tool', summary: summarizeToolInput(block.input), input: block.input });
    }
  }
  return { ...state, items, blockCounts, streamingText: '' };
}

function applyUser(state: ChatState, line: Json, message: Json): ChatState {
  const id = asString(line.uuid) ?? `user-${state.items.length}`;
  // The CLI tells the model its reply was cut by a safety classifier; the user only needs to know that.
  if (line.refusalRetry === true) {
    return { ...state, items: upsert(state.items, { kind: 'notice', id, text: 'Reply stopped by a safety classifier.', isClassifier: true }) };
  }
  if (line.isMeta === true) return state;
  // Local command echoes (`/model`, set_model, …): the CLI's bookkeeping, not something the user said.
  if (typeof message.content === 'string' && /^\s*<(local-command-|command-)/.test(message.content)) return state;
  if (typeof message.content === 'string') {
    return { ...state, items: upsert(state.items, { kind: 'user', id, text: stripVaultContext(message.content) }) };
  }
  if (!Array.isArray(message.content)) return state;
  let items = state.items;
  const texts: string[] = [];
  for (const rawBlock of message.content) {
    const block = asObject(rawBlock);
    if (block?.type === 'text') texts.push(asString(block.text) ?? '');
    if (block?.type !== 'tool_result') continue;
    const toolId = asString(block.tool_use_id);
    items = items.map((item) =>
      item.kind === 'tool' && item.id === toolId
        ? { ...item, result: toolResultText(block.content), isError: block.is_error === true }
        : item,
    );
  }
  const text = stripVaultContext(texts.join('\n').trim());
  if (text) items = upsert(items, { kind: 'user', id, text });
  return { ...state, items };
}

function applyStreamEvent(state: ChatState, event: Json): ChatState {
  if (event.type === 'content_block_start') return { ...state, streamingText: '' };
  if (event.type !== 'content_block_delta') return state;
  const delta = asObject(event.delta);
  if (delta?.type !== 'text_delta') return state;
  return { ...state, streamingText: state.streamingText + (asString(delta.text) ?? '') };
}

function applyControlRequest(state: ChatState, line: Json): ChatState {
  const request = asObject(line.request);
  const id = asString(line.request_id);
  if (!request || !id || request.subtype !== 'can_use_tool') return state;
  const toolName = asString(request.display_name) ?? asString(request.tool_name) ?? 'tool';
  const description = asString(request.description) ?? summarizeToolInput(request.input);
  const suggestions = Array.isArray(request.permission_suggestions) ? request.permission_suggestions : [];
  return { ...state, items: upsert(state.items, { kind: 'permission', id, toolName, description, input: request.input, suggestions }) };
}

/** Folds one parsed stream (or transcript) line into the chat. */
export function applyLine(state: ChatState, raw: unknown): ChatState {
  const line = asObject(raw);
  if (!line) return state;
  // Subagent internals: the parent's tool row already stands for them.
  if (line.parent_tool_use_id) return state;
  const message = asObject(line.message);
  switch (line.type) {
    case 'system':
      if (line.subtype === 'init') return { ...state, model: asString(line.model) ?? state.model };
      return state;
    case 'stream_event': {
      const event = asObject(line.event);
      return event ? applyStreamEvent(state, event) : state;
    }
    case 'assistant':
      return message ? applyAssistant(state, message) : state;
    case 'user':
      return message ? applyUser(state, line, message) : state;
    case 'control_request':
      return applyControlRequest(state, line);
    case 'control_response':
      return applyInitializeReply(state, line);
    case 'result': {
      const summary: ChatItem = {
        kind: 'summary',
        id: `summary-${state.items.length}`,
        durationMs: asNumber(line.duration_ms),
        outputTokens: asNumber(asObject(line.usage)?.output_tokens),
        costUsd: asNumber(line.total_cost_usd),
      };
      const done = { ...state, isWorking: false, streamingText: '', items: [...state.items, summary] };
      if (line.is_error !== true) return done;
      const text = asString(line.result) ?? 'The agent stopped with an error.';
      return { ...done, items: [...done.items, { kind: 'notice', id: `result-${state.items.length}`, text }] };
    }
    default:
      return state;
  }
}

function applyInitializeReply(state: ChatState, line: Json): ChatState {
  const response = asObject(line.response);
  if (response?.request_id !== 'auxin-init') return state;
  const raw = asObject(response.response)?.models;
  if (!Array.isArray(raw)) return state;
  const models = raw.flatMap((entry): ModelOption[] => {
    const model = asObject(entry);
    const value = asString(model?.value);
    return value ? [{ value, label: asString(model?.displayName) ?? value }] : [];
  });
  return { ...state, models };
}

/** Parses JSON lines (a transcript file or a stream), skipping bad ones. */
export function applyLines(state: ChatState, text: string): ChatState {
  return text.split('\n').reduce((current, line) => {
    if (!line.trim()) return current;
    try {
      return applyLine(current, JSON.parse(line));
    } catch {
      return current;
    }
  }, state);
}

export function addUserMessage(state: ChatState, id: string, text: string): ChatState {
  return { ...state, isWorking: true, items: [...state.items, { kind: 'user', id, text }] };
}

export function attachRetrieval(state: ChatState, id: string, retrieval: RetrievalTrace): ChatState {
  return {
    ...state,
    items: state.items.map((item) => (item.kind === 'user' && item.id === id ? { ...item, retrieval } : item)),
  };
}

export function addNotice(state: ChatState, text: string): ChatState {
  return { ...state, items: [...state.items, { kind: 'notice', id: `notice-${state.items.length}`, text }] };
}

/** One question from an AskUserQuestion call. */
export interface AgentQuestion {
  question: string;
  header: string;
  options: Array<{ label: string; description: string }>;
  isMultiSelect: boolean;
}

export const ASK_TOOL = 'AskUserQuestion';

/** AskUserQuestion's `questions` input, read defensively. */
export function questionsOf(input: unknown): AgentQuestion[] {
  const questions = asObject(input)?.questions;
  if (!Array.isArray(questions)) return [];
  return questions.flatMap((raw) => {
    const entry = asObject(raw);
    const question = asString(entry?.question);
    if (!entry || !question) return [];
    const options = (Array.isArray(entry.options) ? entry.options : []).flatMap((option) => {
      const label = asString(asObject(option)?.label);
      return label ? [{ label, description: asString(asObject(option)?.description) ?? '' }] : [];
    });
    return [{ question, header: asString(entry.header) ?? '', options, isMultiSelect: entry.multiSelect === true }];
  });
}

/** Marks a question prompt answered (keyed by question text, multi-select labels joined by ", "). */
export function answerQuestions(state: ChatState, id: string, answers: Record<string, string>): ChatState {
  return {
    ...state,
    items: state.items.map((item) => (item.kind === 'permission' && item.id === id ? { ...item, decision: 'allow', answers } : item)),
  };
}

export function decidePermission(state: ChatState, id: string, decision: PermissionDecision): ChatState {
  return {
    ...state,
    items: state.items.map((item) => (item.kind === 'permission' && item.id === id ? { ...item, decision } : item)),
  };
}

// --- Lines Auxin writes to the agent's stdin -------------------------------

/** Sent first: without it, permission prompts are never forwarded to us. */
export function initializeLine(): string {
  return JSON.stringify({ type: 'control_request', request_id: 'auxin-init', request: { subtype: 'initialize' } });
}

export function userLine(text: string): string {
  return JSON.stringify({ type: 'user', message: { role: 'user', content: text } });
}

export function interruptLine(): string {
  return JSON.stringify({ type: 'control_request', request_id: `auxin-interrupt-${Date.now()}`, request: { subtype: 'interrupt' } });
}

/** Switches the model for the next turns; `default` goes back to the account default. */
export function setModelLine(model: string): string {
  return JSON.stringify({ type: 'control_request', request_id: `auxin-model-${Date.now()}`, request: { subtype: 'set_model', model } });
}

/** Claude suggests saving rules to the vault's `.claude/settings.local.json`;
 *  Auxin never writes agent config, so every rule is kept to this session. */
function sessionOnly(suggestions: unknown[]): unknown[] {
  return suggestions.map((suggestion) => ({ ...asObject(suggestion), destination: 'session' }));
}

export function permissionResponseLine(requestId: string, decision: PermissionDecision, input: unknown, suggestions: unknown[] = []): string {
  const response =
    decision === 'deny'
      ? { behavior: 'deny', message: 'The user denied this in Auxin.' }
      : decision === 'allow-always'
        ? { behavior: 'allow', updatedInput: input, updatedPermissions: sessionOnly(suggestions) }
        : { behavior: 'allow', updatedInput: input };
  return JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: requestId, response } });
}

/** Allows AskUserQuestion with the user's answers filled in — the SDK's way of answering it. */
export function questionAnswerLine(requestId: string, input: unknown, answers: Record<string, string>): string {
  const response = { behavior: 'allow', updatedInput: { ...asObject(input), answers } };
  return JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: requestId, response } });
}

/** Any control request Auxin doesn't handle gets an error, so the agent never waits on it. */
export function unsupportedRequestLine(raw: unknown): string | null {
  const line = asObject(raw);
  const request = asObject(line?.request);
  const id = asString(line?.request_id);
  if (line?.type !== 'control_request' || !id || request?.subtype === 'can_use_tool') return null;
  return JSON.stringify({ type: 'control_response', response: { subtype: 'error', request_id: id, error: 'not supported by Auxin' } });
}

/** Tools whose calls show their diff instead of joining a group. */
export const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);

/** Tools that draw their own card (a source: vault, …) and so never join a group. */
export const CARD_TOOLS = new Set([VAULT_SEARCH_TOOL, DB_SCHEMA_TOOL, DB_QUERY_TOOL]);

type SourceKind = 'web' | 'vault' | 'database';

function sourceOf(item: ChatItem): SourceKind | null {
  if (item.kind !== 'tool') return null;
  if (isWebTool(item)) return 'web';
  if (item.name === VAULT_SEARCH_TOOL) return 'vault';
  if (item.name === DB_QUERY_TOOL || item.name === DB_SCHEMA_TOOL) return 'database';
  return null;
}

/** Folds each run of 2+ consecutive non-edit, non-card tool calls into one group row, and each
 *  run of consecutive calls to one source into one source row (one card, however many calls).
 *  A lone vault or database call stays a plain tool row. */
export function groupToolRuns(items: ChatItem[]): ChatRow[] {
  const rows: ChatRow[] = [];
  let run: ToolItem[] = [];
  // Widened on purpose: the flush closures reset it, which TS's narrowing can't see.
  let source = null as { kind: SourceKind; tools: ToolItem[] } | null;
  const flushSource = () => {
    if (!source) return;
    const { kind, tools } = source;
    rows.push(kind !== 'web' && tools.length === 1 ? tools[0] : { kind, id: `${kind}-${tools[0].id}`, tools });
    source = null;
  };
  const flush = () => {
    if (run.length === 1) rows.push(run[0]);
    if (run.length > 1) rows.push({ kind: 'group', id: `group-${run[0].id}`, tools: run });
    run = [];
  };
  for (const item of items) {
    const kind = sourceOf(item);
    if (kind && item.kind === 'tool') {
      flush();
      if (source?.kind !== kind) flushSource();
      source = { kind, tools: [...(source?.tools ?? []), item] };
      continue;
    }
    flushSource();
    if (item.kind === 'tool' && !EDIT_TOOLS.has(item.name)) {
      run = [...run, item];
      continue;
    }
    flush();
    rows.push(item);
  }
  flush();
  flushSource();
  return rows;
}
