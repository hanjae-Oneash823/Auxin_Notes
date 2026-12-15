import { Fragment, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ChatCircle, PencilSimple, Trash } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { motion } from 'framer-motion';
import { ENTRY_ENTER_MOTION } from './labMotion';
import { ASK_PI_TAG, KIND_LABELS, splitLabelledLines, type LabEntryDraft } from './labFormat';
import type { StoredEntry } from './labIndex';
import { CHIP, HIGHLIGHT_FILL, HIGHLIGHT_MARK, KIND_COLOR, TEXT_BUTTON, TITLE_TAG, nowHHMM } from './labUi';
import { HIGHLIGHT_SPLIT, parseHighlight } from './labHighlight';
import { LabHighlighter } from './LabHighlighter';
import { LabLogEditor } from './LabLogEditor';
import { appendLogTable, logTableParts, tidyLogTables } from './labTables';
import { LabEntryComments } from './LabEntryComments';
import { addComment, removeComment, splitComments } from './labComments';
import { localDateKey } from '../db/queries/planner/util';
import { useLabStore } from './labStore';
import { findTopic } from './LabWiki';
import { LabLogImage } from './LabLogImage';
import { useLogImagePaste } from './useLogImagePaste';

const IMAGE_LINK = /^!\[([^\]]*)\]\(([^)\s]+)\)$/;

/** `anchor` is the clicked link, so the topic can open as a popup right there. */
type OpenTopic = (ref: string, anchor?: HTMLElement) => void;

interface LabEntryCardProps {
  entry: StoredEntry;
  isAnswered: boolean;
  onEdit: (draft: LabEntryDraft, existing: StoredEntry) => void;
  onDelete: (entry: StoredEntry) => void;
  onOpenTopic: OpenTopic;
  /** Set when the entry comes from a sub-project of the open project. */
  originName?: string;
}

