import { useLayoutEffect, useRef, useState } from 'react';
import { ChatCircle, X } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import type { LabComment } from './labComments';
import { TEXT_BUTTON, formatShortDate } from './labUi';

interface LabEntryCommentsProps {
  comments: LabComment[];
  /** The entry's own date: comments made that day show only their time. */
  entryDate: string;
  isComposing: boolean;
  onAdd: (text: string) => void;
  onCancel: () => void;
  onRemove: (index: number) => void;
}

/** Each comment, and the input, is a small tinted note with a speech-bubble icon. */
const NOTE = 'flex items-start gap-2 bg-border-subtle px-2.5 py-1.5';

/** Comments under a log entry, and the input for a new one (↵ adds, Esc cancels). */
export function LabEntryComments({ comments, entryDate, isComposing, onAdd, onCancel, onRemove }: LabEntryCommentsProps) {
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // The input grows with its text, wrapped lines included, so a long comment is shown whole while writing.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  }, [draft, isComposing]);

  if (!comments.length && !isComposing) return null;

  function submit() {
    if (draft.trim()) onAdd(draft);
    setDraft('');
  }

  return (
    <div className="flex flex-col gap-1">
      {comments.map((comment, index) => (
        <div key={`${comment.date}${comment.time}${index}`} className={`lab-rise group/comment ${NOTE}`}>
          <ChatCircle size={ICON_SIZE.sm} className="mt-[3px] shrink-0 text-fg-faint" />
          <span className="min-w-0 flex-1 select-text whitespace-pre-wrap text-fg-muted">{comment.text}</span>
          <span className="shrink-0 font-mono text-fg-faint">
            {comment.date === entryDate ? comment.time : `${formatShortDate(comment.date)} ${comment.time}`}
          </span>
          <button type="button" onClick={() => onRemove(index)} aria-label="delete comment" className={`${TEXT_BUTTON} mt-[3px] opacity-0 group-hover/comment:opacity-100 focus:opacity-100`}>
            <X size={ICON_SIZE.xs} />
          </button>
        </div>
      ))}
      {isComposing && (
        <div className={`lab-rise ${NOTE}`}>
          <ChatCircle size={ICON_SIZE.sm} className="mt-[3px] shrink-0 text-accent-lab" />
          <textarea
            ref={inputRef}
            autoFocus
            rows={1}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                submit();
              }
              if (event.key === 'Escape') onCancel();
            }}
            onBlur={() => !draft.trim() && onCancel()}
            placeholder="add a comment…  ↵"
            aria-label="New comment"
            className="min-w-0 flex-1 resize-none overflow-hidden bg-transparent text-fg-prominent outline-none placeholder:text-fg-faint"
          />
        </div>
      )}
    </div>
  );
}
