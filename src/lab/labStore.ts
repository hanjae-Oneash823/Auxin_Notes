import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import { getDb } from '../db/client';
import { syncFile } from '../vault/syncEngine';
import { blobToBase64, extensionForMimeType } from '../vault/imageBlob';
import { localDateKey } from '../db/queries/planner/util';
import {
  appendEntry, attachmentLink, attachmentPath, dayLogPath, insertTodo, parseProjectFile, parseTopicFile, projectFilePath, projectImagePath, projectScope, removeEntry, replaceEntry, serializeProjectFile,
  serializeTopicFile, setTodoState, slugify, topicFilePath, type LabEntryDraft, type LabProjectInfo, type LabTopic, type TodoState,
} from './labFormat';
import { listEntries, listProjectFiles, listTodos, listTopicFiles, type StoredEntry, type StoredTodo } from './labIndex';

export interface LabProject {
  slug: string;
  info: LabProjectInfo;
}

export interface LabTopicFile {
  slug: string;
  topic: LabTopic;
}

const LAST_PROJECT_KEY = 'auxin.lab.lastProject';
const STATUS_ORDER = { active: 0, paused: 1, archived: 2 } as const;

interface LabState {
  vaultRoot: string | null;
  projects: LabProject[];
  activeSlug: string | null;
  /** The active project's whole log plus its sub-projects', oldest first. */
  entries: StoredEntry[];
  topics: LabTopicFile[];
  todos: StoredTodo[];
  /** Every project's entries and todos, for the homepage. */
  allEntries: StoredEntry[];
  allTodos: StoredTodo[];
  isLoaded: boolean;
  error: string | null;

