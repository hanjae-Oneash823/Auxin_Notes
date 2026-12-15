import { useState, type CSSProperties } from 'react';
import { BrandGlyph } from '../layout/BrandGlyph';
import { workspaceLogoHover } from '../layout/workspaces';
import { PresetIcon } from '../terminal/TerminalPresetBar';
import { isRiskyCommand, useTerminalPresets, type TerminalPreset } from '../terminal/terminalPresets';
import { ChatComposer } from './ChatComposer';
import { agentProvider, type AgentProvider } from './agentSessions';
import { PROVIDER_ORDER, parsePick, pickedPreset, skipLabel, type AgentColumn, type NewChatPick } from './newChatPick';

interface NewChatHomeProps {
  vaultRoot?: string;
  /** The current workspace's color (null = none), which the logo lights up in on hover. */
  workspaceColor: string | null;
  /** Starts a session with `text` as its first message. */
  onStart: (command: string, label: string, text: string) => void;
}

/** Topics past this many characters are cut in the session list. */
const TOPIC_LENGTH = 48;
const NO_HISTORY: string[] = [];
const noop = () => {};

function topicFrom(text: string): string {
  const line = text.trim().split('\n')[0];
  return line.length > TOPIC_LENGTH ? `${line.slice(0, TOPIC_LENGTH - 1)}…` : line;
}

/** Marks in the picker, a touch larger than in lists. */
const PICKER_ICON_PX = 16;
const PICK_KEY = 'auxin.newChat.pick';
/** The header is filled with the picked agent's brand color (codex's white softened to off-white). */
const PROVIDER_FILL: Record<AgentProvider, string> = {
  claude: '#d9744a',
  codex: '#d6d0c4',
  agy: '#3f7fe0',
};
/** Dark ink over the bright fill: the light theme's text colors, set on the unpicked tabs and the toggle. The marks read
 *  `--accent-claude` / `--fg-full`, so claude's and codex's marks turn dark too instead of vanishing into their own fill. */
const HEADER_INK = {
  '--fg-faint': 'rgba(20, 22, 26, 0.5)',
  '--fg-muted': 'rgba(20, 22, 26, 0.7)',
  '--fg-prominent': 'rgba(20, 22, 26, 0.9)',
  '--fg-full': '#14161a',
  '--accent-claude': '#14161a',
} as CSSProperties;
/** The picked tab is a dark chip, so its mark keeps its own color; codex's white is pinned so the light theme can't darken it. */
const PICKED_INK = { '--fg-full': '#ffffff' } as CSSProperties;
/** Sits flush in the composer: cancels its padding (px-2.5 pt-2) and follows its corners inside the 2px border. */
const HEADER_CLASS = '-mx-2.5 -mt-2 flex items-center justify-between gap-3 border-b border-black/20 px-2.5 py-1.5 text-fg-faint transition-colors duration-panel ease-panel';

/** One column per agent that has a preset: its first normal and first risky preset.
 *  ponytail: extra presets of the same agent don't show here (still under +); add rows if people keep several. */
function agentGrid(presets: TerminalPreset[]): AgentColumn[] {
  return PROVIDER_ORDER.flatMap((provider) => {
    const own = presets.filter((preset) => agentProvider(preset.command) === provider);
    const column = { provider, normal: own.find((preset) => !isRiskyCommand(preset.command)), risky: own.find((preset) => isRiskyCommand(preset.command)) };
    return column.normal || column.risky ? [column] : [];
  });
}

function savePick(pick: NewChatPick): void {
  try {
    localStorage.setItem(PICK_KEY, JSON.stringify(pick));
  } catch {
    // Forgetting the last pick isn't worth an error.
  }
}

interface AgentPickerProps {
  columns: AgentColumn[];
  pick: NewChatPick;
  picked: TerminalPreset;
  onPick: (pick: NewChatPick) => void;
}

