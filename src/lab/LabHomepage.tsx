import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CaretRight, Flask, Plus, Square } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { ASK_PI_TAG, projectScope } from './labFormat';
import type { StoredEntry, StoredTodo } from './labIndex';
import { POP_MOTION } from './labMotion';
import { ProjectThumb } from './LabProjectImage';
import { timeAgo, weeklyCounts } from './labTime';
import { PROJECT_DOT } from './LabToolbar';
import { useLabStore, type LabProject } from './labStore';
import { ACTION_BUTTON, CARD, CHIP, KIND_COLOR, SECTION_LABEL, TEXT_BUTTON, answeredQuestionRefs, formatLongDate, formatShortDate, isAnswered } from './labUi';

const CARD_WEEKS = 12;
const SIDE_LIST_LIMIT = 10;
const STATUS_RANK = { active: 0, paused: 1, archived: 2 } as const;

interface LabHomepageProps {
  projects: LabProject[];
  allEntries: StoredEntry[];
  allTodos: StoredTodo[];
  today: string;
  onOpenProject: (slug: string) => void;
  onOpenLog: (slug: string, date: string) => void;
  onNewProject: () => void;
}

interface ProjectSummary {
  project: LabProject;
  children: LabProject[];
  entries: StoredEntry[];
  last: StoredEntry | undefined;
  openQuestions: number;
}

const isOpenQuestion = (entry: StoredEntry, answered: Set<string>) => entry.kind === 'question' && !isAnswered(entry, answered);
const isAskPi = (entry: StoredEntry) => entry.body.includes(ASK_PI_TAG);
const stamp = (entry: StoredEntry | undefined) => (entry ? `${entry.date}${entry.time}` : '');

/** Top-level projects (a missing parent counts as top level), each rolled up with its sub-projects. Active first, then most recently touched. */
function summarize(projects: LabProject[], allEntries: StoredEntry[], answered: Set<string>): ProjectSummary[] {
  const slugs = new Set(projects.map((project) => project.slug));
  const parents = Object.fromEntries(projects.map((project) => [project.slug, project.info.parent]));
  return projects
    .filter((project) => !project.info.parent || !slugs.has(project.info.parent))
    .map((project) => {
      const scope = new Set(projectScope(project.slug, parents));
      const entries = allEntries.filter((entry) => scope.has(entry.project));
      return {
        project,
        children: projects.filter((candidate) => candidate.info.parent === project.slug),
        entries,
        last: entries[entries.length - 1],
        openQuestions: entries.filter((entry) => isOpenQuestion(entry, answered)).length,
      };
    })
    .sort((a, b) => STATUS_RANK[a.project.info.status] - STATUS_RANK[b.project.info.status] || stamp(b.last).localeCompare(stamp(a.last)));
}

/** Lab's landing page: every project at a glance, and open questions and todos across all of them. */
export function LabHomepage({ projects, allEntries, allTodos, today, onOpenProject, onOpenLog, onNewProject }: LabHomepageProps) {
  const [isShowingInactive, setIsShowingInactive] = useState(false);
  const bySlug = useMemo(() => new Map(projects.map((project) => [project.slug, project])), [projects]);
  // ponytail: question refs are date+time only, so an answer can in rare cases match a same-minute question in another project.
  const answered = useMemo(() => answeredQuestionRefs(allEntries), [allEntries]);
  const summaries = useMemo(() => summarize(projects, allEntries, answered), [projects, allEntries, answered]);

  const questions = allEntries
    .filter((entry) => isOpenQuestion(entry, answered))
    .sort((a, b) => Number(isAskPi(b)) - Number(isAskPi(a)) || stamp(b).localeCompare(stamp(a)));
  const todos = allTodos.filter((todo) => todo.state === 'open');
  const active = summaries.filter((summary) => summary.project.info.status === 'active');
  const inactive = summaries.filter((summary) => summary.project.info.status !== 'active');
  const nameOf = (slug: string) => bySlug.get(slug)?.info.name ?? slug;

  if (projects.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center text-fg-muted">
        <Flask size={ICON_SIZE['2xl']} style={{ color: 'var(--accent-lab)' }} />
        <p>A dated log of what you ran and why, one project at a time.<br />It lives as plain markdown under Lab/ in your vault.</p>
        <button type="button" onClick={onNewProject} className={ACTION_BUTTON}><Plus size={ICON_SIZE.md} /> New project</button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center justify-between">
        <h1 className="font-semibold text-fg-prominent" style={{ fontSize: 'var(--font-size-lg)' }}>{formatLongDate(today)}</h1>
        <button type="button" onClick={onNewProject} className={ACTION_BUTTON}><Plus size={ICON_SIZE.md} /> New project</button>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)_16rem] items-start gap-5">
        <div className="flex flex-col gap-5">
          <section className="flex flex-col gap-2.5">
            <span className={SECTION_LABEL}>Projects</span>
            {active.length > 0 ? <ProjectGrid summaries={active} today={today} onOpenProject={onOpenProject} /> : <p className="text-fg-faint">No active projects.</p>}
            {inactive.length > 0 && (
              <>
                <button type="button" onClick={() => setIsShowingInactive((shown) => !shown)} aria-expanded={isShowingInactive} className={`${TEXT_BUTTON} self-start`}>
                  <CaretRight size={ICON_SIZE.sm} className={`transition-transform duration-panel ease-panel ${isShowingInactive ? 'rotate-90' : ''}`} />
                  Paused & archived ({inactive.length})
                </button>
                <AnimatePresence initial={false}>
                  {isShowingInactive && (
                    <motion.div key="inactive" {...POP_MOTION} className="opacity-80">
                      <ProjectGrid summaries={inactive} today={today} onOpenProject={onOpenProject} />
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            )}
          </section>
        </div>

        <aside className="flex flex-col gap-4">
          <QuestionList questions={questions} nameOf={nameOf} onOpenLog={onOpenLog} />
          <TodoList todos={todos} nameOf={nameOf} onOpenLog={onOpenLog} />
        </aside>
      </div>
    </div>
  );
}

