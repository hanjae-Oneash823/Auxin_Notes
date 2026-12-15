import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CaretDown, Check } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { FIELD_CLASS } from '../planner/plannerStyles';
import type { LabProjectInfo } from './labFormat';
import type { LabProject } from './labStore';
import { LabModal, POP_MOTION } from './labMotion';
import { INDENT_REM, PROJECT_DOT, projectTree } from './LabToolbar';
import { ACTION_BUTTON, SECTION_LABEL } from './labUi';

interface LabNewProjectFormProps {
  today: string;
  projects: LabProject[];
  /** Pre-selected parent slug, e.g. when adding a sub-project from a project home. */
  defaultParent: string | null;
  onSave: (info: LabProjectInfo) => void;
  onClose: () => void;
}

/** Writes Lab/<slug>/project.md. Status is edited in that file afterwards. */
export function LabNewProjectForm({ today, projects, defaultParent, onSave, onClose }: LabNewProjectFormProps) {
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [parent, setParent] = useState(defaultParent ?? '');
  const canSave = name.trim() !== '';

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function submit() {
    if (!canSave) return;
    onSave({ name: name.trim(), status: 'active', started: today, parent: parent || undefined, goal: goal.trim() });
  }

  return (
    <LabModal label="New lab project" onClose={onClose} className="w-[460px] max-w-[92vw]">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex flex-col gap-3 p-4"
      >
        <h2 className="font-semibold text-fg-prominent">New lab project</h2>
        <input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Project name" className={FIELD_CLASS} />
        <textarea rows={3} value={goal} onChange={(event) => setGoal(event.target.value)} placeholder="Goal (optional)" className={`${FIELD_CLASS} resize-y`} />
        <div className="flex items-center gap-2">
          <span className={SECTION_LABEL}>Inside</span>
          <ParentPicker projects={projects} value={parent} onChange={setParent} />
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={ACTION_BUTTON}>Cancel</button>
          <button type="submit" disabled={!canSave} className={`${ACTION_BUTTON} border-border-strong text-fg-prominent disabled:opacity-40`}>Create</button>
        </div>
      </form>
    </LabModal>
  );
}

interface ParentPickerProps {
  projects: LabProject[];
  /** Parent slug, '' for top level. */
  value: string;
  onChange: (slug: string) => void;
}

const OPTION_CLASS = 'flex items-center gap-2 rounded-tab py-1 pr-2 text-left outline-none hover:bg-bg-packet-active focus-visible:bg-bg-packet-active';

/** Styled stand-in for a <select>: same tree, dots and pop motion as the toolbar's project picker. */
function ParentPicker({ projects, value, onChange }: ParentPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const tree = useMemo(() => projectTree(projects), [projects]);
  const selected = projects.find((candidate) => candidate.slug === value);

  useEffect(() => {
    if (!isOpen) return;
    // Capture phase: the modal stops mousedown propagation, and Escape must close only this menu, not the dialog.
    const onMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setIsOpen(false);
    };
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [isOpen]);

  const choose = (slug: string) => {
    setIsOpen(false);
    onChange(slug);
  };

  const option = (slug: string, label: string, depth: number, dot?: string) => (
    <button
      key={slug || '(top)'}
      type="button"
      role="option"
      aria-selected={slug === value}
      onClick={() => choose(slug)}
      className={`${OPTION_CLASS} ${slug === value ? 'text-fg-prominent' : 'text-fg-muted hover:text-fg-prominent'}`}
      style={{ paddingLeft: `${0.5 + depth * INDENT_REM}rem` }}
    >
      <span
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={dot ? { background: dot } : { boxShadow: 'inset 0 0 0 1px var(--fg-faint)' }}
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {slug === value && <Check size={ICON_SIZE.sm} className="shrink-0 text-accent-lab" />}
    </button>
  );

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label="Parent project"
        className={`${FIELD_CLASS} flex items-center gap-2 text-left hover:border-border-strong`}
      >
        {selected && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: PROJECT_DOT[selected.info.status] }} />}
        <span className={`min-w-0 flex-1 truncate ${selected ? '' : 'text-fg-muted'}`}>{selected?.info.name ?? 'Top level'}</span>
        <CaretDown size={ICON_SIZE.sm} className={`shrink-0 text-fg-faint transition-transform duration-panel ease-panel ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      <AnimatePresence>
        {isOpen && (
          <motion.div
            role="listbox"
            {...POP_MOTION}
            style={{ transformOrigin: 'top center' }}
            className="absolute inset-x-0 top-full z-30 mt-1.5 flex max-h-64 flex-col gap-0.5 overflow-auto rounded-tab border border-border bg-bg-chrome p-1 shadow-lg"
          >
            {option('', 'Top level', 0)}
            {tree.length > 0 && <span className="my-1 h-px shrink-0 bg-border-subtle" aria-hidden />}
            {tree.map(({ project, depth }) => option(project.slug, project.info.name, depth, PROJECT_DOT[project.info.status]))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