  load: (vaultRoot: string) => Promise<void>;
  reload: () => Promise<void>;
  selectProject: (slug: string) => Promise<void>;
  dismissError: () => void;
  createProject: (info: LabProjectInfo) => Promise<void>;
  /** Appends `draft` to `date`'s file, or rewrites `existing` in place. */
  saveEntry: (date: string, draft: LabEntryDraft, existing?: StoredEntry) => Promise<void>;
  /** Removes `entry` from its day file. */
  deleteEntry: (entry: StoredEntry) => Promise<void>;
  addTodo: (date: string, text: string) => Promise<void>;
  setTodo: (todo: StoredTodo, state: TodoState) => Promise<void>;
  /** Writes Lab/_wiki/<slug>.md; `slug` is null for a new topic. Returns the slug written. */
  saveTopic: (slug: string | null, topic: LabTopic) => Promise<string | null>;
  /** Raw text of a vault file ('' if missing). Throws on failure so the caller's editor can show it. */
  readFile: (relativePath: string) => Promise<string>;
  /** Overwrites a vault file, re-indexes it, and reloads. Throws on failure. */
  writeFile: (relativePath: string, text: string) => Promise<void>;
  /** Saves a base64 JPEG as the project's thumbnail (null removes it). Returns false on failure, with `error` set. */
  setProjectImage: (slug: string, jpegBase64: string | null) => Promise<boolean>;
  /** Saves a pasted image into the open project's attachments/ and returns the link to write; null on failure, with `error` set. */
  saveLogImage: (image: Blob) => Promise<string | null>;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

async function readIfExists(absolutePath: string): Promise<string | null> {
  const existing = await invoke<string[]>('existing_paths', { paths: [absolutePath] });
  // A read error on a file that does exist must surface, never be mistaken for "new file" and overwritten.
  return existing.length > 0 ? await invoke<string>('read_note', { path: absolutePath }) : null;
}

async function fetchTopics(vaultRoot: string): Promise<LabTopicFile[]> {
  const files = await listTopicFiles(await getDb(vaultRoot));
  return files.map(({ slug, body }) => ({ slug, topic: parseTopicFile(body, slug) })).sort((a, b) => a.topic.name.localeCompare(b.topic.name));
}

async function fetchProjects(vaultRoot: string): Promise<LabProject[]> {
  const files = await listProjectFiles(await getDb(vaultRoot));
  const projects = files.map(({ slug, body }) => ({ slug, info: parseProjectFile(body, slug) }));
  return projects.sort((a, b) => STATUS_ORDER[a.info.status] - STATUS_ORDER[b.info.status] || a.info.name.localeCompare(b.info.name));
}

export const useLabStore = create<LabState>((set, get) => {
  async function loadProjectData(): Promise<void> {
    const { vaultRoot, activeSlug, projects } = get();
    if (!vaultRoot) return;
    const db = await getDb(vaultRoot);
    // ponytail: the homepage loads every project's log; a per-project summary query if this gets slow.
    const allSlugs = projects.map((project) => project.slug);
    const hasProjects = allSlugs.length > 0; // `IN ()` is invalid SQL
    const [topics, allEntries, allTodos] = await Promise.all([
      fetchTopics(vaultRoot),
      hasProjects ? listEntries(db, allSlugs) : Promise.resolve([]),
      hasProjects ? listTodos(db, allSlugs) : Promise.resolve([]),
    ]);
    if (!activeSlug) {
      set({ entries: [], todos: [], topics, allEntries, allTodos });
      return;
    }
    const scope = new Set(projectScope(activeSlug, Object.fromEntries(projects.map((project) => [project.slug, project.info.parent]))));
    const entries = allEntries.filter((entry) => scope.has(entry.project));
    const todos = allTodos.filter((todo) => scope.has(todo.project));
    if (get().activeSlug === activeSlug) set({ entries, todos, topics, allEntries, allTodos });
  }

  /** Reads a vault file (null if missing), writes `transform`'s result, re-indexes it, and reloads. Failures land in `error`. */
  async function editFile(relativePath: string, transform: (text: string | null) => string): Promise<void> {
    const { vaultRoot } = get();
    if (!vaultRoot) {
      set({ error: 'No vault is open.' });
      return;
    }
    try {
      const absolutePath = `${vaultRoot}/${relativePath}`;
      const next = transform(await readIfExists(absolutePath));
      await invoke('write_note', { path: absolutePath, content: next });
      await syncFile(vaultRoot, absolutePath);
      await loadProjectData();
    } catch (error) {
      set({ error: messageOf(error) });
    }
  }

  function requireProject(): string {
    const { activeSlug } = get();
    if (!activeSlug) throw new Error('Pick or create a project first.');
    return activeSlug;
  }

  return {
    vaultRoot: null,
    projects: [],
    activeSlug: null,
    entries: [],
    todos: [],
    topics: [],
    allEntries: [],
    allTodos: [],
    isLoaded: false,
    error: null,

    load: async (vaultRoot) => {
      set({ vaultRoot, isLoaded: false, error: null });
      try {
        const projects = await fetchProjects(vaultRoot);
        const remembered = localStorage.getItem(LAST_PROJECT_KEY);
        const activeSlug = projects.find((project) => project.slug === remembered)?.slug ?? projects[0]?.slug ?? null;
        set({ projects, activeSlug });
        await loadProjectData();
      } catch (error) {
        set({ error: messageOf(error) });
      }
      set({ isLoaded: true });
    },

    reload: async () => {
      const { vaultRoot } = get();
      if (!vaultRoot) return;
      try {
        set({ projects: await fetchProjects(vaultRoot) });
        await loadProjectData();
      } catch (error) {
        set({ error: messageOf(error) });
      }
    },

    selectProject: async (slug) => {
      localStorage.setItem(LAST_PROJECT_KEY, slug);
      set({ activeSlug: slug, entries: [], todos: [] });
      try {
        await loadProjectData();
      } catch (error) {
        set({ error: messageOf(error) });
      }
    },

    dismissError: () => set({ error: null }),

    createProject: async (info) => {
      const { vaultRoot, projects } = get();
      if (!vaultRoot) return;
      const base = slugify(info.name);
      let slug = base;
      for (let n = 2; projects.some((project) => project.slug === slug); n++) slug = `${base}-${n}`;
      try {
        const absolutePath = `${vaultRoot}/${projectFilePath(slug)}`;
        if (info.parent && !projects.some((project) => project.slug === info.parent)) throw new Error(`No project "${info.parent}" to nest under.`);
        if (await readIfExists(absolutePath)) throw new Error(`Lab/${slug}/project.md already exists.`);
        await invoke('write_note', { path: absolutePath, content: serializeProjectFile(info) });
        await syncFile(vaultRoot, absolutePath);
        set({ projects: await fetchProjects(vaultRoot) });
        await get().selectProject(slug);
      } catch (error) {
        set({ error: messageOf(error) });
      }
    },

    saveEntry: async (date, draft, existing) => {
      try {
        const project = existing?.project ?? requireProject();
        await editFile(dayLogPath(project, existing?.date ?? date), (text) => {
          if (!existing) return appendEntry(text, date, draft);
          if (text === null) throw new Error('The day file for that entry is gone.');
          return replaceEntry(text, existing.ord, draft);
        });
      } catch (error) {
        set({ error: messageOf(error) });
      }
    },

    deleteEntry: async (entry) => {
      try {
        await editFile(dayLogPath(entry.project, entry.date), (text) => {
          if (text === null) throw new Error('The day file for that entry is gone.');
          return removeEntry(text, entry);
        });
      } catch (error) {
        set({ error: messageOf(error) });
      }
    },

    addTodo: async (date, text) => {
      try {
        await editFile(dayLogPath(requireProject(), date), (current) => insertTodo(current, date, text));
      } catch (error) {
        set({ error: messageOf(error) });
      }
    },

    setTodo: async (todo, state) => {
      try {
        await editFile(todo.path, (current) => {
          if (current === null) throw new Error('The day file for that todo is gone.');
          return setTodoState(current, todo.line, todo.text, state);
        });
      } catch (error) {
        set({ error: messageOf(error) });
      }
    },

    saveTopic: async (slug, topic) => {
      const { vaultRoot, topics } = get();
      if (!vaultRoot) return null;
      const name = topic.name.trim();
      if (!name) {
        set({ error: 'A topic needs a name.' });
        return null;
      }
      let target = slug;
      if (!target) {
        const base = slugify(name);
        target = base;
        for (let n = 2; topics.some((existing) => existing.slug === target); n++) target = `${base}-${n}`;
      }
      try {
        const absolutePath = `${vaultRoot}/${topicFilePath(target)}`;
        if (!slug && (await readIfExists(absolutePath))) throw new Error(`${topicFilePath(target)} already exists.`);
        await invoke('write_note', { path: absolutePath, content: serializeTopicFile({ ...topic, name }) });
        await syncFile(vaultRoot, absolutePath);
        await loadProjectData();
        return target;
      } catch (error) {
        set({ error: messageOf(error) });
        return null;
      }
    },

    readFile: async (relativePath) => {
      const { vaultRoot } = get();
      if (!vaultRoot) throw new Error('No vault is open.');
      return (await readIfExists(`${vaultRoot}/${relativePath}`)) ?? '';
    },

    writeFile: async (relativePath, text) => {
      const { vaultRoot } = get();
      if (!vaultRoot) throw new Error('No vault is open.');
      const absolutePath = `${vaultRoot}/${relativePath}`;
      await invoke('write_note', { path: absolutePath, content: text });
      await syncFile(vaultRoot, absolutePath);
      // project.md feeds the project list too, so refetch everything.
      await get().reload();
    },

    saveLogImage: async (image) => {
      try {
        const { vaultRoot } = get();
        if (!vaultRoot) throw new Error('No vault is open.');
        const project = requireProject();
        const now = new Date();
        const clock = [now.getHours(), now.getMinutes(), now.getSeconds()].map((part) => String(part).padStart(2, '0')).join('');
        // Random suffix: several images pasted in the same second must not overwrite each other.
        const name = `${localDateKey(now)}-${clock}-${Math.random().toString(36).slice(2, 6)}.${extensionForMimeType(image.type)}`;
        const path = `${vaultRoot}/${attachmentPath(project, name)}`;
        await invoke('ensure_dir', { path: path.slice(0, path.lastIndexOf('/')) });
        await invoke('write_binary_file', { path, base64Data: await blobToBase64(image) });
        return attachmentLink(name);
      } catch (error) {
        set({ error: `Image not saved: ${messageOf(error)}` });
        return null;
      }
    },

    setProjectImage: async (slug, jpegBase64) => {
      const { vaultRoot } = get();
      if (!vaultRoot) return false;
      try {
        const projectPath = `${vaultRoot}/${projectFilePath(slug)}`;
        const text = await readIfExists(projectPath);
        if (text === null) throw new Error(`${projectFilePath(slug)} is gone.`);
        const info = parseProjectFile(text, slug);
        // A fresh name per save, so the webview never shows a cached old thumbnail.
        const image = jpegBase64 ? `thumbnail-${Date.now()}.jpg` : undefined;
        if (image && jpegBase64) await invoke('write_binary_file', { path: `${vaultRoot}/${projectImagePath(slug, image)}`, base64Data: jpegBase64 });
        await invoke('write_note', { path: projectPath, content: serializeProjectFile({ ...info, image }) });
        await syncFile(vaultRoot, projectPath);
        if (info.image) {
          // The new image is already saved; a leftover old file is harmless, so just log it.
          await invoke('delete_note', { path: `${vaultRoot}/${projectImagePath(slug, info.image)}` }).catch((error: unknown) => console.error('[lab] old thumbnail not removed', error));
        }
        set({ projects: await fetchProjects(vaultRoot) });
        return true;
      } catch (error) {
        set({ error: messageOf(error) });
        return false;
      }
    },
  };
});
