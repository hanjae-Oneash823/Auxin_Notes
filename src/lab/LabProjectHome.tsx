import { useMemo } from 'react';
import { ArrowRight, PencilSimple } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { addDays } from '../health/sleepTime';
import { ASK_PI_TAG, KIND_LABELS, projectFilePath } from './labFormat';
import type { StoredEntry } from './labIndex';
import { ProjectImageControl } from './LabProjectImage';
import type { LabProject } from './labStore';
import { ACTION_BUTTON, CARD, CHIP, KIND_COLOR, SECTION_LABEL, TEXT_BUTTON, answeredQuestionRefs, formatShortDate, isAnswered } from './labUi';

const ACTIVITY_WEEKS = 12;
const THUMB_PX = 64;

interface LabProjectHomeProps {
  project: LabProject;
  /** Direct children; their entries are already in `entries`. */
  subprojects: LabProject[];
  entries: StoredEntry[];
  today: string;
  onOpenLog: (date: string) => void;
  onOpenNote: (relativePath: string) => void;
  onSelectProject: (slug: string) => void;
  onNewSubproject: () => void;
}

/** Answers "where was I?" first, then the project's standing lists. */
export function LabProjectHome({ project, subprojects, entries, today, onOpenLog, onOpenNote, onSelectProject, onNewSubproject }: LabProjectHomeProps) {
  const { info } = project;
  const answered = useMemo(() => answeredQuestionRefs(entries), [entries]);
  const openQuestions = entries.filter((entry) => entry.kind === 'question' && !isAnswered(entry, answered)).reverse();
  const lastBeforeToday = [...entries].reverse().find((entry) => entry.date < today);
  const todayCount = entries.filter((entry) => entry.date === today).length;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-4">
        <ProjectImageControl project={project} size={THUMB_PX} />
        <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-center gap-3">
          <h1 className="font-semibold text-fg-prominent" style={{ fontSize: 'var(--font-size-lg)' }}>{info.name}</h1>
          <button type="button" onClick={() => onOpenNote(projectFilePath(project.slug))} className={TEXT_BUTTON} title="Edit project.md (goal, status)">
            <PencilSimple size={ICON_SIZE.sm} /> edit
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className={CHIP} style={{ color: info.status === 'active' ? 'var(--accent-status-dot)' : undefined }}>{info.status}</span>
          {info.started && <span className={CHIP}>started {formatShortDate(info.started)} {info.started.slice(0, 4)}</span>}
          <span className={CHIP}>today: {todayCount} entr{todayCount === 1 ? 'y' : 'ies'}</span>
        </div>
        </div>
      </header>

      <div className="flex flex-col gap-4">
        {info.goal && (
          <section className="flex flex-col gap-1">
            <span className={SECTION_LABEL}>Goal</span>
            <p className="whitespace-pre-wrap text-fg">{info.goal}</p>
          </section>
        )}
        <section className="flex flex-col gap-2 rounded-tab border border-dashed border-border px-3 py-2.5">
          <div className="flex items-center justify-between">
            <span className={SECTION_LABEL}>Where you left off</span>
            {lastBeforeToday && <span className="text-fg-faint">{formatShortDate(lastBeforeToday.date)}, {lastBeforeToday.time}</span>}
          </div>
          {lastBeforeToday ? (
            <p className="line-clamp-3 whitespace-pre-wrap text-fg">
              <span style={{ color: KIND_COLOR[lastBeforeToday.kind] }}>{KIND_LABELS[lastBeforeToday.kind]} </span>
              {lastBeforeToday.body.replace(ASK_PI_TAG, '')}
            </p>
          ) : (
            <p className="text-fg-faint">No earlier days logged yet.</p>
          )}
          <button type="button" onClick={() => onOpenLog(today)} className={`${ACTION_BUTTON} self-end`}>
            open today's log <ArrowRight size={ICON_SIZE.sm} />
          </button>
        </section>
      </div>

      <section className={`${CARD} flex flex-col gap-1.5 px-3 py-2.5`}>
        <span className={SECTION_LABEL}>Open questions {openQuestions.length || ''}</span>
        {openQuestions.length === 0 && <p className="text-fg-faint">None open. Log a question from the day log; tick ask PI to flag it.</p>}
        {openQuestions.map((entry) => (
          <button key={entry.id} type="button" onClick={() => onOpenLog(entry.date)} className="flex items-start gap-2 text-left hover:text-fg-prominent">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: KIND_COLOR.question }} />
            <span className="min-w-0 flex-1 text-fg">{entry.body.replace(ASK_PI_TAG, '').trim()}</span>
            {entry.body.includes(ASK_PI_TAG) && <span className={CHIP} style={{ color: 'var(--accent-warning)' }}>ask PI</span>}
          </button>
        ))}
      </section>

      <section className={`${CARD} flex flex-col gap-1.5 px-3 py-2.5`}>
        <div className="flex items-center justify-between">
          <span className={SECTION_LABEL}>Sub-projects {subprojects.length || ''}</span>
          <button type="button" onClick={onNewSubproject} className={TEXT_BUTTON}>+ sub-project</button>
        </div>
        {subprojects.length === 0 && <p className="text-fg-faint">None. Everything logged in a sub-project also shows up here.</p>}
        {subprojects.map((child) => {
          const childEntries = entries.filter((entry) => entry.project === child.slug);
          const last = childEntries[childEntries.length - 1];
          return (
            <button key={child.slug} type="button" onClick={() => onSelectProject(child.slug)} className="flex items-center gap-2 text-left hover:text-fg-prominent">
              <span className="min-w-0 flex-1 truncate text-fg">{child.info.name}</span>
              <span className="shrink-0 text-fg-faint">{child.info.status} · {childEntries.length} entr{childEntries.length === 1 ? 'y' : 'ies'}{last ? ` · last ${formatShortDate(last.date)}` : ''}</span>
            </button>
          );
        })}
      </section>

      <Activity entries={entries} today={today} onOpenLog={onOpenLog} />
    </div>
  );
}

