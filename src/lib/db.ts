import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { seedMissingPlaceholders } from './placeholder';

/**
 * Every account, ad, and uploaded photo lives here.
 *
 * A relative DATA_DIR resolves against the *working directory*, which is not
 * always the project folder once something else is starting the process — a
 * systemd unit, a Docker WORKDIR, a Windows service. When that happens the app
 * happily creates a brand-new empty database somewhere else and every account
 * appears to have vanished. Use an absolute path in production, and see the
 * startup line logged below to confirm which file is actually open.
 */
export const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

let _db: Database.Database | null = null;

export function db(): Database.Database {
  if (_db) return _db;
  ensureDirs();
  const file = path.join(DATA_DIR, 'program.sqlite');
  const isNew = !fs.existsSync(file);

  const conn = new Database(file);
  conn.pragma('journal_mode = WAL');
  conn.pragma('foreign_keys = ON');
  migrate(conn);

  // Existing accounts get the placeholder on the first boot after it shipped.
  // Never fatal: an app that will not start because of a stand-in photo would
  // be a far worse bug than a library without one.
  try {
    const seeded = seedMissingPlaceholders(conn, UPLOAD_DIR);
    if (seeded > 0) {
      console.log(`[db] Added the media-day placeholder to ${seeded} photo librar${seeded === 1 ? 'y' : 'ies'}`);
    }
  } catch (err) {
    console.warn('[db] Could not seed the placeholder photo:', err);
  }

  // A job left 'running' from before this boot has no process still working
  // on it — the async function driving it lived only in the previous one's
  // memory — so it would otherwise sit "running" forever with nothing ever
  // going to finish it.
  try {
    const stale = conn
      .prepare(`UPDATE export_jobs SET status = 'failed', error_message = ?, finished_at = datetime('now') WHERE status = 'running'`)
      .run('Lost track of this export — the server restarted while it was running. Start a new one.');
    if (stale.changes > 0) {
      console.log(`[db] Marked ${stale.changes} export job(s) failed after a restart`);
    }
  } catch (err) {
    console.warn('[db] Could not reconcile stale export jobs:', err);
  }

  _db = conn;

  // Say out loud which database is open. Silently starting a fresh one is the
  // single most alarming failure this app can have, so make it impossible to
  // mistake for anything else.
  if (isNew) {
    console.warn(
      `[db] Created a NEW EMPTY database at ${file}\n` +
        `[db] If you expected existing accounts, DATA_DIR is not pointing where you think.\n` +
        `[db] Set DATA_DIR to an absolute path on persistent storage.`
    );
  } else {
    const { n } = conn.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number };
    console.log(`[db] ${file} (${n} account${n === 1 ? '' : 's'})`);
  }

  return conn;
}

