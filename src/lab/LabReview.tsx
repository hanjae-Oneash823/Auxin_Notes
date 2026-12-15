import { useMemo, useState } from 'react';
import { CaretLeft, CaretRight, CheckSquare, Copy, MagnifyingGlass, Square } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { CHIP_BASE, CHIP_OFF, CHIP_ON, FIELD_CLASS } from '../planner/plannerStyles';
import { ENTRY_KINDS, KIND_LABELS, type EntryKind } from './labFormat';
import type { StoredEntry, StoredTodo } from './labIndex';
import { LabEntryList } from './LabEntryList';
import { entrySummary, searchEntries, shiftDate, weekMarkdown, weekReview, weekStart } from './labQuery';
import { CARD, CHIP, KIND_COLOR, SECTION_LABEL, TEXT_BUTTON, answeredQuestionRefs, formatShortDate, isAnswered } from './labUi';

/** Results past this many render on request, so a one-letter query stays fast on a long log. */
const RESULT_PAGE = 60;
const COPIED_FLASH_MS = 1500;
const DECISION_KINDS: EntryKind[] = ['decision', 'deadend'];

type ReviewMode = 'search' | 'decisions' | 'week';
const MODE_LABELS: Record<ReviewMode, string> = { search: 'Search', decisions: 'Decisions & dead ends', week: 'Week' };

interface LabReviewProps {
  project: string;
  projectName: string;
  projectNames: Record<string, string>;
  /** The open project and its sub-projects. */
  entries: StoredEntry[];
  todos: StoredTodo[];
  /** Every project, for search's "all projects". */
  allEntries: StoredEntry[];
  today: string;
  onOpenLog: (date: string) => void;
  onOpenTopic: (ref: string, anchor?: HTMLElement) => void;
}

/** Looking back: search the log, scan decisions and dead ends before trying something, or sum up a week. */
export function LabReview(props: LabReviewProps) {
  const [mode, setMode] = useState<ReviewMode>('search');
  return (
    <div className="flex flex-col gap-4">
      <nav className="flex items-center gap-1.5 italic" aria-label="Review mode">
        {(Object.keys(MODE_LABELS) as ReviewMode[]).map((option, index) => (
          <span key={option} className="flex items-center gap-1.5">
            {index > 0 && <span aria-hidden className="text-fg-faint">/</span>}
            <button
              type="button"
              aria-pressed={mode === option}
              onClick={() => setMode(option)}
              className={mode === option ? 'text-fg-prominent' : 'text-fg-faint transition-colors duration-panel ease-panel hover:text-fg-prominent'}
            >
              {MODE_LABELS[option]}
            </button>
          </span>
        ))}
      </nav>
      {mode === 'week' ? (
        <WeekView {...props} />
      ) : (
        // Keyed so switching modes resets the query and kinds to that mode's defaults.
        <SearchView key={mode} {...props} presetKinds={mode === 'decisions' ? DECISION_KINDS : []} />
      )}
    </div>
  );
}

function SearchView({ project, projectNames, entries, allEntries, onOpenLog, onOpenTopic, presetKinds }: LabReviewProps & { presetKinds: EntryKind[] }) {
  const [query, setQuery] = useState('');
  const [kinds, setKinds] = useState<ReadonlySet<EntryKind>>(() => new Set(presetKinds));
  const [isAllProjects, setIsAllProjects] = useState(false);
  const [shown, setShown] = useState(RESULT_PAGE);
  const scope = isAllProjects ? allEntries : entries;
  const results = useMemo(() => searchEntries(scope, query, kinds), [scope, query, kinds]);
  const isIdle = !query.trim() && kinds.size === 0;

  const toggleKind = (kind: EntryKind) => {
    const next = new Set(kinds);
    if (next.has(kind)) next.delete(kind);
    else next.add(kind);
    setKinds(next);
    setShown(RESULT_PAGE);
  };

  return (
    <div className="flex flex-col gap-3">
      <label className={`${FIELD_CLASS} flex items-center gap-2`}>
        <MagnifyingGlass size={ICON_SIZE.md} className="shrink-0 text-fg-faint" />
        <input
          autoFocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setShown(RESULT_PAGE);
          }}
          placeholder={presetKinds.length ? 'Narrow decisions and dead ends, e.g. harmony' : 'Search entries, e.g. donor batch key'}
          aria-label="Search entries"
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-fg-faint"
        />
      </label>
      <div className="flex flex-wrap items-center gap-1.5">
        {ENTRY_KINDS.map((kind) => (
          <button key={kind} type="button" aria-pressed={kinds.has(kind)} onClick={() => toggleKind(kind)} className={`${CHIP_BASE} ${kinds.has(kind) ? CHIP_ON : CHIP_OFF}`}>
            <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: KIND_COLOR[kind] }} /> {KIND_LABELS[kind]}
          </button>
        ))}
        <button type="button" aria-pressed={isAllProjects} onClick={() => setIsAllProjects(!isAllProjects)} className={`${CHIP_BASE} ml-auto ${isAllProjects ? CHIP_ON : CHIP_OFF}`}>
          all projects
        </button>
      </div>

      {isIdle ? (
        <p className="py-6 text-center text-fg-faint">Type to search titles and text. Every word has to match.</p>
      ) : (
        <>
          <p className="text-fg-faint">{results.length} {results.length === 1 ? 'entry' : 'entries'}, newest first</p>
          <LabEntryList
            entries={results.slice(0, shown)}
            answerSource={scope}
            project={project}
            projectNames={projectNames}
            onOpenLog={onOpenLog}
            onOpenTopic={onOpenTopic}
          />
          {results.length > shown && (
            <button type="button" onClick={() => setShown(shown + RESULT_PAGE)} className={`${TEXT_BUTTON} self-center`}>
              show {Math.min(RESULT_PAGE, results.length - shown)} more
            </button>
          )}
        </>
      )}
    </div>
  );
}

