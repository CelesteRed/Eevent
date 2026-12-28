import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** Append only. Each entry runs once, in order. */
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id          TEXT PRIMARY KEY, -- Discord user id
    name        TEXT NOT NULL,
    username    TEXT NOT NULL,
    avatar      TEXT,
    guilds      TEXT NOT NULL DEFAULT '[]', -- ids seen at last login
    theme       TEXT NOT NULL DEFAULT 'system',
    accent      TEXT NOT NULL DEFAULT 'red',
    time_zone   TEXT,
    minecraft   TEXT,
    usual       TEXT
  ) STRICT;

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE events (
    id            TEXT PRIMARY KEY,
    key_hash      TEXT NOT NULL,
    status        TEXT NOT NULL CHECK (status IN ('draft', 'open')),
    title         TEXT NOT NULL,
    details       TEXT NOT NULL,
    time_zone     TEXT NOT NULL,
    days          TEXT NOT NULL,
    hours         TEXT NOT NULL,
    duration      INTEGER NOT NULL,
    ask_minecraft INTEGER NOT NULL,
    final_start   INTEGER,
    owner_id      TEXT, -- Discord user id; may never have logged in to the site
    guild_id      TEXT,
    guild_name    TEXT,
    channel_id    TEXT,
    created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) STRICT;
  CREATE INDEX events_guild ON events(guild_id);
  CREATE INDEX events_owner ON events(owner_id);

  CREATE TABLE replies (
    id         TEXT PRIMARY KEY,
    event_id   TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id    TEXT REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT,
    name       TEXT NOT NULL,
    name_key   TEXT NOT NULL,
    time_zone  TEXT NOT NULL,
    times      TEXT NOT NULL,
    minecraft  TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (event_id, name_key),
    UNIQUE (event_id, user_id)
  ) STRICT;
  `,
  // Pink made way for custom colors.
  `UPDATE users SET accent = '#c81e6e' WHERE accent = 'pink'`,
]

export function openDatabase(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;')
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  MIGRATIONS.slice(version).forEach((sql, i) => {
    db.exec(`BEGIN; ${sql}; PRAGMA user_version = ${version + i + 1}; COMMIT;`)
  })
  return db
}
