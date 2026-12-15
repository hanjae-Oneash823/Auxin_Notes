// Tool calls grouped by what they do, for the chat's tool pills. Pure, for `toolFamilies.check.ts`.

export type ToolFamily = 'read' | 'search' | 'run' | 'web' | 'agent' | 'other';

const FAMILY_OF: Record<string, ToolFamily> = {
  Read: 'read',
  NotebookRead: 'read',
  LS: 'read',
  Grep: 'search',
  Glob: 'search',
  ToolSearch: 'search',
  Bash: 'run',
  BashOutput: 'run',
  KillShell: 'run',
  WebSearch: 'web',
  WebFetch: 'web',
  Task: 'agent',
  Agent: 'agent',
};

/** [finished verb, in-progress verb, noun] per family. */
const PHRASES: Record<ToolFamily, [string, string, string]> = {
  read: ['read', 'reading', 'file'],
  search: ['searched', 'searching', 'pattern'],
  run: ['ran', 'running', 'command'],
  web: ['browsed', 'browsing', 'page'],
  agent: ['ran', 'running', 'agent'],
  other: ['used', 'using', 'tool'],
};

export function familyOf(toolName: string): ToolFamily {
  return FAMILY_OF[toolName] ?? 'other';
}

/** How many calls of each family, in the order the families first appear. */
export function familyCounts(tools: ReadonlyArray<{ name: string }>): Array<{ family: ToolFamily; count: number }> {
  const counts = new Map<ToolFamily, number>();
  for (const tool of tools) {
    const family = familyOf(tool.name);
    counts.set(family, (counts.get(family) ?? 0) + 1);
  }
  return [...counts].map(([family, count]) => ({ family, count }));
}

/** e.g. `read 3 files`, `running 1 command`. */
export function familyPhrase(family: ToolFamily, count: number, isPending: boolean): string {
  const [done, pending, noun] = PHRASES[family];
  return `${isPending ? pending : done} ${count} ${noun}${count === 1 ? '' : 's'}`;
}
