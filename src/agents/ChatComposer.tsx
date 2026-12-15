import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { getPastedImageFile, savePastedImageForTerminal } from '../terminal/terminalImagePaste';
import { PlannerSelect, type SelectGroup, type SelectOption } from '../planner/PlannerSelect';
import type { ModelOption, PermissionDecision } from './chatStream';
import { useSettingsStore } from '../app/settings/settingsStore';
import { backfillRagIndex } from '../rag/ragIndex';
import { RagStatusLine } from '../rag/RagStatusLine';
import { useRagMapStore } from '../rag/ragMapStore';

const TEXT_STYLE = { fontSize: 'var(--font-size-sm)' };
const SMALL_STYLE = { fontSize: 'var(--font-size-xs)' };
const MAX_HEIGHT_PX = 220;
/** Tier colors: the app's accents, strongest tier first. `default` stays neutral — what it points to changes. */
const TIER_COLORS: [RegExp, string][] = [
  [/fable/i, 'var(--accent-lab)'],
  [/opus/i, 'var(--accent-trash)'],
  [/sonnet/i, 'var(--accent-link)'],
  [/haiku/i, 'var(--accent-tag)'],
];

function withTierColor(option: SelectOption): SelectOption {
  const match = TIER_COLORS.find(([pattern]) => pattern.test(`${option.value} ${option.label}`));
  return match ? { ...option, color: match[1] } : option;
}

/** The CLI's models in two groups: its aliases (latest of each family) and pinned older versions.
 *  A running full id that matches neither (e.g. `claude-opus-5-5` behind `opus`) heads the list. */
function modelGroups(model: string, models: ModelOption[]): SelectGroup[] {
  const latest = models.filter((option) => !option.value.startsWith('claude-'));
  const older = models.filter((option) => option.value.startsWith('claude-'));
  const isListed = models.some((option) => option.value === model);
  const groups = [
    ...(isListed ? [] : [{ label: 'current', options: [{ value: model, label: model }] }]),
    { label: 'latest', options: latest },
    ...(older.length > 0 ? [{ label: 'older versions', options: older }] : []),
  ];
  return groups.map((group) => ({ ...group, options: group.options.map(withTierColor) }));
}
const PERMISSION_KEYS: Record<string, PermissionDecision> = { y: 'allow', a: 'allow-always', n: 'deny' };

interface ChatComposerProps {
  isDisabled: boolean;
  isWorking: boolean;
  model: string | null;
  /** Models the CLI offers (empty until its initialize reply arrives). */
  models: ModelOption[];
  /** Bumped to open the model picker from the chat (classifier notices). */
  modelMenuRequest: number;
  /** Earlier user messages, oldest first — Up/Down recall them. */
  history: string[];
  /** Messages waiting for the current turn to finish. */
  queued: string[];
  vaultRoot?: string;
  onSend: (text: string) => void;
  onModelChange: (model: string) => void;
  onStop: () => void;
  onCancelQueued: (index: number) => void;
  /** Set while a permission prompt waits: y / a / n in an empty composer answer it. */
  onPermissionKey: ((decision: PermissionDecision) => void) | null;
  onError: (message: string) => void;
  /** A row above the message box (the new-chat view's agent picker). */
  header?: ReactNode;
}

function isTypingElsewhere(textarea: HTMLTextAreaElement): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === textarea) return false;
  return active.isContentEditable || active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
}

