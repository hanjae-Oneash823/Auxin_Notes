import { Robot } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { useAgentSessions } from '../agents/agentSessions';
import type { ContextMenuItem } from '../ui/ContextMenu';
import { PresetIcon } from './TerminalPresetBar';
import { buildAgentPrompt, isAgentCommand, type AgentTarget } from './terminalAgentPrompt';
import { isRiskyCommand, useTerminalPresets, type TerminalPreset } from './terminalPresets';

/** Starts `preset` in a new agent session with a prompt about `target`. */
export function askAgentAbout(preset: TerminalPreset, target: AgentTarget): void {
  useAgentSessions.getState().start(preset.command, `${preset.label} · ${target.name}`, buildAgentPrompt(target));
}

/** One item per claude/codex preset (read at call time, so menus see edits). */
export function agentPresetItems(target: AgentTarget): ContextMenuItem[] {
  return useTerminalPresets
    .getState()
    .presets.filter((preset) => isAgentCommand(preset.command))
    .map((preset) => ({
      label: preset.label,
      icon: <PresetIcon command={preset.command} />,
      isRisky: isRiskyCommand(preset.command),
      onSelect: () => askAgentAbout(preset, target),
    }));
}

/** Submenu row for the right-click menus. */
export function agentMenuItem(target: AgentTarget, label = 'ask agent about this'): ContextMenuItem {
  const submenu = agentPresetItems(target);
  if (submenu.length === 0) return { label: 'ask agent (no claude/codex presets)', disabled: true };
  return { label, icon: <Robot size={ICON_SIZE.sm} className="shrink-0" />, submenu };
}
