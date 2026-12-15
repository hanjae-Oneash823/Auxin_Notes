// Lab notebook file format (docs/lab-notebook, "File formats"). Pure functions only: the
// markdown in Lab/<project>/ is the source of truth, and these read and write it.

export const ENTRY_KINDS = ['memo', 'plan', 'analysis', 'decision', 'question', 'deadend'] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export interface LabEntryDraft {
  time: string; // HH:MM, local
  kind: EntryKind;
  title?: string;
  body: string;
}

export interface LabEntry extends LabEntryDraft {
  ord: number;
  startLine: number;
  endLine: number; // exclusive
}

export type TodoState = 'open' | 'done' | 'dropped';
export interface LabTodo {
  line: number;
  text: string;
  state: TodoState;
}

export interface DayLog {
  todos: LabTodo[];
  entries: LabEntry[];
}

/** Kinds that old day files still use; read as their replacements, never written. */
const LEGACY_KINDS: Record<string, EntryKind> = { run: 'memo', result: 'analysis' };
const HEADING = new RegExp(`^## (\\d{2}:\\d{2}) (${[...ENTRY_KINDS, ...Object.keys(LEGACY_KINDS)].join('|')})(?: (.+))?$`);
const TODO = /^- \[( |x|X|-)\] (.*)$/;
const TODO_MARK: Record<TodoState, string> = { open: ' ', done: 'x', dropped: '-' };

// ------------------------------------------------------------------ day log

export function parseDayLog(text: string): DayLog {
  const lines = text.split(/\r?\n/);
  const headingLines: number[] = [];
  let isInFence = false;
  lines.forEach((line, index) => {
    if (line.startsWith('```')) isInFence = !isInFence;
    else if (!isInFence && HEADING.test(line)) headingLines.push(index);
  });

  const preambleEnd = headingLines[0] ?? lines.length;
  const todos: LabTodo[] = [];
  for (let line = 0; line < preambleEnd; line++) {
    const match = lines[line].match(TODO);
    if (!match) continue;
    const state: TodoState = match[1] === ' ' ? 'open' : match[1] === '-' ? 'dropped' : 'done';
    todos.push({ line, text: match[2].trim(), state });
  }

  const entries = headingLines.map((startLine, ord): LabEntry => {
    const endLine = headingLines[ord + 1] ?? lines.length;
    const [, time, kind, title] = lines[startLine].match(HEADING)!;
    const body = lines.slice(startLine + 1, endLine).join('\n').trim();
    return { ord, startLine, endLine, time, kind: LEGACY_KINDS[kind] ?? (kind as EntryKind), title: title?.trim() || undefined, body };
  });

  return { todos, entries };
}

export function serializeEntry(draft: LabEntryDraft): string {
  const title = draft.title?.replace(/\s+/g, ' ').trim();
  const parts = [`## ${draft.time} ${draft.kind}${title ? ` ${title}` : ''}`];
  if (draft.body.trim()) parts.push(draft.body.trim());
  return parts.join('\n');
}

/** Appends an entry to a day file, creating the file text when `text` is null. */
export function appendEntry(text: string | null, date: string, draft: LabEntryDraft): string {
  const base = text?.trimEnd() || `# ${date}`;
  return `${base}\n\n${serializeEntry(draft)}\n`;
}

export function replaceEntry(text: string, ord: number, draft: LabEntryDraft): string {
  const entry = parseDayLog(text).entries[ord];
  if (!entry) throw new Error('That entry is no longer in the day file. It may have been edited outside Auxin.');
  const lines = text.split(/\r?\n/);
  const isLast = entry.endLine >= lines.length;
  const replacement = serializeEntry(draft).split('\n').concat(isLast ? [''] : ['']);
  return [...lines.slice(0, entry.startLine), ...replacement, ...lines.slice(entry.endLine)].join('\n');
}

/** Removes one entry. Refuses when the entry at `ord` no longer has the expected time and kind, so an outside edit can't make it delete the wrong one. */
export function removeEntry(text: string, expected: Pick<LabEntry, 'ord' | 'time' | 'kind'>): string {
  const entry = parseDayLog(text).entries[expected.ord];
  if (!entry || entry.time !== expected.time || entry.kind !== expected.kind) {
    throw new Error('That entry is no longer where it was in the day file. It may have been edited outside Auxin.');
  }
  const lines = text.split(/\r?\n/);
  return [...lines.slice(0, entry.startLine), ...lines.slice(entry.endLine)].join('\n');
}

