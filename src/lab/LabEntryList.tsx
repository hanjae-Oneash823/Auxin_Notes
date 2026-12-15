import { AnimatePresence } from 'framer-motion';
import { Fragment, useMemo } from 'react';
import type { StoredEntry } from './labIndex';
import { LabEntryCard } from './LabEntryCard';
import { useLabStore } from './labStore';
import { SECTION_LABEL, answeredQuestionRefs, formatLongDate, isAnswered } from './labUi';

interface LabEntryListProps {
  /** Already filtered and ordered (usually newest first); a date header starts each new day. */
  entries: StoredEntry[];
  /** Entries to look for `answers:` lines in, so questions show as answered; usually the whole scope. */
  answerSource: StoredEntry[];
  /** Slug of the open project; entries from other projects get a project chip. */
  project: string;
  projectNames: Record<string, string>;
  onOpenLog: (date: string) => void;
  onOpenTopic: (ref: string, anchor?: HTMLElement) => void;
}

/** Entries across days, grouped under clickable date headers; each card stays editable in place. */
export function LabEntryList({ entries, answerSource, project, projectNames, onOpenLog, onOpenTopic }: LabEntryListProps) {
  const saveEntry = useLabStore((state) => state.saveEntry);
  const deleteEntry = useLabStore((state) => state.deleteEntry);
  const answered = useMemo(() => answeredQuestionRefs(answerSource), [answerSource]);

  return (
    <ul className="flex flex-col">
      <AnimatePresence initial={false}>
      {entries.map((entry, index) => (
        <Fragment key={entry.id}>
          {entry.date !== entries[index - 1]?.date && (
            <li className="mt-3">
              <button type="button" onClick={() => onOpenLog(entry.date)} className={`${SECTION_LABEL} hover:text-fg-prominent`}>
                {formatLongDate(entry.date)}
              </button>
            </li>
          )}
          <LabEntryCard
            entry={entry}
            isAnswered={isAnswered(entry, answered)}
            onEdit={(draft, existing) => void saveEntry(existing.date, draft, existing)}
            onDelete={(target) => void deleteEntry(target)}
            onOpenTopic={onOpenTopic}
            originName={entry.project !== project ? projectNames[entry.project] ?? entry.project : undefined}
          />
        </Fragment>
      ))}
      </AnimatePresence>
    </ul>
  );
}
