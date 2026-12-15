-- Lab notebook index (docs/lab-notebook). Derived from the files under Lab/, same rule as
-- 0001_init.sql: rebuilt from disk on every parse, never written any other way.
-- Lab files are deliberately NOT in `notes` (or notes_fts/links/tags), so they never show up in
-- the file tree, search, graph or pickers; the Lab notebook view is their only window.

CREATE TABLE IF NOT EXISTS lab_files (
  path         TEXT PRIMARY KEY,  -- vault-relative: Lab/<project>/project.md or Lab/<project>/log/<date>.md
  project      TEXT NOT NULL,     -- folder name under Lab/
  date         TEXT,              -- YYYY-MM-DD for a day file, NULL for project.md
  body         TEXT NOT NULL,
  synced_at_ms INTEGER NOT NULL   -- compared with the file's mtime by startup reconciliation
);

CREATE TABLE IF NOT EXISTS lab_entries (
  id       TEXT PRIMARY KEY,   -- '<project>/<date>#<ord>'
  path     TEXT NOT NULL REFERENCES lab_files(path) ON DELETE CASCADE,
  project  TEXT NOT NULL,
  date     TEXT NOT NULL,      -- YYYY-MM-DD, local
  time     TEXT NOT NULL,      -- HH:MM
  kind     TEXT NOT NULL,      -- memo|run|result|decision|question|deadend
  title    TEXT,
  body     TEXT NOT NULL,
  ord      INTEGER NOT NULL    -- position in the day file
);
CREATE INDEX IF NOT EXISTS idx_lab_entries_kind ON lab_entries(project, kind, date);
CREATE INDEX IF NOT EXISTS idx_lab_entries_path ON lab_entries(path);

CREATE TABLE IF NOT EXISTS lab_runs (
  entry_id     TEXT PRIMARY KEY REFERENCES lab_entries(id) ON DELETE CASCADE,
  cmd          TEXT NOT NULL,
  host         TEXT,
  cwd          TEXT,
  commit_sha   TEXT,
  uncommitted  INTEGER NOT NULL DEFAULT 0,
  env          TEXT,
  seed         TEXT,
  params_json  TEXT,
  outputs_json TEXT,
  status       TEXT,           -- running|done|failed|oom|timeout|killed
  job_id       TEXT,
  duration     TEXT,           -- as typed, e.g. '1h 20m'
  duration_s   INTEGER,        -- parsed, for sorting and sums
  metrics_json TEXT
);

CREATE TABLE IF NOT EXISTS lab_todos (
  path     TEXT NOT NULL REFERENCES lab_files(path) ON DELETE CASCADE,
  line     INTEGER NOT NULL,
  project  TEXT NOT NULL,
  date     TEXT NOT NULL,      -- the day file it's written in = when it was first noted
  text     TEXT NOT NULL,
  state    TEXT NOT NULL,      -- open|done|dropped
  PRIMARY KEY (path, line)
);
CREATE INDEX IF NOT EXISTS idx_lab_todos_project ON lab_todos(project, state);

-- Lab files indexed as ordinary notes before this rule existed: take them out of the note index.
DELETE FROM notes_fts WHERE id IN (SELECT id FROM notes WHERE path LIKE 'Lab/%');
DELETE FROM notes WHERE path LIKE 'Lab/%'
