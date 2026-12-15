import { Fragment, useRef, useState, type KeyboardEvent, useLayoutEffect } from 'react';
import { CaretRight, Check } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { PlannerSelect } from '../planner/PlannerSelect';
import { FIELD_CLASS } from '../planner/plannerStyles';
import { ASK_PI_TAG, ENTRY_KINDS, KIND_LABELS, parseComposerInput, questionRef, type ComposerKind, type LabEntryDraft } from './labFormat';
import type { StoredEntry } from './labIndex';
import { KIND_COLOR, TEXT_BUTTON, nowHHMM } from './labUi';
import { AutoHeight } from './labMotion';
import { LabLogEditor } from './LabLogEditor';
import { appendLogTable, logTableParts, tidyLogTables } from './labTables';
import { useLogImagePaste } from './useLogImagePaste';

interface LabComposerProps {
  openQuestions: StoredEntry[];
  onAdd: (draft: LabEntryDraft) => void;
  onAddTodo: (text: string) => void;
  /** Set when entries go to a day other than today. */
  logDateLabel: string | null;
}

const COMPOSER_KINDS: readonly ComposerKind[] = [...ENTRY_KINDS, 'todo'];
/** The input grows with its text, wrapped lines included, up to this share of the window; past that it scrolls. */
const MAX_INPUT_VIEWPORT_SHARE = 0.55;

