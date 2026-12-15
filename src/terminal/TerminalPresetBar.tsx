import { useId, useState } from 'react';
import { Plus } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { siClaude } from 'simple-icons';
import { ContextMenu } from '../ui/ContextMenu';
import { ANTIGRAVITY_BLOBS, ANTIGRAVITY_ICON, OPENAI_ICON } from './agentIcons';
import { launchTerminalCommand, type TerminalStatus } from './terminalLaunch';
import { isRiskyCommand, useTerminalPresets, type TerminalPreset } from './terminalPresets';

/** Default mark size in lists and chips. */
const ICON_SIZE_PX = 15;
/** Softens the Antigravity blobs into the logo's gradient (viewBox units). */
const ANTIGRAVITY_BLUR = 1.6;

/** Each agent's mark and color, matched on the command's first word. */
const AGENT_MARKS: ReadonlyArray<{ pattern: RegExp; viewBox: string; path: string; color: string }> = [
  { pattern: /^claude(\s|$)/, viewBox: '0 0 24 24', path: siClaude.path, color: 'var(--accent-claude)' },
  // OpenAI's mark is monochrome: the foreground (white in dark mode).
  { pattern: /^codex(\s|$)/, ...OPENAI_ICON, color: 'var(--fg-full)' },
];

/** Antigravity's "A" in its original colors: the blobs clipped to the letter and blurred. */
function AntigravityMark({ size }: { size: number }) {
  // `useId` can contain `:`, which breaks `url(#…)` references.
  const id = `agy${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg viewBox={ANTIGRAVITY_ICON.viewBox} width={size} height={size} aria-hidden className="shrink-0">
      <defs>
        <clipPath id={`${id}-a`}>
          <path d={ANTIGRAVITY_ICON.path} clipRule="evenodd" />
        </clipPath>
        <filter id={`${id}-blur`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation={ANTIGRAVITY_BLUR} />
        </filter>
      </defs>
      <g clipPath={`url(#${id}-a)`}>
        <path d={ANTIGRAVITY_ICON.path} fill="#3186FF" />
        <g filter={`url(#${id}-blur)`}>
          {ANTIGRAVITY_BLOBS.map((blob) => <path key={blob.d} d={blob.d} fill={blob.fill} />)}
        </g>
      </g>
    </svg>
  );
}

/** Brand icon for presets that launch a known agent (so `claude --continue` and
 *  user-added variants get it too). Marks keep their color on the risky (red) chips. */
export function PresetIcon({ command, size = ICON_SIZE_PX }: { command: string; size?: number }) {
  if (/^agy(\s|$)/.test(command)) return <AntigravityMark size={size} />;
  const mark = AGENT_MARKS.find(({ pattern }) => pattern.test(command));
  if (!mark) return null;
  return (
    <svg viewBox={mark.viewBox} width={size} height={size} aria-hidden className="shrink-0">
      <path d={mark.path} fill={mark.color} />
    </svg>
  );
}

interface PresetBarProps {
  status: TerminalStatus;
}

interface PresetFormProps {
  initial: { label: string; command: string };
  onSave: (label: string, command: string) => void;
  onCancel: () => void;
}

/** Inline add/edit form: command + label, Enter saves, Esc cancels. */
function PresetForm({ initial, onSave, onCancel }: PresetFormProps) {
  const [label, setLabel] = useState(initial.label);
  const [command, setCommand] = useState(initial.command);

  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'Escape') onCancel();
    if (event.key === 'Enter' && command.trim()) onSave(label, command);
  }

  const inputClass = 'w-full rounded-row bg-bg px-2 py-1 text-fg-prominent outline-none placeholder:text-fg-faint';
  return (
    <div className="flex flex-col gap-1 px-1 pb-1">
      <input
        autoFocus
        value={command}
        onChange={(event) => setCommand(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="command, e.g. claude --continue"
        className={inputClass}
        style={{ fontSize: 'var(--font-size-sm)' }}
      />
      <input
        value={label}
        onChange={(event) => setLabel(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="label (optional)"
        className={inputClass}
        style={{ fontSize: 'var(--font-size-sm)' }}
      />
      <div className="flex justify-end gap-2" style={{ fontSize: 'var(--font-size-xs)' }}>
        <button type="button" onClick={onCancel} className="text-fg-faint hover:text-fg-prominent">
          [cancel]
        </button>
        <button
          type="button"
          disabled={!command.trim()}
          onClick={() => onSave(label, command)}
          className="text-fg-muted enabled:hover:text-accent-neon-green disabled:opacity-40"
        >
          [save]
        </button>
      </div>
    </div>
  );
}

/** One-click launchers for the terminal: each chip types its command into the
 *  shell. Disabled while a program is running (typing then would go into that
 *  program). Right-click a chip to edit or delete it; `+` adds one. */
export function TerminalPresetBar({ status }: PresetBarProps) {
  const presets = useTerminalPresets((state) => state.presets);
  const { add, update, remove, reset } = useTerminalPresets.getState();
  // `null`: closed · 'new': adding · a preset: editing it.
  const [form, setForm] = useState<TerminalPreset | 'new' | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; preset: TerminalPreset | null } | null>(null);
  const isBusy = status === 'busy';

  return (
    <div
      className="px-1 pb-1"
      onContextMenu={(event) => {
        // Empty space in the bar: offer the reset.
        event.preventDefault();
        setMenu({ x: event.clientX, y: event.clientY, preset: null });
      }}
    >
      <div className="flex flex-wrap items-center gap-1">
        {presets.map((preset) => {
          const isRisky = isRiskyCommand(preset.command);
          return (
            <button
              key={preset.id}
              type="button"
              disabled={isBusy}
              title={isBusy ? 'a program is already running in the terminal' : preset.command}
              onClick={() => void launchTerminalCommand(preset.command)}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setMenu({ x: event.clientX, y: event.clientY, preset });
              }}
              className={`flex items-center gap-1 rounded-row border px-1.5 py-0.5 transition-colors duration-panel ease-panel disabled:cursor-default disabled:opacity-40 ${
                isRisky
                  ? 'border-red-400/50 text-red-400 enabled:hover:bg-red-400 enabled:hover:text-black'
                  : 'border-border text-fg-muted enabled:hover:border-border-strong enabled:hover:text-fg-prominent'
              }`}
              style={{ fontSize: 'var(--font-size-xs)' }}
            >
              <PresetIcon command={preset.command} />
              {preset.label}
            </button>
          );
        })}
        <button
          type="button"
          title="add a preset"
          aria-label="add a preset"
          onClick={() => setForm('new')}
          className="flex h-5 w-5 items-center justify-center rounded-row text-fg-faint transition-colors duration-panel ease-panel hover:bg-border-subtle hover:text-fg-prominent"
        >
          <Plus size={ICON_SIZE.sm} />
        </button>
      </div>
      {form && (
        <div className="mt-1">
          <PresetForm
            initial={form === 'new' ? { label: '', command: '' } : form}
            onCancel={() => setForm(null)}
            onSave={(label, command) => {
              if (form === 'new') add(label, command);
              else update(form.id, label, command);
              setForm(null);
            }}
          />
        </div>
      )}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={
            menu.preset
              ? [
                  { label: 'edit', onSelect: () => setForm(menu.preset) },
                  { label: 'delete', onSelect: () => remove(menu.preset!.id), danger: true },
                ]
              : [{ label: 'reset to defaults', onSelect: reset }]
          }
        />
      )}
    </div>
  );
}
