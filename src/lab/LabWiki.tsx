import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { ArrowLeft, BookOpenText, LinkSimple, Plus, X } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { toOpenableUrl } from '../editor/extensions/bareUrlPlugin';
import { cleanExcerpt } from '../notes/home/cleanExcerpt';
import { FIELD_CLASS } from '../planner/plannerStyles';
import { useVaultStore } from '../vault/vaultStore';
import { KIND_LABELS, TOPIC_FILE_PATH, serializeTopicFile, topicKey, topicRefs, type LabTopic } from './labFormat';
import type { StoredEntry } from './labIndex';
import type { LabProject, LabTopicFile } from './labStore';
import { useLabStore } from './labStore';
import { ACTION_BUTTON, CARD, CHIP, KIND_COLOR, SECTION_LABEL, TEXT_BUTTON, formatShortDate } from './labUi';
import { LabWikiEditor } from './LabWikiEditor';

/** Typing pauses this long before the topic file is written. */
const SAVE_DELAY_MS = 600;
/** The editor text column's width (.cm-content in editor/extensions/theme.ts), so the links box lines up with it. */
const TEXT_COLUMN_WIDTH = 'min(var(--width-content-max), calc(100% - 2 * var(--space-toc-gutter)))';

interface LabWikiProps {
  project: LabProject;
  projects: LabProject[];
  entries: StoredEntry[];
  /** A topic slug or a `[[name]]` as written; null shows the topic list. */
  selected: string | null;
  onSelect: (ref: string | null) => void;
  /** Opens a `[[topic]]` from the links box as a popup at the clicked link. */
  onPeek: (ref: string, anchor: HTMLElement) => void;
  onOpenLog: (date: string) => void;
}

export const findTopic = (topics: LabTopicFile[], ref: string) =>
  topics.find((file) => file.slug === ref || topicKey(file.topic.name) === topicKey(ref)) ?? null;

/** Entries in the open scope that link `[[topic]]`, newest first. */
function mentionsOf(file: LabTopicFile, entries: StoredEntry[]): StoredEntry[] {
  const keys = new Set([file.slug, topicKey(file.topic.name)]);
  return entries.filter((entry) => topicRefs(`${entry.title ?? ''} ${entry.body}`).some((ref) => keys.has(topicKey(ref)))).reverse();
}