/** Pinned under the lab sections: pick a kind, type, ⌘↵. `@HH:MM` back-dates; pasted or dropped images go to attachments/. */
export function LabComposer({ openQuestions, onAdd, onAddTodo, logDateLabel }: LabComposerProps) {
  const [kind, setKind] = useState<ComposerKind>('memo');
  const [isAskPi, setIsAskPi] = useState(false);
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [why, setWhy] = useState('');
  const [answers, setAnswers] = useState('');
  const parsed = parseComposerInput(text);
  const isDecision = kind === 'decision';
  const hasTable = logTableParts(text).some((part) => part.table);

  // Fit the textarea to its content each time the text changes.
  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    const maxHeight = window.innerHeight * MAX_INPUT_VIEWPORT_SHARE;
    textarea.style.height = `${Math.min(textarea.scrollHeight, maxHeight)}px`;
    textarea.style.overflowY = textarea.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [text]);

  function submit() {
    if (!parsed.body) {
      return;
    } else if (kind === 'todo') {
      onAddTodo(parsed.body);
    } else {
      const lines = [kind === 'question' && isAskPi && !parsed.body.includes(ASK_PI_TAG) ? `${parsed.body} ${ASK_PI_TAG}` : parsed.body];
      if (isDecision && why.trim()) lines.push(`why: ${why.trim()}`);
      if (isDecision && answers) lines.push(`answers: ${answers}`);
      onAdd({ time: parsed.time ?? nowHHMM(), kind, title: title.trim() || undefined, body: lines.join('\n') });
    }
    setKind('memo');
    setIsAskPi(false);
    setText('');
    setTitle('');
    setWhy('');
    setAnswers('');
  }

  const onPasteOrDrop = useLogImagePaste(setText);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && event.metaKey) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <div className="lab-breathe rounded-tab border border-border bg-bg-dashboard-card px-3.5 py-3">
      <AutoHeight className="flex flex-col gap-2">
      <div role="radiogroup" aria-label="Entry type" className="flex flex-wrap items-center gap-1.5 italic">
        {COMPOSER_KINDS.map((option, index) => (
          <Fragment key={option}>
            {index > 0 && <span aria-hidden className="text-fg-faint">/</span>}
            <button
              type="button"
              role="radio"
              aria-checked={kind === option}
              onClick={() => setKind(option)}
              className="text-fg-faint transition-colors duration-panel ease-panel hover:text-fg-prominent"
              style={kind === option ? { color: option === 'todo' ? 'var(--fg-prominent)' : KIND_COLOR[option] } : undefined}
            >
              {option === 'todo' ? 'todo' : KIND_LABELS[option]}
            </button>
          </Fragment>
        ))}
        {kind === 'question' && (
          <button
            type="button"
            role="checkbox"
            aria-checked={isAskPi}
            onClick={() => setIsAskPi((on) => !on)}
            className={`lab-rise ml-2 flex items-center gap-1.5 transition-colors duration-panel ease-panel ${isAskPi ? 'text-accent-warning' : 'text-fg-faint hover:text-fg-prominent'}`}
          >
            <span
              className="flex h-3 w-3 items-center justify-center rounded-[3px] border transition-colors duration-panel ease-panel"
              style={isAskPi ? { borderColor: 'var(--accent-warning)', background: 'var(--accent-warning)' } : { borderColor: 'currentColor' }}
            >
              {isAskPi && <Check size={ICON_SIZE.xs} weight="bold" className="text-bg" />}
            </span>
            ask PI
          </button>
        )}
      </div>
      {/* Title and body read as one entry: tight together, set apart from the kind row. */}
      <div className="flex flex-col">
      {kind !== 'todo' && (
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && event.metaKey) onKeyDown(event);
            else if (event.key === 'Enter') textareaRef.current?.focus();
          }}
          placeholder="title (optional)"
          aria-label="Entry title"
          className="bg-transparent py-1 pl-[22px] font-semibold text-fg-prominent outline-none placeholder:font-normal placeholder:text-fg-faint"
        />
      )}
      <div className="flex items-start gap-2">
        <CaretRight size={ICON_SIZE.md} weight="bold" className="mt-1.5 shrink-0 text-accent-lab" />
        {hasTable ? <div className="min-w-0 flex-1"><LabLogEditor value={text} onChange={setText} onSubmit={submit} /></div> : <textarea
          ref={textareaRef}
          onPaste={(event) => onPasteOrDrop(event, event.clipboardData)}
          onDrop={(event) => onPasteOrDrop(event, event.dataTransfer)}
          rows={1}
          value={text}
          onChange={(event) => setText(tidyLogTables(event.target.value))}
          onKeyDown={onKeyDown}
          placeholder={`${kind === 'todo' ? 'new todo' : `new ${KIND_LABELS[kind]}`}…   @09:00 to back-date`}
          aria-label="New log entry"
          className="min-w-0 flex-1 resize-none bg-transparent py-1 text-fg-prominent outline-none placeholder:text-fg-faint"
        />
        }
        {parsed.time && <span className="lab-rise mt-1 shrink-0 text-fg-muted">@ {parsed.time}</span>}
      </div>
      </div>
      {isDecision && (
        <div className="lab-rise grid grid-cols-[1fr_auto] gap-2 pl-6">
          <input value={why} onChange={(event) => setWhy(event.target.value)} onKeyDown={onKeyDown} placeholder="Why?" className={FIELD_CLASS} />
          <PlannerSelect
            value={answers}
            onChange={setAnswers}
            ariaLabel="Answers question"
            className="w-[16rem]"
            isDropUp
            groups={[
              { options: [{ value: '', label: 'answers no question' }] },
              ...(openQuestions.length ? [{ label: 'open questions', options: openQuestions.map((question) => ({ value: questionRef(question.date, question.time), label: question.body.replace(ASK_PI_TAG, '').trim().slice(0, 60) })) }] : []),
            ]}
          />
        </div>
      )}
      <div className="flex items-center gap-3 pl-6 text-fg-faint">
        {kind !== 'todo' && !hasTable && <button type="button" className={TEXT_BUTTON} onClick={() => setText(appendLogTable(text))}>+ table</button>}
        {logDateLabel && <span>logging to {logDateLabel}</span>}
        <button type="button" onClick={submit} className={`${TEXT_BUTTON} ml-auto`}>⌘↵ add</button>
      </div>
      </AutoHeight>
    </div>
  );
}
