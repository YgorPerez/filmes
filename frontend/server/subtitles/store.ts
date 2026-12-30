import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DEEPL_LANGUAGES } from './deepl'

// The subtitles the server found and downloaded (map #1932): a file is
// shared by every Casa, so the second Casa to play it gets it without asking
// the source again, except an OpenSubtitles.com one, kept under an id of the
// Casa's own (index.ts, map #2650) and dropped with the Casa. Never rebuilt:
// `FILMES_SUBTITLES_DB`, or `subtitles.sqlite` beside users.sqlite, which
// outlives deploys. Without either (a checkout, a test), it lives in memory.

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
CREATE TABLE IF NOT EXISTS subtitle_households (
    household TEXT PRIMARY KEY,
    key       TEXT NOT NULL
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
  /** The id of the Casa's own copy of a file: from a random key of the
   * Casa's, so nobody computes it from the slug. */
  householdFileId(household: string, source: string): string
  /** Drops the Casa's key and its copies: a later Casa of the same slug
   * gets another key. */
  dropHousehold(household: string): void
}

export const fileId = (source: string) =>
  createHash('sha256').update(source).digest('hex').slice(0, 32)

const householdFileId = (key: string, source: string) =>
  fileId(`casa ${key} ${source}`)

/** The id of the translation (translate.ts) of the file `id` into
 * `language`. */
export const translationId = (id: string, language: string) =>
  fileId(`deepl ${language} ${id}`)

/** What a file kept under an id leaves behind: itself or its translation,
 * and what was aligned from or to it (sync.ts, local.ts). */
const COPIES = [
  ['subtitle_files', 'id'],
  ['subtitle_syncs', 'subtitle'],
  ['subtitle_syncs', 'reference'],
  ['subtitle_audio_syncs', 'subtitle'],
] as const

/** Drops old shared inline and OpenSubtitles.com files, with
 * their translations and alignments. */
function dropSharedFiles(db: DatabaseSync, idOf: (source: string) => string) {
  const rows = db
    .prepare(
      "SELECT id, source FROM subtitle_files WHERE source LIKE 'opensubtitles:%' OR source = 'inline'",
    )
    .all() as { id: string; source: string }[]
  const files = rows
    .filter((r) => r.source === 'inline' || r.id === idOf(r.source))
    .map((r) => r.id)
  if (!files.length) return
  const ids = JSON.stringify([
    ...files,
    ...files.flatMap((id) => DEEPL_LANGUAGES.map((l) => translationId(id, l))),
  ])
  const table = db.prepare('SELECT 1 FROM sqlite_master WHERE name = ?')
  const kept = COPIES.filter(([name]) => table.get(name))
  db.exec('BEGIN IMMEDIATE')
  try {
    for (const [name, column] of kept)
      db.prepare(
        `DELETE FROM ${name} WHERE ${column} IN (SELECT value FROM json_each(?))`,
      ).run(ids)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

/** The database at `path`, with the tables of `schema`. */
export function openDatabase(path: string, schema: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;' + schema)
  return db
}

export function subtitleStore(path: string): SubtitleStore {
  const db = openDatabase(path, SCHEMA)
  // OpenSubtitles.com's terms let a file, and a translation of it, be kept
  // only for the Casa that downloaded it (map #2650). The images before it
  // kept them for every Casa, under the id of the source alone: they go at
  // each open, since a rollback writes them again.
  dropSharedFiles(db, fileId)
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
  const key = db.prepare(
    'SELECT key FROM subtitle_households WHERE household = ?',
  )
  const newKey = db.prepare(
    'INSERT OR IGNORE INTO subtitle_households (household, key) VALUES (?, ?)',
  )
  const dropKey = db.prepare(
    'DELETE FROM subtitle_households WHERE household = ?',
  )
  const keyOf = (household: string) =>
    (key.get(household) as { key: string } | undefined)?.key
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
    householdFileId(household, source) {
      if (!keyOf(household))
        newKey.run(household, randomBytes(16).toString('hex'))
      return householdFileId(keyOf(household)!, source)
    },
    dropHousehold(household) {
      const own = keyOf(household)
      if (!own) return
      dropKey.run(household)
      dropSharedFiles(db, (source) => householdFileId(own, source))
    },
  }
}

export function defaultPath() {
  const own = process.env.FILMES_SUBTITLES_DB
  if (own) return own
  const users = process.env.FILMES_USERS_DB
  return users ? join(dirname(users), 'subtitles.sqlite') : ':memory:'
}