function WeekView({ projectName, entries, todos, today, onOpenLog }: LabReviewProps) {
  const thisWeek = weekStart(today);
  const [start, setStart] = useState(thisWeek);
  const [isCopied, setIsCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const answered = useMemo(() => answeredQuestionRefs(entries), [entries]);
  const review = useMemo(() => weekReview(entries, todos, start), [entries, todos, start]);
  const isEmpty = review.entryCount === 0 && review.todosDone.length + review.todosOpen.length === 0;

  async function copy() {
    try {
      await navigator.clipboard.writeText(weekMarkdown(review, projectName, (entry) => isAnswered(entry, answered)));
      setCopyError(null);
      setIsCopied(true);
      window.setTimeout(() => setIsCopied(false), COPIED_FLASH_MS);
    } catch (error) {
      setCopyError(`Couldn't copy: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const sections: [string, StoredEntry[]][] = [
    ['Decisions', review.decisions],
    ['Analyses', review.analyses],
    ['Dead ends', review.deadEnds],
    ['Questions', review.questions],
    ['Plans', review.plans],
  ];

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <button type="button" aria-label="previous week" onClick={() => setStart(shiftDate(start, -7))} className={TEXT_BUTTON}><CaretLeft size={ICON_SIZE.md} /></button>
        <h1 className="min-w-[12rem] text-center font-semibold text-fg-prominent" style={{ fontSize: 'var(--font-size-lg)' }}>
          {formatShortDate(review.start)} to {formatShortDate(review.end)}
        </h1>
        <button type="button" aria-label="next week" disabled={start >= thisWeek} onClick={() => setStart(shiftDate(start, 7))} className={`${TEXT_BUTTON} disabled:opacity-30`}><CaretRight size={ICON_SIZE.md} /></button>
        {start !== thisWeek && <button type="button" onClick={() => setStart(thisWeek)} className={TEXT_BUTTON}>this week</button>}
        <span className="text-fg-faint">{review.entryCount} entries over {review.daysLogged} day{review.daysLogged === 1 ? '' : 's'}</span>
        <button type="button" onClick={() => void copy()} disabled={isEmpty} className={`${TEXT_BUTTON} ml-auto disabled:opacity-30`} title="Copy the week as markdown, for a meeting note or message">
          <Copy size={ICON_SIZE.sm} /> {isCopied ? 'copied' : 'copy as markdown'}
        </button>
      </header>
      {copyError && <p className="text-accent-link-broken">{copyError}</p>}

      {isEmpty ? (
        <p className="py-6 text-center text-fg-faint">Nothing logged this week.</p>
      ) : (
        <div className="grid grid-cols-2 items-start gap-3">
          {sections.filter(([, items]) => items.length).map(([label, items]) => (
            <section key={label} className={`${CARD} flex flex-col gap-1 px-3 py-2.5`}>
              <span className={SECTION_LABEL}>{label} {items.length}</span>
              {items.map((entry) => (
                <button key={entry.id} type="button" onClick={() => onOpenLog(entry.date)} className="flex items-start gap-2 text-left hover:text-fg-prominent">
                  <span className="w-12 shrink-0 text-fg-faint">{formatShortDate(entry.date)}</span>
                  <span className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: KIND_COLOR[entry.kind] }} />
                  <span className="min-w-0 flex-1 text-fg">{entrySummary(entry)}</span>
                  {entry.kind === 'question' && <span className={CHIP}>{isAnswered(entry, answered) ? 'answered' : 'open'}</span>}
                </button>
              ))}
            </section>
          ))}
          {review.todosDone.length + review.todosOpen.length > 0 && (
            <section className={`${CARD} flex flex-col gap-1 px-3 py-2.5`}>
              <span className={SECTION_LABEL}>Todos {review.todosDone.length} done, {review.todosOpen.length} open</span>
              {[...review.todosDone, ...review.todosOpen].map((todo) => (
                <button key={`${todo.path}:${todo.line}`} type="button" onClick={() => onOpenLog(todo.date)} className="flex items-start gap-2 text-left hover:text-fg-prominent">
                  {todo.state === 'done' ? <CheckSquare size={ICON_SIZE.md} className="mt-0.5 shrink-0 text-fg-faint" /> : <Square size={ICON_SIZE.md} className="mt-0.5 shrink-0 text-fg-muted" />}
                  <span className={todo.state === 'done' ? 'text-fg-faint line-through' : 'text-fg'}>{todo.text}</span>
                </button>
              ))}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
