import type { TerminalPreset } from '../terminal/terminalPresets';
import type { AgentProvider } from './agentSessions';

/** One agent's presets for the new-chat picker: its first normal and first permission-skipping one. */
export interface AgentColumn {
  provider: AgentProvider;
  normal?: TerminalPreset;
  /** The DSP / yolo version. */
  risky?: TerminalPreset;
}

/** What the new-chat view starts: which agent, and whether it skips permission prompts. */
export interface NewChatPick {
  provider: AgentProvider;
  isSkipping: boolean;
}

export const PROVIDER_ORDER: readonly AgentProvider[] = ['claude', 'codex', 'agy'];
export const DEFAULT_PICK: NewChatPick = { provider: 'claude', isSkipping: true };

/** The preset to launch; falls back to the first agent, and to whichever version the agent has. */
export function pickedPreset(columns: AgentColumn[], pick: NewChatPick): TerminalPreset | undefined {
  const column = columns.find((candidate) => candidate.provider === pick.provider) ?? columns[0];
  if (!column) return undefined;
  return (pick.isSkipping ? column.risky : column.normal) ?? column.normal ?? column.risky;
}

/** Codex calls its permission-skipping mode yolo; the others' flag is --dangerously-skip-permissions. */
export function skipLabel(provider: AgentProvider): string {
  return provider === 'codex' ? 'yolo' : 'DSP';
}

/** Reads a saved pick; anything malformed falls back to the default. */
export function parsePick(raw: string | null): NewChatPick {
  try {
    const value: unknown = JSON.parse(raw ?? 'null');
    if (typeof value !== 'object' || value === null) return DEFAULT_PICK;
    const { provider, isSkipping } = value as Partial<NewChatPick>;
    if (!PROVIDER_ORDER.includes(provider as AgentProvider) || typeof isSkipping !== 'boolean') return DEFAULT_PICK;
    return { provider: provider as AgentProvider, isSkipping };
  } catch {
    return DEFAULT_PICK;
  }
}