/** Message box: grows with its text, recalls history, queues while the agent works. */
export function ChatComposer(props: ChatComposerProps) {
  const { isDisabled, isWorking, model, models, modelMenuRequest, history, queued, vaultRoot, onSend, onModelChange, onStop, onCancelQueued, onPermissionKey, onError, header } = props;
  const [draft, setDraft] = useState('');
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isRagEnabled = useSettingsStore((state) => state.isRagEnabled);
  const setRagEnabled = useSettingsStore((state) => state.setRagEnabled);
  const isMapOpen = useRagMapStore((state) => state.isOpen);
  const setMapOpen = useRagMapStore((state) => state.setOpen);

  function toggleRag() {
    const next = !isRagEnabled;
    setRagEnabled(next)
      // Indexing was paused while off: catch up on what changed meanwhile.
      .then(() => (next && vaultRoot ? backfillRagIndex(vaultRoot) : undefined))
      .catch((error: unknown) => onError(`Couldn't switch vault search: ${String(error)}`));
  }

  // An answer just finished: put the cursor back in the box, unless the reader is typing
  // elsewhere (a note, another field) or this chat is hidden (kept mounted in the background).
  const wasWorking = useRef(isWorking);
  useEffect(() => {
    const hasFinished = wasWorking.current && !isWorking;
    wasWorking.current = isWorking;
    const textarea = textareaRef.current;
    if (!hasFinished || isDisabled || !textarea || textarea.offsetParent === null) return;
    if (isTypingElsewhere(textarea)) return;
    textarea.focus({ preventScroll: true });
  }, [isWorking, isDisabled]);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [draft]);

  function submit() {
    const text = draft.trim();
    if (!text || isDisabled) return;
    setDraft('');
    setHistoryIndex(null);
    onSend(text);
  }

  function recall(index: number | null) {
    setHistoryIndex(index);
    setDraft(index === null ? '' : history[index]);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Korean/Japanese input: keys confirm the composed syllable, not commands.
    if (event.nativeEvent.isComposing) return;
    const { selectionStart, selectionEnd, value } = event.currentTarget;
    const hasModifier = event.metaKey || event.ctrlKey || event.altKey;
    const decision = PERMISSION_KEYS[event.key];
    if (decision && onPermissionKey && !draft && !hasModifier) {
      event.preventDefault();
      onPermissionKey(decision);
    } else if (event.key === 'Escape' && isWorking) {
      event.preventDefault();
      onStop();
    } else if (event.key === 'Enter' && event.altKey) {
      // Option+Enter: line break. execCommand keeps native undo and fires onChange.
      event.preventDefault();
      document.execCommand('insertText', false, '\n');
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    } else if (event.key === 'ArrowUp' && selectionStart === 0 && selectionEnd === 0 && history.length > 0) {
      event.preventDefault();
      recall(historyIndex === null ? history.length - 1 : Math.max(0, historyIndex - 1));
    } else if (event.key === 'ArrowDown' && historyIndex !== null && selectionStart === value.length) {
      event.preventDefault();
      recall(historyIndex + 1 < history.length ? historyIndex + 1 : null);
    }
  }

  const placeholder = isDisabled
    ? 'agent ended — switch view to restart'
    : onPermissionKey
      ? 'y allow · a always · n deny — or type a message'
      : isWorking
        ? 'message the agent (queued)'
        : 'message the agent';

  return (
    // Docked input region: the whole strip under the chat, focused by a click anywhere in it.
    <div
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          event.preventDefault();
          textareaRef.current?.focus();
        }
      }}
      className="flex cursor-text flex-col gap-1.5 rounded-chat border-2 border-border-subtle bg-bg px-2.5 pb-2 pt-2 transition-colors duration-panel ease-panel focus-within:border-border-strong"
    >
      {header}
      {queued.map((text, index) => (
        <div key={index} className="flex items-baseline gap-2 text-fg-faint" style={SMALL_STYLE}>
          <span className="shrink-0">queued</span>
          <span className="min-w-0 flex-1 truncate text-fg-muted">{text}</span>
          <button type="button" onClick={() => onCancelQueued(index)} className="shrink-0 hover:text-accent-link-broken">
            [cancel]
          </button>
        </div>
      ))}
      <textarea
        ref={textareaRef}
        value={draft}
        rows={3}
        disabled={isDisabled}
        placeholder={placeholder}
        onChange={(event) => {
          setDraft(event.target.value);
          setHistoryIndex(null);
        }}
        onKeyDown={handleKeyDown}
        onPaste={(event) => {
          const image = getPastedImageFile(event.clipboardData);
          if (!image || !vaultRoot) return;
          event.preventDefault();
          savePastedImageForTerminal(vaultRoot, image)
            .then((quotedPath) => setDraft((current) => `${current}${current ? ' ' : ''}${quotedPath}`))
            .catch((error: unknown) => onError(`Couldn't paste image: ${String(error)}`));
        }}
        className="w-full resize-none overflow-y-auto bg-transparent text-fg-prominent outline-none placeholder:text-fg-faint"
        style={TEXT_STYLE}
      />
      <div className="flex justify-between gap-3 text-fg-faint" style={SMALL_STYLE}>
        <span className="flex min-w-0 items-baseline gap-3">
          {isDisabled ? (
            <span className="truncate">{model ?? ''}</span>
          ) : (
            // The stream names the model only once a turn starts; until then it's the account default.
            <PlannerSelect
              ariaLabel="Model for the next turns"
              value={model ?? 'default'}
              onChange={onModelChange}
              groups={modelGroups(model ?? 'default', models)}
              className="min-w-0"
              isDropUp
              isBare
              openRequest={modelMenuRequest}
            />
          )}
          <button
            type="button"
            onClick={toggleRag}
            aria-pressed={isRagEnabled}
            title={isRagEnabled ? 'Vault search on: relevant notes are sent with each message' : 'Vault search off: plain chat'}
            className={`shrink-0 hover:text-fg-prominent ${isRagEnabled ? 'text-fg-muted' : 'line-through opacity-60'}`}
          >
            [vault]
          </button>
          {isRagEnabled && (
            <button
              type="button"
              onClick={() => setMapOpen(!isMapOpen)}
              aria-pressed={isMapOpen}
              title="Vector map: every note chunk in 3D, with each question's matches"
              className={`shrink-0 hover:text-fg-prominent ${isMapOpen ? 'text-fg-prominent' : ''}`}
            >
              [map]
            </button>
          )}
          {isRagEnabled && vaultRoot && <RagStatusLine vaultRoot={vaultRoot} />}
        </span>
        <span className="flex shrink-0 gap-3">
          {isWorking && (
            <button type="button" onClick={onStop} className="hover:text-accent-link-broken">
              [stop]
            </button>
          )}
          {/* Enter sends; the button only shows while a turn runs, to say Enter now queues. */}
          {isWorking && (
            <button type="button" onClick={submit} disabled={!draft.trim() || isDisabled} className="enabled:hover:text-fg-prominent disabled:opacity-40">
              [queue]
            </button>
          )}
        </span>
      </div>
    </div>
  );
}