/** Text with `[[Topic]]` as wiki links (a topic that doesn't exist yet is dimmed and opens the create form) and `![](…)` as images. */
function LinkedText({ text, project, onOpenTopic }: { text: string; project: string; onOpenTopic: OpenTopic }) {
  const topics = useLabStore((state) => state.topics);
  // `==…==` runs become highlights; links and images still work inside them.
  return <>{text.split(HIGHLIGHT_SPLIT).map((run, index) => (index % 2
    ? <HighlightRun key={index} run={run} parts={linkParts} />
    : <Fragment key={index}>{linkParts(run)}</Fragment>))}</>;

  function linkParts(segment: string): ReactNode[] {
  const pieces = segment.split(/(\[\[[^\]]+\]\]|!\[[^\]]*\]\([^)\s]+\))/);
  const parts: ReactNode[] = pieces.map((part, index) => {
    // Line breaks between back-to-back images are dropped so the thumbnails sit in one wrapping row.
    if (!part.trim() && IMAGE_LINK.test(pieces[index - 1] ?? '') && IMAGE_LINK.test(pieces[index + 1] ?? '')) return null;
    const image = part.match(IMAGE_LINK);
    if (image) return <LabLogImage key={index} project={project} alt={image[1]} href={image[2]} source={part} />;
    const ref = part.match(/^\[\[([^\]#|]+)\]\]$/)?.[1].trim();
    if (!ref) return part;
    const exists = findTopic(topics, ref) !== null;
    return (
      <button
        key={index}
        type="button"
        onClick={(event) => onOpenTopic(ref, event.currentTarget)}
        title={exists ? `Open ${ref} in the wiki` : `Create wiki topic ${ref}`}
        className={exists ? 'text-accent-lab hover:underline' : 'text-fg-faint underline decoration-dotted hover:text-fg-prominent'}
      >
        {ref}
      </button>
    );
  });
  return parts;
  }
}

/** One `==…==` run; `data-color` lets the highlighter tell same-text marks of different colours apart. */
function HighlightRun({ run, parts }: { run: string; parts: (text: string) => ReactNode[] }) {
  const { color, inner } = parseHighlight(run);
  return <mark data-color={color} className={HIGHLIGHT_MARK} style={{ background: HIGHLIGHT_FILL[color] }}>{parts(inner)}</mark>;
}

/** One entry on the day-log timeline: time, a small kind tag, then the body shaped by kind. */
export function LabEntryCard({ entry, isAnswered, onEdit, onDelete, onOpenTopic, originName }: LabEntryCardProps) {
  const [draftBody, setDraftBody] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isCommenting, setIsCommenting] = useState(false);
  const { text: ownText, comments } = splitComments(entry.body);
  const writeBody = (body: string) => onEdit({ time: entry.time, kind: entry.kind, title: entry.title, body }, entry);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const onPasteOrDrop = useLogImagePaste((update) => setDraftBody((current) => (current === null ? current : update(current))));

  // The editor grows with its text (wrapped lines included), so editing doesn't change the entry's shape.
  useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.style.height = 'auto';
    editor.style.height = `${editor.scrollHeight}px`;
  }, [draftBody]);

  /** Double-click anywhere on the body to edit it, except on its links and images. Single clicks stay free for selecting text. */
  function editFromDoubleClick(event: MouseEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('button, a, .cm-editor')) return;
    window.getSelection()?.removeAllRanges(); // a double-click also selects the word under it
    startEdit();
  }

  function startEdit() {
    setDraftTitle(entry.title ?? '');
    setDraftBody(tidyLogTables(entry.body));
  }

  function saveBody() {
    if (draftBody === null) return;
    const title = draftTitle.trim() || undefined;
    if (draftBody.trim() === entry.body.trim() && title === entry.title) {
      setDraftBody(null);
      return;
    }
    onEdit({ time: entry.time, kind: entry.kind, title, body: draftBody }, entry);
    setDraftBody(null);
  }

  const saveBodyRef = useRef(saveBody);
  saveBodyRef.current = saveBody;

  return (
    <motion.li {...ENTRY_ENTER_MOTION} id={`lab-entry-${entry.id}`} className="group relative grid grid-cols-[3rem_1fr] gap-3 py-4">
      <span className="pt-0.5 text-right font-mono text-fg-faint">{entry.time}</span>
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: KIND_COLOR[entry.kind] }} />
          {entry.kind === 'analysis'
            ? <span className="px-1.5 leading-5 text-black" style={{ background: KIND_COLOR.analysis }}>{KIND_LABELS.analysis}</span>
            : <span style={{ color: KIND_COLOR[entry.kind] }}>{KIND_LABELS[entry.kind]}</span>}
          {entry.title && draftBody === null && <span className={TITLE_TAG}>{entry.title}</span>}
          {originName && <span className={CHIP} title="From a sub-project">{originName}</span>}
          {entry.kind === 'question' && entry.body.includes(ASK_PI_TAG) && <span className={CHIP} style={{ color: 'var(--accent-warning)' }}>ask PI</span>}
          {entry.kind === 'question' && isAnswered && <span className={CHIP} style={{ color: 'var(--accent-status-dot)' }}>answered</span>}
          {isConfirmingDelete ? (
            <span className="lab-rise ml-auto flex items-center gap-2" onKeyDown={(event) => event.key === 'Escape' && setIsConfirmingDelete(false)}>
              <span className="text-fg-muted">Delete this entry?</span>
              <button type="button" autoFocus onClick={() => onDelete(entry)} className="text-accent-link-broken hover:underline">delete</button>
              <button type="button" onClick={() => setIsConfirmingDelete(false)} className={TEXT_BUTTON}>cancel</button>
            </span>
          ) : (
            <span className="ml-auto flex items-center gap-3 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
              <button type="button" onClick={() => setIsCommenting(true)} className={TEXT_BUTTON} aria-label="comment on entry">
                <ChatCircle size={ICON_SIZE.sm} /> comment
              </button>
              <button type="button" onClick={startEdit} className={TEXT_BUTTON} aria-label="edit entry">
                <PencilSimple size={ICON_SIZE.sm} /> edit
              </button>
              <button type="button" onClick={() => setIsConfirmingDelete(true)} className={TEXT_BUTTON} aria-label="delete entry">
                <Trash size={ICON_SIZE.sm} /> delete
              </button>
            </span>
          )}
        </div>

        {draftBody !== null ? (
          // Title and body edit together: leaving both saves, moving between them doesn't.
          <div
            className="flex flex-col gap-1"
            onBlur={(event) => {
              const editor = event.currentTarget;
              requestAnimationFrame(() => {
                if (editor.isConnected && !editor.contains(document.activeElement)) saveBodyRef.current();
              });
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && event.metaKey) saveBody();
              if (event.key === 'Escape') setDraftBody(null);
            }}
          >
          <input
            value={draftTitle}
            onChange={(event) => setDraftTitle(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && !event.metaKey && editorRef.current?.focus()}
            placeholder="title (optional)"
            aria-label="Entry title"
            className="-mx-1.5 bg-transparent px-1.5 text-fg-prominent outline-none placeholder:text-fg-faint"
          />
          {logTableParts(draftBody).some((part) => part.table) ? <LabLogEditor value={draftBody} onChange={setDraftBody} autoFocus onSubmit={saveBody} /> : <textarea
            ref={editorRef}
            aria-label="Edit entry"
            onPaste={(event) => onPasteOrDrop(event, event.clipboardData)}
            onDrop={(event) => onPasteOrDrop(event, event.dataTransfer)}
            autoFocus
            onFocus={(event) => event.currentTarget.setSelectionRange(event.currentTarget.value.length, event.currentTarget.value.length)}
            rows={1}
            value={draftBody}
            onChange={(event) => setDraftBody(event.target.value)}
            className="-mx-1.5 block w-[calc(100%+0.75rem)] resize-none overflow-hidden bg-transparent px-1.5 text-fg outline-none"
          />
          }
          {!logTableParts(draftBody).some((part) => part.table) && <button type="button" className={`${TEXT_BUTTON} self-start`} onMouseDown={(event) => event.preventDefault()} onClick={() => setDraftBody(appendLogTable(draftBody))}>+ table</button>}
          </div>
        ) : (
          <LabHighlighter
            source={entry.body}
            onChange={writeBody}
            onDoubleClick={editFromDoubleClick}
            className="-mx-1.5 px-1.5"
          >
            <EntryBody entry={entry} text={ownText} onOpenTopic={onOpenTopic} />
          </LabHighlighter>
        )}
        <LabEntryComments
          comments={comments}
          entryDate={entry.date}
          isComposing={isCommenting && draftBody === null}
          onAdd={(text) => {
            const now = new Date();
            writeBody(addComment(entry.body, { date: localDateKey(now), time: nowHHMM(now), text }));
            setIsCommenting(false);
          }}
          onCancel={() => setIsCommenting(false)}
          onRemove={(index) => writeBody(removeComment(entry.body, index))}
        />
      </div>
    </motion.li>
  );
}

