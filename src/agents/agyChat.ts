// Parses Antigravity's stream-json protocol (`agy --input-format stream-json
// --output-format stream-json -p=`) into chat items. One process holds the
// whole conversation: each stdin line is a turn; output is `init`, then
// `step_update`s (text deltas, tool steps), then one `result` per turn.
// Undocumented format: read defensively, ignore the unknown. Pure, so
// `agyChat.check.ts` runs under plain node.
import { addNotice, summarizeToolInput, type ChatItem, type ChatState, type ToolItem } from './chatStream.ts';

type Json = Record<string, unknown>;

const asObject = (value: unknown): Json | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null;
const asString = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const asNumber = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** One turn's message on stdin. agy has no system-prompt flag, so a new conversation's
 *  first turn carries Auxin's chat rules ahead of the user's text. */
export function agyUserLine(text: string, rules?: string): string {
  const content = rules ? `<auxin_chat_rules>\n${rules}\n</auxin_chat_rules>\n\n${text}` : text;
  return JSON.stringify({ event: 'user', message: { role: 'user', content } });
}

/** The conversation id from an `init` (or any) event, for `--conversation` on resume. */
export function agyConversationId(raw: unknown): string | null {
  const line = asObject(raw);
  const body = asObject(line?.[asString(line?.event) ?? '']);
  return asString(line?.conversation_id) ?? asString(body?.conversation_id);
}

/** agy's tools under the names the chat already draws (Bash rows, edit pills, read rows). */
function toolItem(id: string, name: string, parameters: Json, output: string | undefined): ToolItem {
  const path = asString(parameters.Path) ?? asString(parameters.TargetFile) ?? asString(parameters.AbsolutePath) ?? asString(parameters.File);
  const base = { kind: 'tool' as const, id, result: output };
  // agy's web tools as Claude's, so the web card draws them (param case unconfirmed; both read).
  if (name === 'search_web') {
    const query = asString(parameters.query) ?? asString(parameters.Query) ?? '';
    return { ...base, name: 'WebSearch', summary: query, input: { query } };
  }
  if (name === 'read_url_content') {
    const url = asString(parameters.Url) ?? asString(parameters.url) ?? '';
    return { ...base, name: 'WebFetch', summary: url, input: { url } };
  }
  if (name === 'call_mcp_tool') {
    // Claude's name for the same tool (`mcp__auxin__vault_search`), so the vault and database cards render it.
    const server = asString(parameters.ServerName);
    const tool = asString(parameters.ToolName);
    const input = asObject(parameters.Arguments) ?? {};
    if (server && tool) return { ...base, name: `mcp__${server}__${tool}`, summary: summarizeToolInput(input) || tool, input };
  }
  if (name === 'run_command') {
    const command = asString(parameters.CommandLine) ?? '';
    return { ...base, name: 'Bash', summary: command, input: { command } };
  }
  if (path && /^(write|replace|multi_replace)_/.test(name)) {
    return { ...base, name: 'Write', summary: path, input: { file_path: path, content: asString(parameters.CodeContent) ?? '' } };
  }
  if (path && name === 'view_file') return { ...base, name: 'Read', summary: path, input: { file_path: path } };
  const firstString = Object.values(parameters).find((value): value is string => typeof value === 'string') ?? '';
  return { ...base, name, summary: summarizeToolInput(parameters) || firstString, input: parameters };
}

function upsert(items: ChatItem[], item: ChatItem): ChatItem[] {
  return items.some((existing) => existing.id === item.id)
    ? items.map((existing) => (existing.id === item.id ? item : existing))
    : [...items, item];
}

function applyStep(state: ChatState, step: Json): ChatState {
  // Step indexes may restart each turn; the user-message count keeps ids unique.
  const turn = state.items.filter((item) => item.kind === 'user').length;
  const id = `agy-${turn}-${asNumber(step.step_index) ?? state.items.length}`;
  const isDone = step.state === 'DONE';
  if (step.step_type === 'agent_response') {
    const text = state.streamingText + (asString(step.text_delta) ?? '');
    if (!isDone) return { ...state, isWorking: true, streamingText: text };
    const items = text.trim() ? upsert(state.items, { kind: 'text', id, text: text.trimEnd() }) : state.items;
    return { ...state, items, streamingText: '' };
  }
  if (step.step_type === 'tool') {
    const info = asObject(step.tool_info) ?? {};
    const name = asString(step.tool_name) ?? asString(info.name) ?? 'tool';
    const parameters = asObject(info.parameters) ?? {};
    // agy reads its MCP tool descriptions before calling a tool: its bookkeeping, not the user's files.
    if (/\/\.gemini\/antigravity-cli\/mcp\//.test(asString(parameters.Path) ?? '')) return { ...state, isWorking: true };
    // A failed step (a denied permission, say) ends with its error instead of spinning.
    const error = step.state === 'ERROR' ? (asString(asObject(info.error)?.message) ?? 'Tool failed.') : undefined;
    const output = isDone ? (asString(info.output) ?? '') : error;
    return { ...state, isWorking: true, items: upsert(state.items, toolItem(id, name, parameters, output)) };
  }
  return state;
}

/** Tools whose results feed a card (vault, database, web). */
const CARD_RESULT_TOOLS = new Set(['call_mcp_tool', 'search_web', 'read_url_content']);

/** agy leaves a long tool result (~8 KB+) out of the stream and saves it to a file (agy_mcp.rs
 *  `agy_step_output`). The step index of such a card tool's call, so its card can still get its data. */
export function agySpilledStep(raw: unknown): number | null {
  const step = asObject(asObject(raw)?.step_update);
  const info = asObject(step?.tool_info);
  if (step?.state !== 'DONE' || !CARD_RESULT_TOOLS.has(asString(step.tool_name) ?? '') || asString(info?.output)) return null;
  return asNumber(step.step_index);
}

/** The latest tool row from step `stepIndex` that still has an empty result, filled with `output`. */
export function fillAgyToolResult(state: ChatState, stepIndex: number, output: string): ChatState {
  const target = [...state.items].reverse().find((item) => item.kind === 'tool' && item.result === '' && item.id.endsWith(`-${stepIndex}`));
  if (!target) return state;
  return { ...state, items: state.items.map((item) => (item === target ? { ...item, result: output } : item)) };
}

function applyResult(state: ChatState, result: Json): ChatState {
  const durationSeconds = asNumber(result.duration_seconds);
  const summary: ChatItem = {
    kind: 'summary',
    id: `summary-${state.items.length}`,
    durationMs: durationSeconds === null ? null : Math.round(durationSeconds * 1000),
    outputTokens: asNumber(asObject(result.usage)?.output_tokens),
    costUsd: null,
  };
  const done = { ...state, isWorking: false, streamingText: '', items: [...state.items, summary] };
  if (result.status === 'SUCCESS') return done;
  return addNotice(done, asString(result.error) || 'The agent stopped with an error.');
}

export function applyAgyLine(state: ChatState, raw: unknown): ChatState {
  const line = asObject(raw);
  if (!line) return state;
  if (line.event === 'step_update') {
    const step = asObject(line.step_update);
    return step ? applyStep(state, step) : state;
  }
  if (line.event === 'result') {
    const result = asObject(line.result);
    return result ? applyResult(state, result) : state;
  }
  return state;
}