function Activity({ entries, today, onOpenLog }: { entries: StoredEntry[]; today: string; onOpenLog: (date: string) => void }) {
  const countByDate = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of entries) counts.set(entry.date, (counts.get(entry.date) ?? 0) + 1);
    return counts;
  }, [entries]);
  const maxCount = Math.max(1, ...countByDate.values());
  // Columns are weeks ending with the current one; rows Monday..Sunday.
  const weekday = (new Date(`${today}T12:00:00`).getDay() + 6) % 7;
  const start = addDays(today, -weekday - (ACTIVITY_WEEKS - 1) * 7);
  const days = Array.from({ length: ACTIVITY_WEEKS * 7 }, (_, index) => addDays(start, index));
  const count = (kind: StoredEntry['kind']) => entries.filter((entry) => entry.kind === kind).length;

  return (
    <section className="flex flex-col gap-2">
      <span className={SECTION_LABEL}>Last {ACTIVITY_WEEKS} weeks</span>
      <div className="flex items-start gap-6">
        <div className="grid grid-flow-col grid-rows-7 gap-[3px]">
          {days.map((day) => {
            const dayCount = countByDate.get(day) ?? 0;
            const isFuture = day > today;
            return (
              <button
                key={day}
                type="button"
                disabled={isFuture}
                onClick={() => onOpenLog(day)}
                title={`${formatShortDate(day)}: ${dayCount} entr${dayCount === 1 ? 'y' : 'ies'}`}
                className="h-2.5 w-2.5 disabled:opacity-0"
                style={{ background: dayCount ? `color-mix(in srgb, var(--accent-lab) ${25 + (75 * dayCount) / maxCount}%, transparent)` : 'var(--border-subtle)' }}
              />
            );
          })}
        </div>
        <p className="text-fg-muted">
          <span className="text-fg">{countByDate.size} log days</span> · {count('analysis')} analyses · {count('decision')} decisions · {count('deadend')} dead ends
        </p>
      </div>
    </section>
  );
}
