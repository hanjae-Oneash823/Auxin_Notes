import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookOpenText, CalendarBlank, CaretDown, Check, ClockCounterClockwise, Flask, House, Plus, SquaresFour } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import type { LabProject } from './labStore';
import { POP_MOTION, POP_TRANSITION } from './labMotion';
import { TEXT_BUTTON } from './labUi';

/** 'projects' is the all-projects homepage; the rest are views of the active project. */
export type LabSection = 'projects' | 'home' | 'log' | 'wiki' | 'review';

export const PROJECT_DOT: Record<string, string> = { active: 'var(--accent-status-dot)', paused: 'var(--accent-warning)', archived: 'var(--fg-faint)' };
export const INDENT_REM = 0.9;

/** Projects in menu order: each followed by its sub-projects. Projects whose parent is missing sit at the top level. */
export function projectTree(projects: LabProject[]): { project: LabProject; depth: number }[] {
  const slugs = new Set(projects.map((project) => project.slug));
  const rows: { project: LabProject; depth: number }[] = [];
  const seen = new Set<string>();
  const visit = (project: LabProject, depth: number) => {
    if (seen.has(project.slug)) return;
    seen.add(project.slug);
    rows.push({ project, depth });
    for (const child of projects) if (child.info.parent === project.slug) visit(child, depth + 1);
  };
  for (const project of projects) if (!project.info.parent || !slugs.has(project.info.parent)) visit(project, 0);
  // A parent: cycle has no root; still list those projects.
  for (const project of projects) visit(project, 0);
  return rows;
}

interface LabToolbarProps {
  projects: LabProject[];
  project: LabProject | null;
  section: LabSection;
  /** Shown on the Day log tab when the log is open on another day. */
  logDateLabel: string | null;
  onSelectProject: (slug: string) => void;
  onSection: (section: LabSection) => void;
  onNewProject: () => void;
}

/** Floating bar across the top of the Lab view: project picker, section tabs, new project. */
export function LabToolbar({ projects, project, section, logDateLabel, onSelectProject, onSection, onNewProject }: LabToolbarProps) {
  return (
    <div className="pointer-events-none sticky top-3 z-20 flex justify-center px-4">
      <nav
        aria-label="Lab notebook"
        className="pointer-events-auto flex items-center gap-1 rounded-tab border border-border bg-bg-chrome px-1.5 py-1 shadow-lg"
      >
        <span className="flex items-center gap-1.5 px-2 font-semibold text-fg-prominent">
          <Flask size={ICON_SIZE.md} className="text-accent-lab" /> Lab
        </span>
        <Divider />
        <Tab isActive={section === 'projects'} onClick={() => onSection('projects')}><SquaresFour size={ICON_SIZE.md} /> Projects</Tab>
        <ProjectPicker projects={projects} project={project} onSelect={onSelectProject} onNewProject={onNewProject} />
        {project && (
          <>
            <Divider />
            <Tab isActive={section === 'home'} onClick={() => onSection('home')}><House size={ICON_SIZE.md} /> Overview</Tab>
            <Tab isActive={section === 'log'} onClick={() => onSection('log')}>
              <CalendarBlank size={ICON_SIZE.md} /> Day log
              {section === 'log' && logDateLabel && <span className="text-fg-faint">{logDateLabel}</span>}
            </Tab>
            <Tab isActive={section === 'wiki'} onClick={() => onSection('wiki')}><BookOpenText size={ICON_SIZE.md} /> Wiki</Tab>
            <Tab isActive={section === 'review'} onClick={() => onSection('review')}><ClockCounterClockwise size={ICON_SIZE.md} /> Review</Tab>
          </>
        )}
      </nav>
    </div>
  );
}

const Divider = () => <span className="mx-0.5 h-4 w-px bg-border-subtle" aria-hidden />;

function Tab({ isActive, onClick, children }: { isActive: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={isActive ? 'page' : undefined}
      className={`relative flex items-center gap-1.5 rounded-tab px-2.5 py-1 transition-colors duration-panel ease-panel ${
        isActive ? 'text-fg-prominent' : 'text-fg-muted hover:text-fg-prominent'
      }`}
    >
      {/* One highlight shared by all tabs (layoutId), so it slides to the picked tab. */}
      {isActive && <motion.span layoutId="lab-tab-highlight" className="absolute inset-0 rounded-tab bg-bg-packet-active" transition={{ ...POP_TRANSITION, duration: 0.24 }} />}
      <span className="relative flex items-center gap-1.5">{children}</span>
    </button>
  );
}

interface ProjectPickerProps {
  projects: LabProject[];
  project: LabProject | null;
  onSelect: (slug: string) => void;
  onNewProject: () => void;
}

function ProjectPicker({ projects, project, onSelect, onNewProject }: ProjectPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const tree = useMemo(() => projectTree(projects), [projects]);
  const parentName = project?.info.parent ? projects.find((candidate) => candidate.slug === project.info.parent)?.info.name : undefined;

  useEffect(() => {
    if (!isOpen) return;
    const onMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setIsOpen(false);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen]);

  const choose = (action: () => void) => {
    setIsOpen(false);
    action();
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className="flex max-w-[18rem] items-center gap-2 rounded-tab px-2.5 py-1 text-fg-prominent transition-colors duration-panel ease-panel hover:bg-bg-packet-active"
      >
        {project && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: PROJECT_DOT[project.info.status] }} />}
        {parentName && <span className="truncate text-fg-faint">{parentName} /</span>}
        <span className="truncate">{project?.info.name ?? 'No project'}</span>
        <CaretDown size={ICON_SIZE.sm} className={`shrink-0 text-fg-faint transition-transform duration-panel ease-panel ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      <AnimatePresence>
      {isOpen && (
        <motion.div role="menu" {...POP_MOTION} style={{ transformOrigin: 'top left' }} className="absolute left-0 top-full z-30 mt-1.5 flex max-h-[60vh] w-64 flex-col gap-0.5 overflow-auto rounded-tab border border-border bg-bg-chrome p-1 shadow-lg">
          {tree.map(({ project: candidate, depth }) => (
            <button
              key={candidate.slug}
              type="button"
              role="menuitem"
              onClick={() => choose(() => onSelect(candidate.slug))}
              className={`flex items-center gap-2 rounded-tab py-1 pr-2 text-left hover:bg-bg-packet-active ${
                candidate.slug === project?.slug ? 'text-fg-prominent' : 'text-fg-muted hover:text-fg-prominent'
              }`}
              style={{ paddingLeft: `${0.5 + depth * INDENT_REM}rem` }}
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: PROJECT_DOT[candidate.info.status] }} />
              <span className="min-w-0 flex-1 truncate">{candidate.info.name}</span>
              {candidate.slug === project?.slug && <Check size={ICON_SIZE.sm} className="shrink-0 text-accent-lab" />}
            </button>
          ))}
          {tree.length > 0 && <span className="my-1 h-px bg-border-subtle" aria-hidden />}
          <button type="button" role="menuitem" onClick={() => choose(onNewProject)} className={`${TEXT_BUTTON} rounded-tab px-2 py-1 hover:bg-bg-packet-active`}>
            <Plus size={ICON_SIZE.sm} /> New project
          </button>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}
