import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { CaretLeft, CaretRight, CheckSquare, Square, X } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { CHIP_BASE, CHIP_OFF, CHIP_ON } from '../planner/plannerStyles';
import { addDays } from '../health/sleepTime';
import { ENTRY_KINDS, KIND_LABELS, type EntryKind, type LabEntryDraft } from './labFormat';
import type { StoredEntry, StoredTodo } from './labIndex';
import { LabEntryCard } from './LabEntryCard';
import { LabEntryList } from './LabEntryList';
import { CHIP, SECTION_LABEL, TEXT_BUTTON, answeredQuestionRefs, formatLongDate, formatShortDate, isAnswered } from './labUi';
import { useLabStore } from './labStore';

/** Todos carried this many days get a warning colour, so the list doesn't become a graveyard. */
const STALE_TODO_DAYS = 3;
const MS_PER_DAY = 86_400_000;

interface LabDayLogProps {
  /** Slug of the open project; entries and todos from its sub-projects get a project chip. */
  project: string;
  projectNames: Record<string, string>;
  date: string;
  today: string;
  entries: StoredEntry[];
  todos: StoredTodo[];
  onDate: (date: string) => void;
  onOpenTopic: (ref: string, anchor?: HTMLElement) => void;
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00`) - Date.parse(`${from}T12:00:00`)) / MS_PER_DAY);

/** One project (plus its sub-projects), one date: carried-over todos and the typed-entry timeline. The composer lives in LabView. */
export function LabDayLog({ project, projectNames, date, today, entries, todos, onDate, onOpenTopic }: LabDayLogProps) {
  const originOf = (slug: string) => (slug !== project ? projectNames[slug] ?? slug : undefined);
  const saveEntry = useLabStore((state) => state.saveEntry);
  const deleteEntry = useLabStore((state) => state.deleteEntry);
  const setTodo = useLabStore((state) => state.setTodo);
  const [filter, setFilter] = useState<EntryKind | null>(null);

  const answered = useMemo(() => answeredQuestionRefs(entries), [entries]);
  const loggedDates = useMemo(() => [...new Set(entries.map((entry) => entry.date))], [entries]);
  const dayEntries = entries.filter((entry) => entry.date === date);
  const dayTodos = todos.filter((todo) => todo.date === date);
  const carried = date === today ? todos.filter((todo) => todo.state === 'open' && todo.date < date) : [];
  const filtered = filter ? entries.filter((entry) => entry.kind === filter) : [];

  const previous = [...loggedDates].reverse().find((logged) => logged < date) ?? addDays(date, -1);
  const next = loggedDates.find((logged) => logged > date) ?? (date < today ? addDays(date, 1) : null);

  // ⌘[ / ⌘] step between days.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!event.metaKey || event.shiftKey || event.altKey) return;
      if (event.code === 'BracketLeft') onDate(previous);
      else if (event.code === 'BracketRight' && next) onDate(next);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previous, next, onDate]);

  const save = (draft: LabEntryDraft, existing?: StoredEntry) => void saveEntry(date, draft, existing);
  const card = (entry: StoredEntry) => (
    <LabEntryCard
      key={entry.id}
      entry={entry}
      isAnswered={isAnswered(entry, answered)}
      onEdit={save}
      onDelete={(entry) => void deleteEntry(entry)}
      onOpenTopic={onOpenTopic}
      originName={originOf(entry.project)}
    />
  );

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <button type="button" aria-label="previous day (⌘[)" onClick={() => onDate(previous)} className={TEXT_BUTTON}><CaretLeft size={ICON_SIZE.md} /></button>
        <h1 className="min-w-[11rem] text-center font-semibold text-fg-prominent" style={{ fontSize: 'var(--font-size-lg)' }}>{formatLongDate(date)}</h1>
        <button type="button" aria-label="next day (⌘])" disabled={!next} onClick={() => next && onDate(next)} className={`${TEXT_BUTTON} disabled:opacity-30`}><CaretRight size={ICON_SIZE.md} /></button>
        {date !== today && <button type="button" onClick={() => onDate(today)} className={TEXT_BUTTON}>today</button>}
        <input
          type="date"
          value={date}
          max={today}
          onChange={(event) => event.target.value && onDate(event.target.value)}
          aria-label="Jump to date"
          className="ml-auto rounded-tab border border-border-subtle bg-transparent px-2 py-0.5 text-fg-muted outline-none"
        />
      </header>

      <nav className="flex flex-wrap gap-1.5" aria-label="Filter by kind">
        <button type="button" onClick={() => setFilter(null)} className={`${CHIP_BASE} ${filter === null ? CHIP_ON : CHIP_OFF}`}>this day</button>
        {ENTRY_KINDS.map((kind) => (
          <button key={kind} type="button" onClick={() => setFilter(filter === kind ? null : kind)} className={`${CHIP_BASE} ${filter === kind ? CHIP_ON : CHIP_OFF}`}>
            all {KIND_LABELS[kind]}s
          </button>
        ))}
      </nav>

      {filter ? (
        <section className="flex flex-col gap-1">
          <p className="text-fg-faint">{filtered.length} {KIND_LABELS[filter]} entries across the project, newest at the bottom</p>
          <LabEntryList
            entries={filtered}
            answerSource={entries}
            project={project}
            projectNames={projectNames}
            onOpenLog={(target) => {
              setFilter(null);
              onDate(target);
            }}
            onOpenTopic={onOpenTopic}
          />
        </section>
      ) : (
        <>
          {(carried.length > 0 || dayTodos.length > 0) && (
            <section className="flex flex-col gap-1 rounded-tab border border-dashed px-3 py-2" style={{ borderColor: carried.length ? 'var(--accent-warning)' : 'var(--border-subtle)' }}>
              <span className={SECTION_LABEL}>{carried.length ? 'Todos, carried over' : 'Todos'}</span>
              {[...carried, ...dayTodos].map((todo) => {
                const age = daysBetween(todo.date, date);
                return (
                  <div key={`${todo.path}:${todo.line}`} className="group flex items-center gap-2">
                    <button type="button" onClick={() => void setTodo(todo, todo.state === 'done' ? 'open' : 'done')} aria-label={todo.state === 'done' ? 'mark not done' : 'mark done'} className="text-fg-muted hover:text-fg-prominent">
                      {todo.state === 'done' ? <CheckSquare size={ICON_SIZE.md} /> : <Square size={ICON_SIZE.md} />}
                    </button>
                    <span className={todo.state === 'open' ? 'text-fg' : 'text-fg-faint line-through'}>{todo.text}</span>
                    {originOf(todo.project) && <span className={CHIP}>{originOf(todo.project)}</span>}
                    {age > 0 && (
                      <span style={{ color: age >= STALE_TODO_DAYS ? 'var(--accent-warning)' : 'var(--fg-faint)' }}>
                        since {formatShortDate(todo.date)}, {age} day{age === 1 ? '' : 's'}
                      </span>
                    )}
                    {todo.state === 'open' && (
                      <button type="button" onClick={() => void setTodo(todo, 'dropped')} className={`${TEXT_BUTTON} ml-auto ${age >= STALE_TODO_DAYS ? '' : 'opacity-0 group-hover:opacity-100'}`}>
                        <X size={ICON_SIZE.sm} /> drop
                      </button>
                    )}
                  </div>
                );
              })}
            </section>
          )}

          {dayEntries.length === 0 ? (
            <p className="py-6 text-center text-fg-faint">{date === today ? 'Nothing logged yet today.' : 'Nothing logged on this day.'}</p>
          ) : (
            <ul className="flex flex-col border-l border-border-subtle pl-1"><AnimatePresence initial={false}>{dayEntries.map(card)}</AnimatePresence></ul>
          )}
        </>
      )}
    </div>
  );
}
