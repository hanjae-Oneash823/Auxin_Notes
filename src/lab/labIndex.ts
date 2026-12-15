import type Database from '@tauri-apps/plugin-sql';
import { DAY_LOG_PATH, PROJECT_FILE_PATH, TOPIC_FILE_PATH, WIKI_FOLDER, parseDayLog, type EntryKind, type LabEntryDraft, type TodoState } from './labFormat';

/** One indexed entry, as the Lab views use it. */
export interface StoredEntry extends LabEntryDraft {
  id: string;
  /** The project whose day file holds it; differs from the open project when it comes from a sub-project. */
  project: string;
  date: string;
  ord: number;
}

export interface StoredTodo {
  path: string;
  project: string;
  line: number;
  date: string;
  text: string;
  state: TodoState;
}

/** Indexes one file under Lab/ (project.md, a day file or a wiki topic); anything else there is ignored. syncEngine calls this instead of note indexing. */
export async function syncLabFile(db: Database, relativePath: string, body: string): Promise<void> {
  if (TOPIC_FILE_PATH.test(relativePath)) {
    await removeLabFile(db, relativePath);
    await db.execute('INSERT INTO lab_files (path, project, date, body, synced_at_ms) VALUES (?, ?, NULL, ?, ?)', [relativePath, WIKI_FOLDER, body, Date.now()]);
    return;
  }
  const day = relativePath.match(DAY_LOG_PATH);
  const projectFile = relativePath.match(PROJECT_FILE_PATH);
  if (!day && !projectFile) return;
  const project = (day ?? projectFile)![1];
  const date = day?.[2] ?? null;
  // Replacing the row cascades away the file's old entries and todos.
  await removeLabFile(db, relativePath);
  await db.execute('INSERT INTO lab_files (path, project, date, body, synced_at_ms) VALUES (?, ?, ?, ?, ?)', [relativePath, project, date, body, Date.now()]);
  if (!date) return;

  const log = parseDayLog(body);
  for (const todo of log.todos) {
    await db.execute('INSERT INTO lab_todos (path, line, project, date, text, state) VALUES (?, ?, ?, ?, ?, ?)', [relativePath, todo.line, project, date, todo.text, todo.state]);
  }
  for (const entry of log.entries) {
    const id = `${project}/${date}#${entry.ord}`;
    await db.execute(
      'INSERT INTO lab_entries (id, path, project, date, time, kind, title, body, ord) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, relativePath, project, date, entry.time, entry.kind, entry.title ?? null, entry.body, entry.ord],
    );
  }
}

export async function removeLabFile(db: Database, relativePath: string): Promise<void> {
  await db.execute('DELETE FROM lab_files WHERE path = ?', [relativePath]);
}

/** Path -> last sync time of every indexed lab file, for startup reconciliation. */
export async function listLabFileSyncTimes(db: Database): Promise<Map<string, number>> {
  const rows = await db.select<{ path: string; synced_at_ms: number }[]>('SELECT path, synced_at_ms FROM lab_files');
  return new Map(rows.map((row) => [row.path, row.synced_at_ms]));
}

interface EntryRow {
  id: string; project: string; date: string; time: string; kind: EntryKind; title: string | null; body: string; ord: number;
}

const orUndefined = <T,>(value: T | null): T | undefined => value ?? undefined;

const placeholders = (values: unknown[]) => values.map(() => '?').join(', ');

// ponytail: loads the projects' whole history at once; page by date range if a scope passes ~10k entries.
export async function listEntries(db: Database, projects: string[]): Promise<StoredEntry[]> {
  const rows = await db.select<EntryRow[]>(
    `SELECT e.id, e.project, e.date, e.time, e.kind, e.title, e.body, e.ord
       FROM lab_entries e
      WHERE e.project IN (${placeholders(projects)})
      ORDER BY e.date, e.time, e.project, e.ord`,
    projects,
  );
  return rows.map((row) => ({
    id: row.id, project: row.project, date: row.date, time: row.time, kind: row.kind, title: orUndefined(row.title), body: row.body, ord: row.ord,
  }));
}

export async function listTodos(db: Database, projects: string[]): Promise<StoredTodo[]> {
  return db.select<StoredTodo[]>(
    `SELECT path, project, line, date, text, state FROM lab_todos WHERE project IN (${placeholders(projects)}) ORDER BY date, project, line`,
    projects,
  );
}

/** Every Lab/<project>/project.md in the index, with its text. */
export async function listProjectFiles(db: Database): Promise<{ slug: string; body: string }[]> {
  const rows = await db.select<{ project: string; body: string }[]>('SELECT project, body FROM lab_files WHERE date IS NULL AND project != ?', [WIKI_FOLDER]);
  return rows.map((row) => ({ slug: row.project, body: row.body }));
}

/** Every Lab/_wiki/<slug>.md in the index, with its text. */
export async function listTopicFiles(db: Database): Promise<{ slug: string; body: string }[]> {
  const rows = await db.select<{ path: string; body: string }[]>('SELECT path, body FROM lab_files WHERE project = ?', [WIKI_FOLDER]);
  return rows.map((row) => ({ slug: row.path.match(TOPIC_FILE_PATH)![1], body: row.body }));
}