function ProjectGrid({ summaries, today, onOpenProject }: { summaries: ProjectSummary[]; today: string; onOpenProject: (slug: string) => void }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3">
      {summaries.map((summary) => <ProjectCard key={summary.project.slug} summary={summary} today={today} onOpenProject={onOpenProject} />)}
    </div>
  );
}

function ProjectCard({ summary, today, onOpenProject }: { summary: ProjectSummary; today: string; onOpenProject: (slug: string) => void }) {
  const { project, children, entries, last, openQuestions } = summary;
  const weeks = useMemo(() => weeklyCounts(entries, today, CARD_WEEKS), [entries, today]);
  const maxWeek = Math.max(1, ...weeks);

  return (
    <div className={`${CARD} flex flex-col transition-[border-color,transform] duration-panel ease-panel hover:-translate-y-0.5 hover:border-border-strong`}>
      <button type="button" onClick={() => onOpenProject(project.slug)} className="flex flex-col gap-2 rounded-tab p-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-lab">
        <ProjectThumb project={project} />
        <span className="flex items-center gap-1.5 px-0.5">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: PROJECT_DOT[project.info.status] }} />
          <span className="min-w-0 flex-1 truncate font-semibold text-fg-prominent">{project.info.name}</span>
        </span>
        <span className="truncate px-0.5 text-fg-faint">{last ? timeAgo(last, today) : 'nothing logged yet'}</span>
        <span className="flex h-5 items-end gap-[2px] px-0.5" title={`Entries per week, last ${CARD_WEEKS} weeks`}>
          {weeks.map((count, index) => (
            <span
              key={index}
              className="flex-1 rounded-[1px]"
              style={{
                height: count ? `${Math.max(20, (100 * count) / maxWeek)}%` : '2px',
                background: count ? `color-mix(in srgb, var(--accent-lab) ${40 + (60 * count) / maxWeek}%, transparent)` : 'var(--border-subtle)',
              }}
            />
          ))}
        </span>
        {openQuestions > 0 && (
          <span className="flex flex-wrap gap-1 px-0.5">
            {openQuestions > 0 && <span className={CHIP} style={{ color: KIND_COLOR.question }}>{openQuestions} open ?</span>}
          </span>
        )}
      </button>
      {children.length > 0 && (
        <div className="flex flex-wrap gap-1 px-2.5 pb-2.5">
          {children.map((child) => (
            <button key={child.slug} type="button" onClick={() => onOpenProject(child.slug)} className={`${CHIP} max-w-full hover:border-border-strong hover:text-fg-prominent`}>
              <span className="truncate">{child.info.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface SideListProps {
  nameOf: (slug: string) => string;
  onOpenLog: (slug: string, date: string) => void;
}

function QuestionList({ questions, nameOf, onOpenLog }: SideListProps & { questions: StoredEntry[] }) {
  return (
    <section className={`${CARD} flex flex-col gap-1.5 px-3 py-2.5`}>
      <span className={SECTION_LABEL}>Open questions {questions.length || ''}</span>
      {questions.length === 0 && <p className="text-fg-faint">None open.</p>}
      {questions.slice(0, SIDE_LIST_LIMIT).map((entry) => (
        <button key={entry.id} type="button" onClick={() => onOpenLog(entry.project, entry.date)} className="flex items-start gap-2 text-left hover:text-fg-prominent">
          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: KIND_COLOR.question }} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="line-clamp-2 text-fg">{entry.body.replace(ASK_PI_TAG, '').trim()}</span>
            <span className="truncate text-fg-faint">
              {nameOf(entry.project)} · {formatShortDate(entry.date)}
              {isAskPi(entry) && <span style={{ color: 'var(--accent-warning)' }}> · ask PI</span>}
            </span>
          </span>
        </button>
      ))}
      {questions.length > SIDE_LIST_LIMIT && <span className="text-fg-faint">+ {questions.length - SIDE_LIST_LIMIT} more</span>}
    </section>
  );
}

function TodoList({ todos, nameOf, onOpenLog }: SideListProps & { todos: StoredTodo[] }) {
  const setTodo = useLabStore((state) => state.setTodo);
  return (
    <section className={`${CARD} flex flex-col gap-1.5 px-3 py-2.5`}>
      <span className={SECTION_LABEL}>Todos {todos.length || ''}</span>
      {todos.length === 0 && <p className="text-fg-faint">Nothing open.</p>}
      {todos.slice(0, SIDE_LIST_LIMIT).map((todo) => (
        <div key={`${todo.path}:${todo.line}`} className="flex items-start gap-2">
          <button type="button" onClick={() => void setTodo(todo, 'done')} aria-label={`mark done: ${todo.text}`} className="mt-0.5 shrink-0 text-fg-muted hover:text-accent-lab">
            <Square size={ICON_SIZE.md} />
          </button>
          <button type="button" onClick={() => onOpenLog(todo.project, todo.date)} className="flex min-w-0 flex-1 flex-col text-left hover:text-fg-prominent">
            <span className="line-clamp-2 text-fg">{todo.text}</span>
            <span className="truncate text-fg-faint">{nameOf(todo.project)} · {formatShortDate(todo.date)}</span>
          </button>
        </div>
      ))}
      {todos.length > SIDE_LIST_LIMIT && <span className="text-fg-faint">+ {todos.length - SIDE_LIST_LIMIT} more</span>}
    </section>
  );
}