/** `text` is the entry's body without its comments. */
function EntryBody({ entry, text: ownText, onOpenTopic }: { entry: StoredEntry; text: string; onOpenTopic: OpenTopic }) {
  const tableParts = logTableParts(tidyLogTables(ownText));
  if (tableParts.some((part) => part.table)) return <div className="flex min-w-0 flex-col gap-2">{tableParts.map((part, index) => part.table
    ? <LabLogEditor key={index} value={part.text} readOnly />
    : part.text.trim() && <EntryBody key={index} entry={entry} text={part.text} onOpenTopic={onOpenTopic} />)}</div>;
  const body = ownText.replace(ASK_PI_TAG, '').trim();
  // Fenced blocks (e.g. a legacy ```run block) show as code.
  if (entry.kind !== 'decision') return <>{body.split(/(^```[^\n]*\n[\s\S]*?^```[ \t]*$)/m).map((part, index) => (index % 2
    ? <pre key={index} className="overflow-auto whitespace-pre-wrap font-mono text-fg-muted">{part.replace(/^```[^\n]*\n|\n?```[ \t]*$/g, '')}</pre>
    : part.trim() && <p key={index} className="whitespace-pre-wrap text-fg"><LinkedText text={part.trim()} project={entry.project} onOpenTopic={onOpenTopic} /></p>))}</>;
  const { text, fields } = splitLabelledLines(body);
  return (
    <div className="flex flex-col gap-1">
      <p className="whitespace-pre-wrap font-semibold text-fg-prominent"><LinkedText text={text} project={entry.project} onOpenTopic={onOpenTopic} /></p>
      {fields.map(([label, value], index) => (
        <p key={index} className="text-fg-muted">
          <span className="capitalize text-fg">{label}:</span> <LinkedText text={value} project={entry.project} onOpenTopic={onOpenTopic} />
        </p>
      ))}
      {!fields.some(([label]) => label === 'why') && <p className="text-fg-faint">No reason written yet. Add a "why:" line.</p>}
    </div>
  );
}
