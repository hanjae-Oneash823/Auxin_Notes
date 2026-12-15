import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Flask, Plus } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { localDateKey } from '../db/queries/planner/util';
import { useVaultStore } from '../vault/vaultStore';
import { LabComposer } from './LabComposer';
import { LabDayLog } from './LabDayLog';
import { LabFileEditor } from './LabFileEditor';
import { LabHomepage } from './LabHomepage';
import { LabNewProjectForm } from './LabNewProjectForm';
import { LabProjectHome } from './LabProjectHome';
import { LabTopicPeek, type TopicPeekTarget } from './LabTopicPeek';
import { LabReview } from './LabReview';
import { LabWiki } from './LabWiki';
import { POP_MOTION, useStickToBottom } from './labMotion';
import { LabToolbar, type LabSection } from './LabToolbar';
import { useLabStore } from './labStore';
import { ACTION_BUTTON, answeredQuestionRefs, formatShortDate, isAnswered } from './labUi';

export const LAB_COLOR = 'var(--accent-lab)';


/** Content-area view behind the sidebar's Lab row: a project rail, the project home, the day log and the wiki. */
export function LabView() {
  const vaultRoot = useVaultStore((state) => state.vaultRoot);
  const syncVersion = useVaultStore((state) => state.syncVersion);
  const { projects, activeSlug, entries, todos, allEntries, allTodos, isLoaded, error } = useLabStore();
  const { load, reload, selectProject, dismissError, createProject, saveEntry, addTodo } = useLabStore();
  const today = localDateKey();
  const [section, setSection] = useState<LabSection>('projects');
  const [date, setDate] = useState(today);
  const [topicRef, setTopicRef] = useState<string | null>(null);
  const [peek, setPeek] = useState<TopicPeekTarget | null>(null);
  const closePeek = useCallback(() => setPeek(null), []);
  const [creating, setCreating] = useState<{ parent: string | null } | null>(null);
  /** Lab .md files open in the popup editor, never as an app tab. */
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const project = projects.find((candidate) => candidate.slug === activeSlug) ?? null;
  const openQuestions = useMemo(() => {
    const answered = answeredQuestionRefs(entries);
    return entries.filter((entry) => entry.kind === 'question' && !isAnswered(entry, answered));
  }, [entries]);
  /** The composer writes to the day on screen in the day log, and to today everywhere else. */
  const logDate = section === 'log' ? date : today;
  const scrollRef = useRef<HTMLDivElement>(null);
  // The day log reads bottom-up: the latest entry sits just above the composer.
  useStickToBottom(scrollRef, isLoaded && section === 'log', `${activeSlug}:${date}`);
  const projectNames = useMemo(() => Object.fromEntries(projects.map((candidate) => [candidate.slug, candidate.info.name])), [projects]);

  useEffect(() => {
    if (vaultRoot) void load(vaultRoot);
  }, [vaultRoot, load]);

  // Day files edited outside Auxin (or in its editor) re-index through the watcher; pick that up.
  useEffect(() => {
    if (syncVersion > 0) void reload();
  }, [syncVersion, reload]);

  const openLog = (target: string) => {
    setDate(target);
    setSection('log');
  };

  /** From the homepage: switch to `slug`, then open its overview or a day. */
  const openProject = (slug: string, logDate?: string) => {
    if (slug !== activeSlug) void selectProject(slug);
    if (logDate) openLog(logDate);
    else setSection('home');
  };

  const openTopic = (ref: string | null) => {
    setPeek(null);
    setTopicRef(ref);
    setSection('wiki');
  };

  /** A clicked `[[topic]]` opens as a popup at the link; without an anchor it goes straight to the page. */
  const peekTopic = (ref: string, anchor?: HTMLElement) => (anchor ? setPeek({ ref, anchor: anchor.getBoundingClientRect() }) : openTopic(ref));

  return (
    <MotionConfig reducedMotion="user">
    <div className="flex h-full" style={{ fontSize: 'var(--font-size-md)' }}>
      <main className="relative flex min-w-0 flex-1 flex-col">
        <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-auto">
        <LabToolbar
          projects={projects}
          project={project}
          section={section}
          logDateLabel={date !== today ? formatShortDate(date) : null}
          onSelectProject={(slug) => (section === 'projects' ? openProject(slug) : void selectProject(slug))}
          onSection={(next) => (next === 'log' ? openLog(today) : next === 'wiki' ? openTopic(null) : setSection(next))}
          onNewProject={() => setCreating({ parent: null })}
        />

        <div className="mx-auto flex max-w-4xl flex-col gap-4 px-8 pb-6 pt-8">
          <AnimatePresence>
            {error && (
              <motion.div key="error" role="alert" {...POP_MOTION} className="flex items-start gap-3 rounded-tab border border-accent-link-broken px-3 py-2 text-accent-link-broken">
                <span className="min-w-0 flex-1">{error}</span>
                <button type="button" onClick={dismissError} className="shrink-0 hover:text-fg-prominent">dismiss</button>
              </motion.div>
            )}
          </AnimatePresence>
          {/* Re-keyed per project and section so each switch rises in; the day is left out so a draft in the composer survives ⌘[ / ⌘]. */}
          <div key={`${activeSlug}:${section}:${section === 'wiki' ? topicRef : ''}`} className="lab-rise flex flex-col gap-4">
          {!isLoaded ? (
            <p className="text-fg-faint">Loading…</p>
          ) : section === 'projects' ? (
            <LabHomepage
              projects={projects}
              allEntries={allEntries}
              allTodos={allTodos}
              today={today}
              onOpenProject={(slug) => openProject(slug)}
              onOpenLog={(slug, logDate) => openProject(slug, logDate)}
              onNewProject={() => setCreating({ parent: null })}
            />
          ) : !project ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center text-fg-muted">
              <Flask size={ICON_SIZE['2xl']} style={{ color: LAB_COLOR }} />
              <p>A dated log of what you ran and why, one project at a time.<br />It lives as plain markdown under Lab/ in your vault.</p>
              <button type="button" onClick={() => setCreating({ parent: null })} className={ACTION_BUTTON}><Plus size={ICON_SIZE.md} /> New project</button>
            </div>
          ) : section === 'home' ? (
            <LabProjectHome
              project={project}
              subprojects={projects.filter((candidate) => candidate.info.parent === project.slug)}
              entries={entries}
              today={today}
              onOpenLog={openLog}
              onOpenNote={setEditingPath}
              onSelectProject={(slug) => void selectProject(slug)}
              onNewSubproject={() => setCreating({ parent: project.slug })}
            />
          ) : section === 'log' ? (
            <LabDayLog
              project={project.slug}
              projectNames={projectNames}
              date={date}
              today={today}
              entries={entries}
              todos={todos}
              onDate={setDate}
              onOpenTopic={peekTopic}
            />
          ) : section === 'review' ? (
            <LabReview
              project={project.slug}
              projectName={project.info.name}
              projectNames={projectNames}
              entries={entries}
              todos={todos}
              allEntries={allEntries}
              today={today}
              onOpenLog={openLog}
              onOpenTopic={peekTopic}
            />
          ) : (
            <LabWiki project={project} projects={projects} entries={entries} selected={topicRef} onSelect={openTopic} onPeek={peekTopic} onOpenLog={openLog} />
          )}
          </div>
        </div>
        </div>

        {/* Pinned under every project section; outside the re-keyed content, so a draft survives switching sections. */}
        {isLoaded && project && section !== 'projects' && (
          <div className="mx-auto w-full max-w-4xl px-8 pb-4 pt-2">
            <LabComposer
              openQuestions={openQuestions}
              logDateLabel={logDate !== today ? formatShortDate(logDate) : null}
              onAdd={(draft) => void saveEntry(logDate, draft)}
              onAddTodo={(text) => void addTodo(logDate, text)}
            />
          </div>
        )}
      </main>

      <AnimatePresence>
      {creating && (
        <LabNewProjectForm
          key="new-project"
          today={today}
          projects={projects}
          defaultParent={creating.parent}
          onSave={(info) => {
            setCreating(null);
            setSection('home');
            void createProject(info);
          }}
          onClose={() => setCreating(null)}
        />
      )}
      {editingPath && <LabFileEditor key={editingPath} path={editingPath} onClose={() => setEditingPath(null)} />}
      <AnimatePresence>
        {peek && <LabTopicPeek key={`${peek.ref}:${peek.anchor.top}:${peek.anchor.left}`} target={peek} onClose={closePeek} onMaximize={openTopic} />}
      </AnimatePresence>
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}
