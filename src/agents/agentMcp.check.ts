// Runnable check: `node --experimental-strip-types src/agents/agentMcp.check.ts`
import { execFileSync } from 'node:child_process';
import { withAuxinMcp } from './agentMcp.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`agentMcp check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const endpoint = { url: 'http://127.0.0.1:5123/mcp', token: "ab'cd" };
/** The words a POSIX shell splits `command` into, program dropped (runs /bin/sh's printf, no agent). */
const words = (command: string) =>
  execFileSync('/bin/sh', ['-c', `printf '%s\\0' ${command.replace(/^\S+\s*/, '')}`]).toString().split('\0').slice(0, -1);

const claude = withAuxinMcp('claude --dangerously-skip-permissions -p --verbose', endpoint);
equal(claude.startsWith('claude --mcp-config '), true, 'flags go right after the program');
equal(claude.endsWith(' --dangerously-skip-permissions -p --verbose'), true, "the user's flags follow");
const claudeWords = words(claude);
equal(claudeWords[0], '--mcp-config', 'mcp-config first');
equal(JSON.parse(claudeWords[1]), {
  mcpServers: { auxin: { type: 'http', url: endpoint.url, headers: { Authorization: "Bearer ab'cd" } } },
}, 'config survives shell quoting, quote in the token included');
equal(claudeWords.slice(2, 4), ['--allowedTools', 'mcp__auxin__vault_search,mcp__auxin__db_schema,mcp__auxin__db_query,mcp__auxin__analyze'], 'read tools allowed');

const codex = withAuxinMcp('codex app-server --model o3', endpoint);
equal(codex.endsWith(' app-server --model o3'), true, 'subcommand and flags follow');
equal(words(codex), [
  '-c', 'mcp_servers.auxin.url="http://127.0.0.1:5123/mcp"',
  '-c', `mcp_servers.auxin.http_headers={Authorization="Bearer ab'cd"}`,
  'app-server', '--model', 'o3',
], 'codex -c overrides as TOML');

const agy = withAuxinMcp('agy --input-format stream-json -p=', endpoint);
equal(agy.startsWith('env '), true, 'agy gets the endpoint as env, via env so `exec` still works');
const agyWords = words(agy);
equal(agyWords.slice(0, 4), [`AUXIN_MCP_URL=${endpoint.url}`, "AUXIN_MCP_TOKEN=ab'cd", 'agy', '--settings'], 'agy env survives shell quoting');
equal(JSON.parse(agyWords[4]), { permissions: { allow: ['mcp(auxin/vault_search)', 'mcp(auxin/db_schema)', 'mcp(auxin/db_query)', 'mcp(auxin/analyze)'] } }, 'read tools allowed this session');
equal(agyWords.slice(5), ['--input-format', 'stream-json', '-p='], "the user's flags follow");

equal(withAuxinMcp('aider --yes', endpoint), 'aider --yes', 'other agents untouched');
console.log('agentMcp checks passed');
