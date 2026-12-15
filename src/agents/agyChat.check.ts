// Runnable check: `node --experimental-strip-types src/agents/agyChat.check.ts`
// Lines are trimmed from a real `agy` stream-json run.
import { EMPTY_CHAT, addUserMessage, type ChatState } from './chatStream.ts';
import { agyConversationId, agySpilledStep, agyUserLine, applyAgyLine, fillAgyToolResult } from './agyChat.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`agyChat check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const C = 'cccd3bf6-6ee8-430a-b6cb-b7e3127ac54a';
const step = (fields: object) => ({ event: 'step_update', step_update: { conversation_id: C, ...fields } });
const lines: unknown[] = [
  { event: 'init', conversation_id: C, init: { cwd: '/tmp' } },
  step({ step_index: 0, state: 'DONE', step_type: 'user_input' }),
  step({ step_index: 1, state: 'DONE', step_type: 'agent_response' }),
  step({ step_index: 2, state: 'ACTIVE', step_type: 'tool', tool_name: 'run_command', tool_info: { name: 'run_command', parameters: { CommandLine: 'ls' } } }),
  step({ step_index: 2, state: 'DONE', step_type: 'tool', tool_name: 'run_command', tool_info: { name: 'run_command', parameters: { CommandLine: 'ls' }, output: 'No output.' } }),
  step({ step_index: 3, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'h' }),
  step({ step_index: 3, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'i' }),
  step({ step_index: 3, state: 'DONE', step_type: 'agent_response', text_delta: '\n' }),
  { event: 'result', result: { conversation_id: C, status: 'SUCCESS', duration_seconds: 9.7, usage: { output_tokens: 120 } } },
];

equal(JSON.parse(agyUserLine('hi')), { event: 'user', message: { role: 'user', content: 'hi' } }, 'user line shape');
equal(
  JSON.parse(agyUserLine('hi', 'be brief')).message.content,
  '<auxin_chat_rules>\nbe brief\n</auxin_chat_rules>\n\nhi',
  'first turn carries the rules ahead of the text',
);
equal(agyConversationId(lines[0]), C, 'conversation id from init');
equal(agyConversationId(lines[3]), C, 'conversation id from a step');

let state: ChatState = addUserMessage(EMPTY_CHAT, 'local-1', 'go');
state = lines.slice(0, 6).reduce<ChatState>(applyAgyLine, state);
equal(state.streamingText, 'h', 'text streams before its step is done');
equal(state.isWorking, true, 'working mid-turn');
state = lines.slice(6).reduce<ChatState>(applyAgyLine, state);

equal(state.items.map((item) => item.kind), ['user', 'tool', 'text', 'summary'], 'one tool row, one reply, one summary');
const tool = state.items[1];
equal(tool.kind === 'tool' && [tool.name, tool.summary, tool.result], ['Bash', 'ls', 'No output.'], 'run_command shows as Bash with its output');
equal(state.items[2].kind === 'text' && state.items[2].text, 'hi', 'reply text joined and trimmed');
equal(state.items[3].kind === 'summary' && state.items[3].durationMs, 9700, 'duration in ms');
equal([state.isWorking, state.streamingText], [false, ''], 'idle after result');

// A second turn reusing step indexes must not overwrite the first turn's rows.
let next = addUserMessage(state, 'local-2', 'again');
next = [lines[6], lines[7], lines[8]].reduce<ChatState>(applyAgyLine, next);
equal(next.items.filter((item) => item.kind === 'text').length, 2, 'new turn adds, not replaces');

const failed = applyAgyLine(EMPTY_CHAT, { event: 'result', result: { status: 'ERROR', error: 'boom' } });
equal(failed.items.map((item) => item.kind), ['summary', 'notice'], 'error result adds a notice');

const write = applyAgyLine(EMPTY_CHAT, step({ step_index: 2, state: 'DONE', step_type: 'tool', tool_name: 'write_file', tool_info: { parameters: { Path: '/a.txt' } } }));
equal(write.items[0].kind === 'tool' && write.items[0].name, 'Write', 'file writes show as edit pills');

// MCP calls, trimmed from a real run: agy's generic `call_mcp_tool` becomes Claude's tool name so the cards render.
const mcp = { name: 'call_mcp_tool', parameters: { Arguments: { k: 2, query: 'lab notebook' }, ServerName: 'auxin', ToolName: 'vault_search' } };
const searched = applyAgyLine(EMPTY_CHAT, step({ step_index: 4, state: 'DONE', step_type: 'tool', tool_name: 'call_mcp_tool', tool_info: { ...mcp, output: '{"query":"lab notebook","hits":[]}' } }));
const search = searched.items[0];
equal(search.kind === 'tool' && [search.name, search.summary, search.input, search.result],
  ['mcp__auxin__vault_search', 'lab notebook', { k: 2, query: 'lab notebook' }, '{"query":"lab notebook","hits":[]}'], 'call_mcp_tool maps to mcp__auxin__vault_search');
const denied = applyAgyLine(EMPTY_CHAT, step({ step_index: 4, state: 'ERROR', step_type: 'tool', tool_name: 'call_mcp_tool', tool_info: { ...mcp, error: { type: 'TOOL_ERROR', message: 'permission check failed' } } }));
equal(denied.items[0].kind === 'tool' && denied.items[0].result, 'permission check failed', 'a failed tool step ends with its error');

// A long result is left out of the stream; the row is filled once the saved file is read.
const spilledLine = step({ step_index: 5, state: 'DONE', step_type: 'tool', tool_name: 'call_mcp_tool', tool_info: mcp });
equal([agySpilledStep(spilledLine), agySpilledStep(lines[4])], [5, null], 'spilled MCP step found, others ignored');
const filled = fillAgyToolResult(applyAgyLine(EMPTY_CHAT, spilledLine), 5, '{"hits":[]}');
equal(filled.items[0].kind === 'tool' && filled.items[0].result, '{"hits":[]}', 'spilled result filled in');

const web = [
  { tool_name: 'search_web', tool_info: { parameters: { query: 'jason mraz' } } },
  { tool_name: 'read_url_content', tool_info: { parameters: { Url: 'https://example.com/a' } } },
].reduce<ChatState>((chat, fields, i) => applyAgyLine(chat, step({ step_index: 10 + i, state: 'DONE', step_type: 'tool', ...fields })), EMPTY_CHAT);
equal(agySpilledStep(step({ step_index: 10, state: 'DONE', step_type: 'tool', tool_name: 'search_web', tool_info: {} })), 10, 'long web results are fetched too');
equal(web.items.map((item) => item.kind === 'tool' && [item.name, item.summary]), [['WebSearch', 'jason mraz'], ['WebFetch', 'https://example.com/a']], 'agy web tools show as the web card');

const lookup = applyAgyLine(EMPTY_CHAT, step({ step_index: 2, state: 'DONE', step_type: 'tool', tool_name: 'read_file', tool_info: { parameters: { Path: '/Users/x/.gemini/antigravity-cli/mcp/auxin/vault_search.json' } } }));
equal(lookup.items.length, 0, "agy's own MCP description reads are hidden");

console.log('agyChat check passed');