function migrate(conn: Database.Database) {
  conn.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      name          TEXT NOT NULL DEFAULT '',
      phone         TEXT NOT NULL DEFAULT '',
      is_admin      INTEGER NOT NULL DEFAULT 0,
      -- Whether this account has been given the media-day placeholder photo.
      -- Remembered so deleting it does not bring it back on the next boot.
      placeholder_seeded INTEGER NOT NULL DEFAULT 0,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS files (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      stored_name TEXT NOT NULL,
      orig_name   TEXT NOT NULL DEFAULT '',
      mime        TEXT NOT NULL,
      width       INTEGER NOT NULL,
      height      INTEGER NOT NULL,
      bytes       INTEGER NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_files_user ON files(user_id);

    CREATE TABLE IF NOT EXISTS ads (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      size          TEXT NOT NULL,
      layout_id     TEXT NOT NULL,
      background_id TEXT NOT NULL,
      team          TEXT NOT NULL DEFAULT 'both',
      player_name   TEXT NOT NULL DEFAULT '',
      message       TEXT NOT NULL DEFAULT '',
      attribution   TEXT NOT NULL DEFAULT '',
      heading_font  TEXT NOT NULL DEFAULT '',
      body_font     TEXT NOT NULL DEFAULT '',
      name_effect   TEXT NOT NULL DEFAULT '',
      -- '' means the effect picks its own colour from the background.
      name_effect_color TEXT NOT NULL DEFAULT '',
      -- Manual nudge on the body type size; the fitter still caps it.
      text_scale    REAL NOT NULL DEFAULT 1,
      status        TEXT NOT NULL DEFAULT 'draft',
      price_cents   INTEGER NOT NULL DEFAULT 0,
      admin_notes   TEXT NOT NULL DEFAULT '',
      created_at    TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
      submitted_at  TEXT,
      paid_at       TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_ads_user ON ads(user_id);
    CREATE INDEX IF NOT EXISTS idx_ads_status ON ads(status);

    -- Who signed in, when, and from where. Kept even after an account is
    -- deleted (user_id goes null, the email stays) — an audit trail that
    -- disappears with the account it is about is not an audit trail.
    CREATE TABLE IF NOT EXISTS login_events (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
      email      TEXT NOT NULL DEFAULT '',
      kind       TEXT NOT NULL,
      ip         TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_login_events_time ON login_events(created_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS ad_photos (
      ad_id      INTEGER NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
      slot       INTEGER NOT NULL,
      file_id    INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      -- Pan within the slot, 0..1. 0.5 is centred; 0 and 1 pin the opposite
      -- edges. Same meaning as an object-position percentage under
      -- object-fit: cover, which is what these used to be.
      focal_x    REAL NOT NULL DEFAULT 0.5,
      focal_y    REAL NOT NULL DEFAULT 0.5,
      -- 1 fills the slot exactly. Larger crops in.
      zoom       REAL NOT NULL DEFAULT 1,
      PRIMARY KEY (ad_id, slot)
    );

    -- A long-running export (the IDML book, currently) tracked in the
    -- background instead of held open on one HTTP request — see
    -- lib/exportJobs.ts. 'type' is the primary key rather than an
    -- autoincrementing id on purpose: only the most recent run of each kind
    -- of export is ever kept, so "start a new one" is just replacing this
    -- row (and the file it points at) outright, with nothing to prune.
    CREATE TABLE IF NOT EXISTS export_jobs (
      type              TEXT PRIMARY KEY,
      status            TEXT NOT NULL,
      paid_only         INTEGER NOT NULL DEFAULT 0,
      progress_current  INTEGER NOT NULL DEFAULT 0,
      progress_total    INTEGER NOT NULL DEFAULT 0,
      progress_label    TEXT NOT NULL DEFAULT '',
      error_message     TEXT,
      -- Relative to DATA_DIR; set only once status = 'succeeded'.
      result_path       TEXT,
      result_bytes      INTEGER,
      created_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at        TEXT NOT NULL DEFAULT (datetime('now')),
      finished_at       TEXT
    );
  `);

  // Added after the first release — databases created before then need them.
  addColumn(conn, 'ads', 'heading_font', "TEXT NOT NULL DEFAULT ''");
  addColumn(conn, 'ads', 'body_font', "TEXT NOT NULL DEFAULT ''");
  addColumn(conn, 'ads', 'name_effect', "TEXT NOT NULL DEFAULT ''");
  addColumn(conn, 'ads', 'name_effect_color', "TEXT NOT NULL DEFAULT ''");
  addColumn(conn, 'users', 'placeholder_seeded', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(conn, 'ad_photos', 'zoom', 'REAL NOT NULL DEFAULT 1');
  addColumn(conn, 'ads', 'text_scale', 'REAL NOT NULL DEFAULT 1');
  // A licensed photo — a school photographer's, usually. Previews carry a
  // watermark; the file that goes to the printer does not. Only an admin can
  // set it, so defaulting to 0 is right for every photo a parent uploads.
  addColumn(conn, 'files', 'rights_managed', 'INTEGER NOT NULL DEFAULT 0');
}

/** SQLite has no ADD COLUMN IF NOT EXISTS, so check the table first. */
function addColumn(conn: Database.Database, table: string, column: string, ddl: string) {
  const cols = conn.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    conn.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  }
}

/** Escapes nothing — only ever call with a literal from our own code. */
export function now(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}
