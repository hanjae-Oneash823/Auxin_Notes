// Launch flags that hand a chat agent Auxin's in-app MCP server (src-tauri/src/commands/agent_mcp.rs).
// Added at spawn time only: the token changes every app launch and must not be saved in `runCommand`.
// Nothing is written to ~/.claude or ~/.codex. agy takes no MCP flags: a bridge registered once in its config
// (src-tauri/src/commands/agy_mcp.rs) reads the endpoint from the env set here. Pure, for `agentMcp.check.ts`.

/** Mirrors the Rust `McpEndpoint`. */
export interface McpEndpoint {
  url: string;
  token: string;
}

const SERVER = 'auxin';
/** Read-only tools, allowed without a permission prompt. */
const TOOLS = ['vault_search', 'db_schema', 'db_query', 'analyze'];

/** Claude names MCP tools `mcp__<server>__<tool>`; Codex items are mapped to the same (codexChat.ts). */
export const auxinToolName = (tool: string) => `mcp__${SERVER}__${tool}`;
export const DB_SCHEMA_TOOL = auxinToolName('db_schema');
export const DB_QUERY_TOOL = auxinToolName('db_query');
export const VAULT_SEARCH_TOOL = auxinToolName('vault_search');

/** Same as terminalAgentPrompt's, which can't load under plain node (extensionless imports). */
const shellQuote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

/** `command` with the server's flags right after the program name, so the user's own flags still come later. */
export function withAuxinMcp(command: string, endpoint: McpEndpoint): string {
  const [program, ...rest] = command.split(' ');
  const authorization = `Bearer ${endpoint.token}`;
  let flags: string[];
  if (program === 'claude') {
    const config = { mcpServers: { [SERVER]: { type: 'http', url: endpoint.url, headers: { Authorization: authorization } } } };
    flags = ['--mcp-config', shellQuote(JSON.stringify(config)), '--allowedTools', TOOLS.map(auxinToolName).join(',')];
  } else if (program === 'codex') {
    // `-c` values are TOML; a JSON string is a valid TOML basic string.
    flags = [
      '-c', shellQuote(`mcp_servers.${SERVER}.url=${JSON.stringify(endpoint.url)}`),
      '-c', shellQuote(`mcp_servers.${SERVER}.http_headers={Authorization=${JSON.stringify(authorization)}}`),
    ];
  } else if (program === 'agy') {
    // Print mode denies unlisted MCP tools; `--settings` allows them for this session only.
    const settings = { permissions: { allow: TOOLS.map((tool) => `mcp(${SERVER}/${tool})`) } };
    const env = [`AUXIN_MCP_URL=${shellQuote(endpoint.url)}`, `AUXIN_MCP_TOKEN=${shellQuote(endpoint.token)}`];
    // `env` keeps the command an `exec`-able program (agent_chat.rs runs `exec {command}`).
    return ['env', ...env, program, '--settings', shellQuote(JSON.stringify(settings)), ...rest].join(' ');
  } else {
    return command;
  }
  return [program, ...flags, ...rest].join(' ');
}
