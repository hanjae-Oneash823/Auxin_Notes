// Runnable check for the chat stream parser: `node --experimental-strip-types src/agents/chatStream.check.ts`
// Lines are trimmed copies of real `claude -p --output-format stream-json` output.
import { EMPTY_CHAT, addUserMessage, questionAnswerLine, questionsOf, applyLines, groupToolRuns, permissionResponseLine, unsupportedRequestLine, type ChatItem } from './chatStream.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`chatStream check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const stream = [
  '{"type":"system","subtype":"init","model":"claude-haiku-5-5","session_id":"s"}',
  '{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"thinking"}}}',
  '{"type":"assistant","message":{"id":"m1","content":[{"type":"thinking","thinking":"hm"}]},"parent_tool_use_id":null}',
  '{"type":"assistant","message":{"id":"m1","content":[{"type":"tool_use","id":"t1","name":"Read","input":{"file_path":"/v/note.md"}}]},"parent_tool_use_id":null}',
  '{"type":"user","message":{"role":"user","content":[{"tool_use_id":"t1","type":"tool_result","content":"1\\thello"}]},"parent_tool_use_id":null,"uuid":"u1"}',
  '{"type":"control_request","request_id":"r1","request":{"subtype":"can_use_tool","tool_name":"Bash","display_name":"Bash","input":{"command":"touch x"},"description":"Create x"}}',
  '{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Do"}}}',
  '{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"ne."}}}',
  'not json at all',
].join('\n');

const midStream = applyLines(addUserMessage(EMPTY_CHAT, 'local-1', 'read it'), stream);
equal(midStream.model, 'claude-haiku-5-5', 'init sets the model');
equal(midStream.streamingText, 'Done.', 'text deltas accumulate');
equal(midStream.isWorking, true, 'still working until the result line');
equal(
  midStream.items.map((item) => item.kind),
  ['user', 'tool', 'permission'],
  'thinking is hidden; tool and permission rows appear in order',
);
equal(
  midStream.items[1],
  { kind: 'tool', id: 't1', name: 'Read', summary: '/v/note.md', input: { file_path: '/v/note.md' }, result: '1\thello', isError: false },
  'tool result attaches to its call',
);

const finished = applyLines(
  midStream,
  [
    '{"type":"assistant","message":{"id":"m2","content":[{"type":"text","text":"Done."}]},"parent_tool_use_id":null}',
    '{"type":"assistant","message":{"id":"sub","content":[{"type":"text","text":"subagent chatter"}]},"parent_tool_use_id":"t9"}',
    '{"type":"result","subtype":"success","is_error":false,"result":"Done.","duration_ms":13249,"total_cost_usd":0.0134,"usage":{"output_tokens":1001}}',
  ].join('\n'),
);
equal(finished.streamingText, '', 'final block replaces the streaming text');
equal(finished.isWorking, false, 'result ends the turn');
equal(finished.items[finished.items.length - 2], { kind: 'text', id: 'm2:0', text: 'Done.' }, 'reply text is kept; subagent text is not');
equal(
  finished.items[finished.items.length - 1],
  { kind: 'summary', id: 'summary-4', durationMs: 13249, outputTokens: 1001, costUsd: 0.0134 },
  'result adds a turn summary',
);

// Permission suggestions are kept, and "always allow" scopes them to the session.
const permission = midStream.items[2];
equal(permission.kind === 'permission' && permission.suggestions, [], 'no suggestions on this request');
equal(
  JSON.parse(permissionResponseLine('r1', 'allow-always', { command: 'x' }, [{ type: 'addRules', destination: 'localSettings' }])).response.response,
  { behavior: 'allow', updatedInput: { command: 'x' }, updatedPermissions: [{ type: 'addRules', destination: 'session' }] },
  'always-allow never writes settings files',
);

// Runs of 2+ non-edit tools fold into a group; edits and single tools stay rows.
const tool = (id: string, name: string): ChatItem => ({ kind: 'tool', id, name, summary: '', input: {} });
equal(
  groupToolRuns([tool('a', 'Read'), tool('b', 'Bash'), tool('c', 'Edit'), tool('d', 'Read'), { kind: 'text', id: 'x', text: 'hi' }]).map((row) =>
    row.kind === 'group' ? row.tools.map((t) => t.id).join('+') : row.id,
  ),
  ['a+b', 'c', 'd', 'x'],
  'tool runs group around edits and text',
);

// A transcript replays typed prompts as plain-string user content; meta lines are skipped.
const transcript = applyLines(
  EMPTY_CHAT,
  [
    '{"type":"queue-operation"}',
    '{"type":"user","isMeta":true,"message":{"role":"user","content":"<injected>"},"uuid":"meta"}',
    '{"type":"user","message":{"role":"user","content":"hello"},"uuid":"u0"}',
  ].join('\n'),
);
equal(transcript.items, [{ kind: 'user', id: 'u0', text: 'hello' }], 'transcript user prompts load');