/** Adds `- [ ] text` after the day's existing todos (or under its `# date` heading). */
export function insertTodo(text: string | null, date: string, todo: string): string {
  const lines = (text?.trimEnd() || `# ${date}`).split(/\r?\n/);
  const firstHeading = lines.findIndex((line) => HEADING.test(line));
  const preambleEnd = firstHeading === -1 ? lines.length : firstHeading;
  let at = -1;
  for (let line = 0; line < preambleEnd; line++) if (TODO.test(lines[line])) at = line + 1;
  const insert = [`- [ ] ${todo.replace(/\s+/g, ' ').trim()}`];
  if (at === -1) {
    const title = lines.findIndex((line) => line.startsWith('# '));
    at = title === -1 ? 0 : title + 1;
    insert.unshift('');
  }
  if (lines[at] !== undefined && lines[at].trim() !== '') insert.push('');
  lines.splice(at, 0, ...insert);
  return `${lines.join('\n')}\n`;
}

export function setTodoState(text: string, line: number, expectedText: string, state: TodoState): string {
  const lines = text.split(/\r?\n/);
  const match = lines[line]?.match(TODO);
  if (!match || match[2].trim() !== expectedText) {
    throw new Error('That todo moved in the day file. Reload and try again.');
  }
  lines[line] = `- [${TODO_MARK[state]}] ${match[2]}`;
  return lines.join('\n');
}

/** Entry kinds as the user names them in the UI. */
export const KIND_LABELS: Record<EntryKind, string> = {
  memo: 'memo', plan: 'plan', analysis: 'analysis', decision: 'decision', question: 'question', deadend: 'dead end',
};

/** A question's link key, as written on an `answers:` line: `[[2026-10-27#16:10 question]]`. */
export const questionRef = (date: string, time: string) => `[[${date}#${time} question]]`;

/** Labelled lines inside a decision (why / affects / answers / supersedes), pulled out of its body. */
export function splitLabelledLines(body: string): { text: string; fields: [string, string][] } {
  const fields: [string, string][] = [];
  const rest: string[] = [];
  for (const line of body.split('\n')) {
    const match = line.match(/^(why|affects|answers|supersedes):\s*(.*)$/i);
    if (match) fields.push([match[1].toLowerCase(), match[2]]);
    else rest.push(line);
  }
  return { text: rest.join('\n').trim(), fields };
}

export const ASK_PI_TAG = '#ask-pi';

// ------------------------------------------------------------------ project.md