/** Header row: each agent by mark and name, then the DSP / yolo toggle (red while on). */
function AgentPicker({ columns, pick, picked, onPick }: AgentPickerProps) {
  const pickedProvider = agentProvider(picked.command) ?? pick.provider;
  const column = columns.find((candidate) => candidate.provider === pickedProvider);
  const isSkipping = isRiskyCommand(picked.command);
  return (
    <div
      className={HEADER_CLASS}
      style={{
        fontSize: 'var(--font-size-xs)',
        background: PROVIDER_FILL[pickedProvider],
        borderTopLeftRadius: 'calc(var(--radius-chat) - 2px)',
        borderTopRightRadius: 'calc(var(--radius-chat) - 2px)',
      }}
    >
      <span role="radiogroup" aria-label="Agent" className="flex items-center gap-1">
        {columns.map(({ provider }) => (
          <button
            key={provider}
            type="button"
            role="radio"
            aria-checked={provider === pickedProvider}
            onClick={() => onPick({ ...pick, provider })}
            style={provider === pickedProvider ? PICKED_INK : HEADER_INK}
            className={`flex items-center gap-1.5 rounded-row px-2 py-1 transition-colors duration-panel ease-panel ${
              provider === pickedProvider ? 'bg-neutral-800 text-white' : 'text-fg-prominent hover:bg-black/10'
            }`}
          >
            {/* Unpicked marks go flat ink; claude's and codex's already are, agy's colored blobs need the filter. */}
            <span className={provider === pickedProvider ? 'flex' : 'flex brightness-0 opacity-80'}>
              <PresetIcon command={provider} size={PICKER_ICON_PX} />
            </span>
            {provider}
          </button>
        ))}
      </span>
      {column?.normal && column.risky && (
        <button
          type="button"
          aria-pressed={isSkipping}
          style={HEADER_INK}
          title={isSkipping ? `Skips permission prompts: ${picked.command}` : 'Asks before running tools'}
          onClick={() => onPick({ provider: pickedProvider, isSkipping: !isSkipping })}
          // Red on a dark pill: the warning has to read on orange, off-white and blue alike.
          className={`rounded-row px-1.5 py-0.5 ${isSkipping ? 'bg-black/80 text-red-400 hover:text-red-300' : 'text-fg-muted line-through hover:text-fg-prominent'}`}
        >
          [{skipLabel(pickedProvider)}]
        </button>
      )}
    </div>
  );
}

/** Shown when no chat is open: a centered message box that starts one with the picked agent. */
export function NewChatHome({ vaultRoot, workspaceColor, onStart }: NewChatHomeProps) {
  const [spins, setSpins] = useState(0);
  /** The composer's own failures (vault toggle, image paste); there's no chat to post them in yet. */
  const [error, setError] = useState<string | null>(null);
  // Only agents with a chat view; terminal-only presets stay under +.
  const presets = useTerminalPresets((state) => state.presets).filter((preset) => agentProvider(preset.command));
  const [pick, setPick] = useState(() => parsePick(localStorage.getItem(PICK_KEY)));
  const columns = agentGrid(presets);
  const picked = pickedPreset(columns, pick);
  const choose = (next: NewChatPick) => {
    setPick(next);
    savePick(next);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-3 pb-[12vh]">
      <div className="agent-content-column flex w-full flex-col gap-3">
        <button type="button" aria-label="Spin the logo" onClick={() => setSpins((count) => count + 1)} className="group mx-auto mb-1">
          <BrandGlyph
            color="var(--fg-full)"
            hoverColor={workspaceLogoHover(workspaceColor)}
            spinKey={spins}
            className="block h-[45px] w-[60px]"
          />
        </button>
        <h2 className="text-center font-normal text-fg-muted" style={{ fontSize: 'var(--font-size-lg)' }}>
          What are we working on?
        </h2>
        {picked ? (
          <>
            <ChatComposer
              isDisabled={false}
              isWorking={false}
              model={null}
              models={[]}
              modelMenuRequest={0}
              history={NO_HISTORY}
              queued={NO_HISTORY}
              vaultRoot={vaultRoot}
              onSend={(text) => onStart(picked.command, `${picked.label} · ${topicFrom(text)}`, text)}
              onModelChange={noop}
              onStop={noop}
              onCancelQueued={noop}
              onPermissionKey={null}
              onError={setError}
              header={<AgentPicker columns={columns} pick={pick} picked={picked} onPick={choose} />}
            />
            {error && <p role="alert" className="text-center text-fg-muted" style={{ fontSize: 'var(--font-size-xs)' }}>{error}</p>}
          </>
        ) : (
          <p className="text-center text-fg-faint" style={{ fontSize: 'var(--font-size-sm)' }}>
            Add a claude, codex or agy preset in the Terminal layer to chat here.
          </p>
        )}
      </div>
    </div>
  );
}
