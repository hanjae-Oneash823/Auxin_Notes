import { useEffect, useState } from 'react';
import { FileText } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { LabModal } from './labMotion';
import { useLabStore } from './labStore';
import { ACTION_BUTTON } from './labUi';

interface LabFileEditorProps {
  /** Vault-relative path, e.g. Lab/<slug>/project.md. */
  path: string;
  onClose: () => void;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Popup raw-markdown editor for a lab file, so lab notes never open as an app tab. */
export function LabFileEditor({ path, onClose }: LabFileEditorProps) {
  const readFile = useLabStore((state) => state.readFile);
  const writeFile = useLabStore((state) => state.writeFile);
  const [original, setOriginal] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isConfirmingDiscard, setIsConfirmingDiscard] = useState(false);
  const isDirty = original !== null && text !== original;

  useEffect(() => {
    let isCancelled = false;
    readFile(path)
      .then((content) => {
        if (isCancelled) return;
        setOriginal(content);
        setText(content);
      })
      .catch((reason: unknown) => !isCancelled && setError(messageOf(reason)));
    return () => {
      isCancelled = true;
    };
  }, [path, readFile]);

  /** Unsaved edits need a second close to discard, so a stray Esc or backdrop click loses nothing. */
  function requestClose() {
    if (isDirty && !isConfirmingDiscard) {
      setIsConfirmingDiscard(true);
      return;
    }
    onClose();
  }

  async function save() {
    if (!isDirty || isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      await writeFile(path, text);
      onClose();
    } catch (reason) {
      // Keep the popup open with the draft intact.
      setError(messageOf(reason));
      setIsSaving(false);
    }
  }

  // Re-bound every render so the handlers see the current draft.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const fileName = path.split('/').slice(-2).join('/');
  const hint = isConfirmingDiscard ? 'Unsaved changes. Close again to discard.' : 'Esc to close';

  return (
    <LabModal label={`Edit ${fileName}`} onClose={requestClose} className="flex h-[70vh] w-[720px] max-w-[94vw] flex-col">
      <header className="flex items-center gap-2 border-b border-border-subtle px-4 py-2.5">
        <FileText size={ICON_SIZE.md} style={{ color: 'var(--accent-lab)' }} />
        <span className="truncate font-mono text-fg-prominent">{fileName}</span>
        {isDirty && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: 'var(--accent-lab)' }} aria-label="unsaved changes" />}
      </header>
      {original === null ? (
        <p className="flex-1 p-4 text-fg-faint">{error ? 'Could not open this file.' : 'Loading…'}</p>
      ) : (
        <textarea
          autoFocus
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setIsConfirmingDiscard(false);
          }}
          spellCheck={false}
          aria-label={`Contents of ${fileName}`}
          className="min-h-0 flex-1 resize-none bg-transparent px-4 py-3 font-mono leading-relaxed text-fg outline-none"
        />
      )}
      <footer className="flex items-center gap-2 border-t border-border-subtle px-4 py-2.5">
        <span
          className={`min-w-0 flex-1 truncate ${error ? 'text-accent-link-broken' : 'text-fg-faint'}`}
          style={!error && isConfirmingDiscard ? { color: 'var(--accent-warning)' } : undefined}
          title={error ?? undefined}
        >
          {error ?? hint}
        </span>
        <button type="button" onClick={requestClose} className={ACTION_BUTTON}>{isConfirmingDiscard ? 'Discard' : 'Cancel'}</button>
        <button type="button" onClick={() => void save()} disabled={!isDirty || isSaving} className={`${ACTION_BUTTON} border-border-strong text-fg-prominent disabled:opacity-40`}>
          {isSaving ? 'Saving…' : 'Save'}
        </button>
      </footer>
    </LabModal>
  );
}