// The CLI's refusal-retry note to the model shows as a notice, not as the user's message.
const refused = applyLines(
  EMPTY_CHAT,
  '{"type":"user","refusalRetry":true,"message":{"role":"user","content":"Your response above was stopped…"},"uuid":"r"}',
);
equal(refused.items.map((item) => item.kind === 'notice' && item.isClassifier), [true], 'refusal retry note is a classifier notice');

// set_model (and other local commands) echo their output as user lines; they aren't the user's messages.
const echoed = applyLines(
  EMPTY_CHAT,
  '{"type":"user","message":{"role":"user","content":"<local-command-stdout>Set model to `opus`</local-command-stdout>"},"uuid":"e"}',
);
equal(echoed.items, [], 'local command output is hidden');

// The initialize reply lists the models this CLI can switch to.
const initialized = applyLines(
  EMPTY_CHAT,
  '{"type":"control_response","response":{"subtype":"success","request_id":"auxin-init","response":{"models":[{"value":"opus","displayName":"Opus 5.5"},{"value":"claude-opus-5","displayName":"Opus 5"},{"displayName":"no value"}]}}}',
);
equal(initialized.models, [{ value: 'opus', label: 'Opus 5.5' }, { value: 'claude-opus-5', label: 'Opus 5' }], 'initialize reply lists models');

equal(unsupportedRequestLine({ type: 'control_request', request_id: 'r1', request: { subtype: 'can_use_tool' } }), null, 'permission requests are answered by the UI');
equal(
  JSON.parse(unsupportedRequestLine({ type: 'control_request', request_id: 'r2', request: { subtype: 'hook_callback' } }) ?? '{}').response.request_id,
  'r2',
  'other control requests get an error reply',
);

// AskUserQuestion: questions parse; the answer goes back as allow + updatedInput.answers.
const askInput = { questions: [{ question: 'How long?', header: 'Length', multiSelect: false, options: [{ label: '~15 min', description: '45 s/slide' }, { nope: 1 }] }, { header: 'no question' }] };
equal(questionsOf(askInput), [{ question: 'How long?', header: 'Length', options: [{ label: '~15 min', description: '45 s/slide' }], isMultiSelect: false }], 'questions parse');
equal(
  JSON.parse(questionAnswerLine('q1', askInput, { 'How long?': '~15 min' })).response.response.updatedInput.answers,
  { 'How long?': '~15 min' },
  'answers ride on updatedInput',
);

// A resumed transcript shows what the user typed, not the <vault_context> sent with it.
const ragLine = JSON.stringify({ type: 'user', uuid: 'u9', message: { role: 'user', content: '<vault_context>\n<source path="a.md" locator="">x</source>\n</vault_context>\n\n옥신?' } });
equal(applyLines(EMPTY_CHAT, ragLine).items, [{ kind: 'user', id: 'u9', text: '옥신?' }], 'vault context is stripped from transcripts');

console.log('chatStream check passed');

// Source tools draw their own card, so they split a run instead of joining its group.
{
  const tool = (id: string, name: string) => ({ kind: 'tool' as const, id, name, summary: '', input: {} });
  const rows = groupToolRuns([tool('a', 'Read'), tool('b', 'Grep'), tool('v', 'mcp__auxin__vault_search'), tool('c', 'Read')]);
  if (JSON.stringify(rows.map((row) => row.kind)) !== JSON.stringify(['group', 'tool', 'tool'])) throw new Error(`vault_search grouped: ${JSON.stringify(rows)}`);
}

// Consecutive calls to one source become one row; a different source or text splits the run.
{
  const tool = (id: string, name: string) => ({ kind: 'tool' as const, id, name, summary: '', input: {} });
  const rows = groupToolRuns([
    tool('s', 'mcp__auxin__db_schema'), tool('q1', 'mcp__auxin__db_query'), tool('q2', 'mcp__auxin__db_query'),
    tool('v1', 'mcp__auxin__vault_search'), tool('v2', 'mcp__auxin__vault_search'),
    { kind: 'text', id: 't', text: 'so' }, tool('q3', 'mcp__auxin__db_query'),
  ]);
  const shape = rows.map((row) => ('tools' in row ? `${row.kind}:${row.tools.length}` : row.kind));
  if (JSON.stringify(shape) !== JSON.stringify(['database:3', 'vault:2', 'text', 'tool'])) throw new Error(`source runs: ${JSON.stringify(shape)}`);
}