/** Lab-only notes on recurring things (a protein, a dataset, a method), shared by every project. */
export function LabWiki({ project, projects, entries, selected, onSelect, onPeek, onOpenLog }: LabWikiProps) {
  const topics = useLabStore((state) => state.topics);
  const saveTopic = useLabStore((state) => state.saveTopic);
  const [query, setQuery] = useState('');

  if (selected !== null) {
    return (
      <TopicPage
        // Keyed by the ref, not the file: creating the file on first edit must not remount the editor.
        key={selected}
        file={findTopic(topics, selected)}
        draftName={selected}
        project={project}
        projects={projects}
        entries={entries}
        onSelect={onSelect}
        onPeek={onPeek}
        onOpenLog={onOpenLog}
      />
    );
  }

  async function openOrCreate(name: string) {
    const existing = findTopic(topics, name);
    if (existing) return onSelect(existing.slug);
    const slug = await saveTopic(null, { name, body: '', links: [] });
    if (slug) onSelect(slug);
  }

  const needle = query.trim().toLowerCase();
  const shown = topics.filter((file) => !needle || `${file.topic.name} ${file.topic.body}`.toLowerCase().includes(needle));
  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center gap-3">
        <h1 className="font-semibold text-fg-prominent" style={{ fontSize: 'var(--font-size-lg)' }}>Wiki</h1>
        <span className="text-fg-faint">shared by every lab project. Link a topic from any entry with [[name]].</span>
      </header>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (query.trim()) void openOrCreate(query.trim());
        }}
      >
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find or create a topic, e.g. PARP1" className={`${FIELD_CLASS} flex-1`} />
        <button type="submit" disabled={!query.trim()} className={`${ACTION_BUTTON} disabled:opacity-40`}>
          <Plus size={ICON_SIZE.sm} /> {findTopic(topics, query.trim() || '\u0000') ? 'open' : 'new topic'}
        </button>
      </form>
      {shown.length === 0 && <p className="py-6 text-center text-fg-faint">{topics.length ? 'No topic matches.' : 'No topics yet.'}</p>}
      <ul className="grid grid-cols-2 gap-3">
        {shown.map((file) => {
          const mentionCount = mentionsOf(file, entries).length;
          const excerpt = cleanExcerpt(file.topic.body);
          return (
            <li key={file.slug}>
              <button type="button" onClick={() => onSelect(file.slug)} className={`${CARD} flex w-full flex-col gap-1 px-3 py-2.5 text-left hover:border-border-strong`}>
                <span className="flex items-center gap-2">
                  <BookOpenText size={ICON_SIZE.md} className="text-fg-faint" />
                  <span className="truncate font-semibold text-fg-prominent">{file.topic.name}</span>
                  {file.topic.links.length > 0 && <span className={`${CHIP} ml-auto`}><LinkSimple size={ICON_SIZE.xs} /> {file.topic.links.length}</span>}
                </span>
                <span className="line-clamp-2 text-fg-muted">{excerpt || <span className="text-fg-faint">Empty.</span>}</span>
                {mentionCount > 0 && <span className="text-fg-faint">{mentionCount} mention{mentionCount === 1 ? '' : 's'} in {project.info.name}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

interface TopicPageProps {
  file: LabTopicFile | null;
  draftName: string;
  project: LabProject;
  projects: LabProject[];
  entries: StoredEntry[];
  onSelect: (ref: string | null) => void;
  onPeek: (ref: string, anchor: HTMLElement) => void;
  onOpenLog: (date: string) => void;
}

/** One topic, always editable: title, markdown body and links autosave; a missing topic is created on its first edit. */
function TopicPage({ file, draftName, project, projects, entries, onSelect, onPeek, onOpenLog }: TopicPageProps) {
  const vaultRoot = useVaultStore((state) => state.vaultRoot);
  const saveTopic = useLabStore((state) => state.saveTopic);
  const initial = file?.topic ?? { name: draftName, body: '', links: [] };
  const [name, setName] = useState(initial.name);
  const [links, setLinks] = useState(initial.links);
  const latest = useRef<LabTopic>(initial);
  const slugRef = useRef(file?.slug ?? null);
  const savedText = useRef(serializeTopicFile(initial));
  const saveChain = useRef(Promise.resolve());
  const timer = useRef<number | undefined>(undefined);
  const mentions = useMemo(() => (file ? mentionsOf(file, entries) : []), [file, entries]);
  const projectName = (slug: string) => projects.find((candidate) => candidate.slug === slug)?.info.name ?? slug;

  /** Writes the latest draft if it changed. Saves run one at a time so a new topic is never created twice. */
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    saveChain.current = saveChain.current.then(async () => {
      const topic = latest.current;
      const text = serializeTopicFile(topic);
      if (!topic.name.trim() || text === savedText.current) return;
      const slug = await saveTopic(slugRef.current, topic);
      if (!slug) return; // saveTopic set the store error; the draft stays for the next try.
      slugRef.current = slug;
      savedText.current = text;
    });
  }, [saveTopic]);

  function update(patch: Partial<LabTopic>) {
    latest.current = { ...latest.current, ...patch };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, SAVE_DELAY_MS);
  }

  // Leaving the page writes whatever is still pending.
  useEffect(() => flush, [flush]);

  function changeLinks(next: string[]) {
    setLinks(next);
    update({ links: next });
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center gap-3">
        <button type="button" onClick={() => onSelect(null)} className={TEXT_BUTTON} aria-label="back to wiki"><ArrowLeft size={ICON_SIZE.md} /> wiki</button>
        <input
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            update({ name: event.target.value });
          }}
          onBlur={flush}
          placeholder="Topic name"
          aria-label="Topic name"
          className="min-w-0 flex-1 bg-transparent font-semibold text-fg-prominent outline-none placeholder:text-fg-faint"
          style={{ fontSize: 'var(--font-size-lg)' }}
        />
      </header>

      <LinksBox links={links} onChange={changeLinks} onOpenTopic={onPeek} />

      {vaultRoot ? (
        <LabWikiEditor
          vaultRoot={vaultRoot}
          value={initial.body}
          onChange={(body) => update({ body })}
          onBlur={flush}
          onNavigate={(path) => {
            const slug = path.match(TOPIC_FILE_PATH)?.[1];
            if (slug) onSelect(slug);
          }}
        />
      ) : (
        <p className="text-fg-faint">No vault is open.</p>
      )}

      {file && (
        <section className={`${CARD} flex flex-col gap-1.5 px-3 py-2.5`}>
          <span className={SECTION_LABEL}>Mentioned in {project.info.name} {mentions.length || ''}</span>
          {mentions.length === 0 && <p className="text-fg-faint">No entries link [[{name}]] yet.</p>}
          {mentions.map((entry) => (
            <button key={entry.id} type="button" onClick={() => onOpenLog(entry.date)} className="flex items-start gap-2 text-left hover:text-fg-prominent">
              <span className="shrink-0 text-fg-faint">{formatShortDate(entry.date)}</span>
              <span className="shrink-0" style={{ color: KIND_COLOR[entry.kind] }}>{KIND_LABELS[entry.kind]}</span>
              <span className="min-w-0 flex-1 truncate text-fg">{entry.title ?? entry.body}</span>
              {entry.project !== project.slug && <span className={CHIP}>{projectName(entry.project)}</span>}
            </button>
          ))}
        </section>
      )}
    </div>
  );
}

