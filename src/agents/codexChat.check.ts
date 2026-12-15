import { EMPTY_CHAT, addUserMessage } from './chatStream.ts';
import { applyCodexItem, codexItem, codexTurn, finishCodexTurn } from './codexChat.ts';

function equal(actual: unknown, expected: unknown): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const prompt = 'first line\nsecond line';
const request = codexTurn('thread-id', prompt, null);
equal(request.includes('\n'), false);
equal(JSON.parse(request).params.input[0].text, prompt);

let state = addUserMessage(EMPTY_CHAT, 'local-1', prompt);
const user = { type: 'userMessage', id: 'user-id', content: [{ type: 'text', text: prompt }] };
equal(codexItem(user), { kind: 'user', id: 'user-id', text: prompt });
equal(applyCodexItem(state, user, true), state);

const command = { type: 'commandExecution', id: 'command-id', command: 'pwd' };
state = applyCodexItem(state, command, false);
state = applyCodexItem(state, { ...command, aggregatedOutput: '/vault' }, true);
equal(state.items.length, 2);
equal(state.items[1].kind === 'tool' && state.items[1].result, '/vault');

state = applyCodexItem({ ...state, streamingText: 'Hello' }, { type: 'agentMessage', id: 'reply', text: 'Hello!' }, true);
equal(state.streamingText, '');
equal(state.items[2], { kind: 'text', id: 'reply', text: 'Hello!' });
equal(finishCodexTurn(state).isWorking, false);

// MCP calls get Claude's tool name and their text result.
const mcp = { type: 'mcpToolCall', id: 'mcp-id', server: 'auxin', tool: 'vault_search', arguments: { query: 'q' }, status: 'completed', result: { content: [{ type: 'text', text: '{"hits":[]}' }] } };
equal(codexItem(mcp), { kind: 'tool', id: 'mcp-id', name: 'mcp__auxin__vault_search', summary: '', input: { query: 'q' }, isError: false, result: '{"hits":[]}' });
equal((codexItem({ ...mcp, status: 'inProgress', result: null }, false) as { result?: string }).result, undefined); // still running
equal((codexItem({ ...mcp, status: 'failed', result: null, error: { message: 'boom' } }) as { result?: string; isError?: boolean }), { kind: 'tool', id: 'mcp-id', name: 'mcp__auxin__vault_search', summary: '', input: { query: 'q' }, isError: true, result: 'boom' });