export const PROJECT_STATUSES = ['active', 'paused', 'archived'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export interface LabProjectInfo {
  name: string;
  status: ProjectStatus;
  started?: string;
  /** Slug of the enclosing project; its views include this project's entries. */
  parent?: string;
  /** Square thumbnail's file name, beside project.md. */
  image?: string;
  goal: string;
}

/** A bare file name only, so a hand-edited `image:` can never point outside the project folder. */
const isSafeFileName = (name: string | undefined): name is string => !!name && /^[\w.-]+$/.test(name) && !name.startsWith('.');

const fencedBlock = (tag: string) => new RegExp(`^\`\`\`${tag}\\r?\\n([\\s\\S]*?)\\r?\\n?\`\`\`[ \\t]*$`, 'm');

function blockPairs(text: string, tag: string): [string, string][] {
  const match = text.match(fencedBlock(tag));
  if (!match) return [];
  return match[1].split(/\r?\n/).flatMap((line) => {
    const at = line.indexOf(':');
    return at > 0 ? [[line.slice(0, at).trim(), line.slice(at + 1).trim()] as [string, string]] : [];
  });
}

export function parseProjectFile(text: string, fallbackName: string): LabProjectInfo {
  const meta = Object.fromEntries(blockPairs(text, 'labproject'));
  const goal = text
    .replace(fencedBlock('labproject'), '')
    // Retired: older files carry an empty ```cheatsheet block; a filled one stays visible in the goal so nothing is lost.
    .replace(/^```cheatsheet\r?\n\s*```[ \t]*$/m, '')
    .replace(/^# .*$/m, '')
    .trim();
  const status = (PROJECT_STATUSES as readonly string[]).includes(meta.status) ? (meta.status as ProjectStatus) : 'active';
  return {
    name: text.match(/^# (.+)$/m)?.[1].trim() || fallbackName,
    status,
    started: meta.started || undefined,
    parent: meta.parent || undefined,
    image: isSafeFileName(meta.image) ? meta.image : undefined,
    goal,
  };
}

export function serializeProjectFile(info: LabProjectInfo): string {
  const meta = [`status: ${info.status}`, info.started && `started: ${info.started}`, info.parent && `parent: ${info.parent}`, info.image && `image: ${info.image}`]
    .filter(Boolean)
    .join('\n');
  return [`# ${info.name}`, '```labproject\n' + meta + '\n```', info.goal.trim()]
    .filter(Boolean)
    .join('\n\n') + '\n';
}

export function slugify(name: string): string {
  return name.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-') || 'project';
}

export const LAB_FOLDER = 'Lab';
export const dayLogPath = (project: string, date: string) => `${LAB_FOLDER}/${project}/log/${date}.md`;
export const projectFilePath = (project: string) => `${LAB_FOLDER}/${project}/project.md`;
export const projectImagePath = (project: string, image: string) => `${LAB_FOLDER}/${project}/${image}`;
/** Images pasted into logs live in Lab/<project>/attachments/. */
export const attachmentPath = (project: string, name: string) => `${LAB_FOLDER}/${project}/attachments/${name}`;
/** The `![](…)` target written into a day file: relative to log/, so other markdown apps find the image too. */
export const attachmentLink = (name: string) => `../attachments/${name}`;

/** Vault-relative path of an image link in one of `project`'s day files; null for web URLs, absolute paths, or links leaving the project folder. */
export function resolveLogImage(project: string, href: string): string | null {
  if (/^[a-z][\w+.-]*:/i.test(href) || href.startsWith('/')) return null;
  const parts = [LAB_FOLDER, project, 'log'];
  for (const segment of href.split('/')) {
    if (segment === '..') parts.pop();
    else if (segment && segment !== '.') parts.push(segment);
  }
  return parts.length > 2 && parts[0] === LAB_FOLDER && parts[1] === project ? parts.join('/') : null;
}
/** Everything under Lab/ belongs to the Lab notebook and stays out of the note index and file browsers. */
export const isLabPath = (relativePath: string) => relativePath === LAB_FOLDER || relativePath.startsWith(`${LAB_FOLDER}/`);
export const DAY_LOG_PATH = /^Lab\/([^/]+)\/log\/(\d{4}-\d{2}-\d{2})\.md$/;
export const PROJECT_FILE_PATH = /^Lab\/([^/]+)\/project\.md$/;

/** Slug of `project` plus every project nested under it. A `parent:` cycle stops at the first repeat. */
export function projectScope(project: string, parents: Record<string, string | undefined>): string[] {
  const scope = [project];
  for (let index = 0; index < scope.length; index++) {
    for (const [slug, parent] of Object.entries(parents)) {
      if (parent === scope[index] && !scope.includes(slug)) scope.push(slug);
    }
  }
  return scope;
}

// ------------------------------------------------------------------ wiki topics

// Lab-wide topic notes (a protein, a dataset, a method): Lab/_wiki/<slug>.md. `# name`, free markdown,
// then an optional `## links` list. Older `## in <project>` sections are just part of the markdown now.
export const WIKI_FOLDER = '_wiki';
export const topicFilePath = (slug: string) => `${LAB_FOLDER}/${WIKI_FOLDER}/${slug}.md`;
export const TOPIC_FILE_PATH = /^Lab\/_wiki\/([^/]+)\.md$/;
const LINKS_HEADING = /^## links\s*$/i;

export interface LabTopic {
  name: string;
  /** Free markdown under the title, images included. */
  body: string;
  /** URLs, `[label](url)` or `[[topic]]`, one per `- ` item of the `## links` section. */
  links: string[];
}

export function parseTopicFile(text: string, fallbackName: string): LabTopic {
  const name = text.match(/^# (.+)$/m)?.[1].trim() || fallbackName;
  const body: string[] = [];
  const links: string[] = [];
  let hasTitle = false;
  let isInLinks = false;
  for (const line of text.split(/\r?\n/)) {
    if (LINKS_HEADING.test(line)) isInLinks = true;
    else if (isInLinks && /^## /.test(line)) {
      isInLinks = false;
      body.push(line);
    } else if (isInLinks) {
      const item = line.match(/^\s*[-*]\s+(.+)$/)?.[1].trim();
      if (item) links.push(item);
    } else if (!hasTitle && /^# /.test(line)) hasTitle = true;
    else body.push(line);
  }
  return { name, body: body.join('\n').trim(), links };
}

export function serializeTopicFile(topic: LabTopic): string {
  const links = topic.links.map((link) => link.trim()).filter(Boolean);
  const linkSection = links.length ? `## links\n${links.map((link) => `- ${link}`).join('\n')}` : '';
  return [`# ${topic.name}`, topic.body.trim(), linkSection].filter(Boolean).join('\n\n') + '\n';
}

/** Names inside `[[...]]` in a body, minus question refs (`[[2026-10-27#16:10 question]]`). */
export function topicRefs(body: string): string[] {
  return Array.from(body.matchAll(/\[\[([^\]#|]+)\]\]/g), (match) => match[1].trim());
}

/** Wiki links match a topic by name or slug, case-insensitively. */
export const topicKey = (name: string) => slugify(name);

// ------------------------------------------------------------------ composer

export type ComposerKind = EntryKind | 'todo';

export interface ComposerInput {
  /** Set by `@HH:MM` at the start, to back-date an entry. */
  time?: string;
  body: string;
}

/** Reads `[@HH:MM] text`. The kind comes from the composer's buttons. */
export function parseComposerInput(text: string): ComposerInput {
  const rest = text.trimStart();
  const at = rest.match(/^@([01]\d|2[0-3]):([0-5]\d)\s*/);
  if (!at) return { body: rest.trim() };
  return { time: `${at[1]}:${at[2]}`, body: rest.slice(at[0].length).trim() };
}