interface LinksBoxProps {
  links: string[];
  onChange: (links: string[]) => void;
  onOpenTopic: (name: string, anchor: HTMLElement) => void;
}

interface LinkTarget {
  label: string;
  topic?: string;
  url?: string;
}

/** What a stored link shows and opens: `[[topic]]`, `[label](url)` or a bare URL. */
function describeLink(link: string): LinkTarget {
  const topic = link.match(/^\[\[([^\]]+)\]\]$/)?.[1];
  if (topic) return { label: topic, topic };
  const labelled = link.match(/^\[([^\]]+)\]\((\S+)\)$/);
  if (labelled) return { label: labelled[1], url: toOpenableUrl(labelled[2]) };
  return { label: link.replace(/^https?:\/\/(www\.)?/, ''), url: toOpenableUrl(link) };
}

function LinksBox({ links, onChange, onOpenTopic }: LinksBoxProps) {
  const [input, setInput] = useState('');

  function add() {
    const link = input.trim();
    if (!link) return;
    if (!links.includes(link)) onChange([...links, link]);
    setInput('');
  }

  return (
    <section className={`${CARD} mx-auto flex w-full flex-col gap-1.5 px-3 py-2.5`} style={{ maxWidth: TEXT_COLUMN_WIDTH }}>
      <span className={SECTION_LABEL}>Links {links.length || ''}</span>
      {links.map((link) => {
        const { label, topic, url } = describeLink(link);
        return (
          <div key={link} className="group flex items-center gap-1.5">
            <LinkSimple size={ICON_SIZE.sm} className="shrink-0 text-fg-faint" />
            <button
              type="button"
              title={link}
              onClick={(event) => (topic ? onOpenTopic(topic, event.currentTarget) : url && void openUrl(url))}
              className="min-w-0 flex-1 truncate text-left text-accent-link hover:underline"
            >
              {label}
            </button>
            <button
              type="button"
              onClick={() => onChange(links.filter((other) => other !== link))}
              className={`${TEXT_BUTTON} opacity-0 group-hover:opacity-100 focus:opacity-100`}
              aria-label={`Remove ${label}`}
            >
              <X size={ICON_SIZE.sm} />
            </button>
          </div>
        );
      })}
      <input
        value={input}
        onChange={(event) => setInput(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            add();
          }
        }}
        onBlur={add}
        placeholder="Paste a URL or [[topic]]"
        aria-label="Add a link"
        className="bg-transparent text-fg outline-none placeholder:text-fg-faint"
      />
    </section>
  );
}
