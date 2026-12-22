import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

/**
 * Schema changes, oldest first. Each runs once per database, in a transaction,
 * and PRAGMA user_version counts how many have run. Never edit or reorder an
 * entry that has shipped; append a new one.
 */
const migrations: Array<(db: Database.Database) => void> = [createSchema];

/**
 * Opens a session's database and brings its schema up to date. The CLI passes
 * fileMustExist, so that a mistyped session name fails instead of creating one.
 */
export function openDatabase(dbPath: string, options: { fileMustExist?: boolean; timeout?: number } = {}): Database.Database {
  if (!options.fileMustExist) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new Database(dbPath, options);
  try {
    db.pragma("journal_mode = WAL");
    migrate(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function migrate(db: Database.Database): void {
  if (schemaVersion(db) >= migrations.length) {
    return;
  }

  // The server and the CLI can both get here, so check again under the write lock.
  db.transaction(() => {
    for (let version = schemaVersion(db); version < migrations.length; version += 1) {
      migrations[version](db);
      db.pragma(`user_version = ${version + 1}`);
    }
  }).immediate();
}

function schemaVersion(db: Database.Database): number {
  return db.pragma("user_version", { simple: true }) as number;
}

/**
 * Creates the schema, or completes one made before versions were recorded. Those
 * databases all report version 0 but can stop at any earlier set of columns.
 */
function createSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS workers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      display_name TEXT,
      project_id TEXT NOT NULL,
      project_path TEXT NOT NULL,
      runtime_id TEXT NOT NULL,
      runtime_label TEXT NOT NULL,
      command_json TEXT NOT NULL,
      status TEXT NOT NULL,
      activity_text TEXT,
      activity_tool TEXT,
      activity_path TEXT,
      avatar_type TEXT NOT NULL,
      movement_mode TEXT,
      silenced INTEGER NOT NULL DEFAULT 0,
      position_x REAL NOT NULL,
      position_y REAL NOT NULL,
      tmux_session TEXT NOT NULL,
      tmux_window TEXT NOT NULL,
      tmux_pane TEXT NOT NULL,
      completed_at TEXT,
      completion_reviewed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_workers_status ON workers(status);
    CREATE INDEX IF NOT EXISTS idx_workers_tmux ON workers(tmux_session, tmux_window);
  `);
  addMissingColumns(db, "workers", {
    activity_tool: "TEXT",
    activity_path: "TEXT",
    display_name: "TEXT",
    movement_mode: "TEXT",
    silenced: "INTEGER NOT NULL DEFAULT 0",
    completed_at: "TEXT",
    completion_reviewed_at: "TEXT"
  });

  db.exec(`
    CREATE TABLE IF NOT EXISTS whispers (
      id INTEGER PRIMARY KEY,
      thread_id INTEGER REFERENCES whispers(id),
      reply_to INTEGER REFERENCES whispers(id),
      sender_id TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      via_operator INTEGER NOT NULL,
      body TEXT NOT NULL,
      sent_at TEXT NOT NULL,
      read_at TEXT,
      notified_at TEXT,
      delivered_at TEXT,
      CHECK (sender_id <> recipient_id)
    );
  `);
  addMissingColumns(db, "whispers", { delivered_at: "TEXT" });
  db.exec(`
    CREATE INDEX IF NOT EXISTS whispers_sent ON whispers(sender_id, id);
    CREATE INDEX IF NOT EXISTS whispers_received ON whispers(recipient_id, id);
    CREATE INDEX IF NOT EXISTS whispers_pending ON whispers(recipient_id, id)
      WHERE read_at IS NULL AND delivered_at IS NULL;
    CREATE TABLE IF NOT EXISTS whisper_inbox_only (
      worker_id TEXT PRIMARY KEY REFERENCES workers(id) ON DELETE CASCADE
    );
  `);
}

function addMissingColumns(db: Database.Database, table: string, columns: Record<string, string>): void {
  const existing = new Set(db.prepare("SELECT name FROM pragma_table_info(?)").pluck().all(table));
  for (const [name, definition] of Object.entries(columns)) {
    if (!existing.has(name)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    }
  }
}
