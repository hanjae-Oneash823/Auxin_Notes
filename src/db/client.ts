import Database from '@tauri-apps/plugin-sql';
import { invoke } from '@tauri-apps/api/core';
import initSql from './migrations/0001_init.sql?raw';
import stickyNotesSql from './migrations/0002_sticky_notes.sql?raw';
import labSql from './migrations/lab/0001_lab.sql?raw';

let dbInstance: Database | null = null;
let dbVaultRoot: string | null = null;

/**
 * Opens (or reuses) the connection to `<vaultRoot>/.auxin/index.sqlite` and
 * applies the schema. Safe to call repeatedly for the same vault — migrations
 * are idempotent (`CREATE ... IF NOT EXISTS`).
 */
export async function getDb(vaultRoot: string): Promise<Database> {
  if (dbInstance && dbVaultRoot === vaultRoot) {
    return dbInstance;
  }
  if (dbInstance) {
    await dbInstance.close();
    dbInstance = null;
  }

  await invoke('ensure_dir', { path: `${vaultRoot}/.auxin` });

  const db = await Database.load(`sqlite:${vaultRoot}/.auxin/index.sqlite`);
  await db.execute('PRAGMA journal_mode=WAL;');
  // SQLite ignores the schema's declared ON DELETE CASCADE/SET NULL unless
  // FK enforcement is turned on per-connection — it defaults off.
  await db.execute('PRAGMA foreign_keys=ON;');
  await runMigrations(db);

  dbInstance = db;
  dbVaultRoot = vaultRoot;
  return db;
}

/** Strips `-- line comments` before splitting on `;` — a comment containing
 *  its own semicolon (e.g. "tombstone; file missing") would otherwise split
 *  a statement in half, producing "incomplete input" from SQLite. Naive but
 *  sufficient: this schema file has no string literals containing `--`. */
export function stripSqlLineComments(sql: string): string {
  return sql
    .split('\n')
    .map((line) => {
      const commentIndex = line.indexOf('--');
      return commentIndex === -1 ? line : line.slice(0, commentIndex);
    })
    .join('\n');
}

async function runMigrations(db: Database): Promise<void> {
  // The first lab schema keyed rows by notes.id; lab files are no longer notes. Derived data, so drop and re-derive.
  const labColumns = await db.select<{ name: string }[]>('PRAGMA table_info(lab_entries)');
  if (labColumns.some((column) => column.name === 'note_id')) {
    for (const table of ['lab_runs', 'lab_todos', 'lab_entries']) await db.execute(`DROP TABLE IF EXISTS ${table}`);
  }

  for (const migrationSql of [initSql, stickyNotesSql, labSql]) {
    const statements = stripSqlLineComments(migrationSql)
      .split(';')
      .map((statement) => statement.trim())
      .filter(Boolean);

    for (const statement of statements) {
      await db.execute(statement);
    }
  }

  // Entries indexed before run/result were retired: drop their files so reconcile re-derives them from disk.
  await db.execute("DELETE FROM lab_files WHERE path IN (SELECT path FROM lab_entries WHERE kind IN ('run', 'result'))");

  // `CREATE TABLE IF NOT EXISTS` is a no-op against a table that already
  // exists — it can't retroactively add a column the schema gains later.
  // This is the one case that needs an explicit ALTER: a database created
  // before `needs_attention` was added to the schema.
  await ensureColumn(db, 'notes', 'needs_attention', 'INTEGER NOT NULL DEFAULT 0');
  await ensureColumn(db, 'notes', 'is_hub', 'INTEGER NOT NULL DEFAULT 0');
  await ensureColumn(db, 'notes', 'hub_folder', 'TEXT');
  await ensureColumn(db, 'notes', 'hub_recursive', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn(db, 'notes', 'is_canvas', 'INTEGER NOT NULL DEFAULT 0');
}

async function ensureColumn(
  db: Database,
  table: string,
  column: string,
  definition: string,
): Promise<void> {
  const columns = await db.select<{ name: string }[]>(`PRAGMA table_info(${table})`);
  if (columns.some((c) => c.name === column)) return;
  await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
