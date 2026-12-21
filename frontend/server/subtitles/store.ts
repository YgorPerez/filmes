import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

// The subtitles the server found and downloaded (map #1932): a file is
// shared by every Casa, so the second Casa to play it gets it without asking
// the source again, except an OpenSubtitles.com one, kept under an id of the
// Casa's own (index.ts, map #2650). Not user data, and never rebuilt:
// `FILMES_SUBTITLES_DB`, or `subtitles.sqlite` beside users.sqlite, which outlives deploys. Without
// either (a checkout, a test), it lives in memory.

const SCHEMA = `
CREATE TABLE IF NOT EXISTS subtitle_lookups (
    query   TEXT PRIMARY KEY,
    found   TEXT NOT NULL,
    fetched INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS subtitle_files (
    id     TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    vtt    TEXT
) WITHOUT ROWID;
`

export type SubtitleStore = {
  /** A lookup's answer, when it is younger than `maxAge` ms. */
  lookup(query: string, maxAge: number): string | undefined
  keepLookup(query: string, found: string): void
  /** Where a file comes from and, once downloaded, its WebVTT. */
  file(id: string): { source: string; vtt: string | null } | undefined
  offer(id: string, source: string): void
  keepFile(id: string, vtt: string): void
}

/** The ids of the translations made from a file. */
export type TranslationsOf = (id: string) => string[]

/** OpenSubtitles.com's terms let a file, and a translation of it, be kept
 * only for the Casa that downloaded it (map #2650). A store from before kept
 * them for every Casa: they go, with what was aligned from them (sync.ts,
 * local.ts). Once: `user_version` 1 says it ran. */
function dropSharedOpenSubtitles(
  db: DatabaseSync,
  translationsOf: TranslationsOf,
) {
  const { user_version } = db.prepare('PRAGMA user_version').get() as {
    user_version: number
  }
  if (user_version >= 1) return
  db.exec('BEGIN IMMEDIATE')
  try {
    const rows = db
      .prepare(
        "SELECT id FROM subtitle_files WHERE source LIKE 'opensubtitles:%'",
      )
      .all() as { id: string }[]
    const files = rows.map((row) => row.id)
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { name: string }[]
    const drops = [
      db.prepare('DELETE FROM subtitle_files WHERE id = ?'),
      ...['subtitle_syncs', 'subtitle_audio_syncs']
        .filter((table) => tables.some((t) => t.name === table))
        .map((table) => db.prepare(`DELETE FROM ${table} WHERE subtitle = ?`)),
    ]
    for (const id of [...files, ...files.flatMap(translationsOf)])
      for (const drop of drops) drop.run(id)
    db.exec('PRAGMA user_version = 1; COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function subtitleStore(
  path: string,
  translationsOf: TranslationsOf,
): SubtitleStore {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;' + SCHEMA)
  dropSharedOpenSubtitles(db, translationsOf)
  const read = db.prepare(
    'SELECT found, fetched FROM subtitle_lookups WHERE query = ?',
  )
  const write = db.prepare(
    'INSERT OR REPLACE INTO subtitle_lookups (query, found, fetched) VALUES (?, ?, ?)',
  )
  const file = db.prepare('SELECT source, vtt FROM subtitle_files WHERE id = ?')
  const offer = db.prepare(
    'INSERT OR IGNORE INTO subtitle_files (id, source) VALUES (?, ?)',
  )
  const keep = db.prepare('UPDATE subtitle_files SET vtt = ? WHERE id = ?')
  return {
    lookup(query, maxAge) {
      const row = read.get(query) as
        | { found: string; fetched: number }
        | undefined
      return row && Date.now() - row.fetched < maxAge ? row.found : undefined
    },
    keepLookup: (query, found) => void write.run(query, found, Date.now()),
    file: (id) =>
      file.get(id) as { source: string; vtt: string | null } | undefined,
    offer: (id, source) => void offer.run(id, source),
    keepFile: (id, vtt) => void keep.run(vtt, id),
  }
}

export function defaultPath() {
  const own = process.env.FILMES_SUBTITLES_DB
  if (own) return own
  const users = process.env.FILMES_USERS_DB
  return users ? join(dirname(users), 'subtitles.sqlite') : ':memory:'
}
