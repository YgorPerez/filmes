// When the public release of an ambiguous episode came out (#6362), as Nyaa
// and AnimeTosho say. A SQLite of its own (`FILMES_PUBLICATIONS`, in the
// volume, so a deploy keeps it; in memory without it), shared by every Casa:
// no Person, Casa or playback. A publication date does not change, so a
// release is kept until `MAX_RELEASES` newer ones push it out.
import { DatabaseSync } from 'node:sqlite'
import { errorCode } from '../error-code'

export const SOURCES = ['nyaa', 'animetosho'] as const
export type PublicationSource = (typeof SOURCES)[number]

export type PublishedRelease = {
  source: PublicationSource
  /** The infoHash, in lower case. */
  hash: string
  title: string
  /** In milliseconds since 1970. */
  published: number
  /** Of the whole torrent, in bytes. Nyaa rounds it. */
  size: number | null
  /** How many files the torrent has; null when the source does not say. */
  files: number | null
}

const MAX_RELEASES = 5000

let opened: { path: string; db: DatabaseSync } | undefined

function database() {
  const path = process.env.FILMES_PUBLICATIONS ?? ':memory:'
  if (opened?.path === path) return opened.db
  closePublications()
  // Short: a play does not wait on another process's lock.
  const db = new DatabaseSync(path, { timeout: 500 })
  try {
    db.exec(`PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS releases (
        source TEXT NOT NULL,
        hash TEXT NOT NULL,
        title TEXT NOT NULL,
        published INTEGER NOT NULL,
        size INTEGER,
        files INTEGER,
        UNIQUE (source, hash)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS searches (
        search TEXT PRIMARY KEY,
        answered INTEGER NOT NULL
      ) STRICT;`)
  } catch (error) {
    db.close()
    throw error
  }
  opened = { path, db }
  return db
}

/** Closes the store, to be opened again on the next use: for tests. */
export function closePublications() {
  opened?.db.close()
  opened = undefined
}

/** `run` with the store, or `otherwise` when it cannot be used: the files then
 * stay unproved, as with no answer. */
function withStore<A>(run: (db: DatabaseSync) => A, otherwise: A) {
  try {
    return run(database())
  } catch (error) {
    console.warn('publications: store failed:', errorCode(error))
    return otherwise
  }
}

/** The kept releases whose title has every word of `show`. */
export const releasesOf = (show: string) =>
  withStore(
    (db) =>
      db
        .prepare(
          `SELECT source, hash, title, published, size, files FROM releases
           WHERE title LIKE ? ESCAPE '\\'`,
        )
        .all(
          '%' + show.replace(/[\\%_]/g, '\\$&').replaceAll(' ', '%') + '%',
        ) as PublishedRelease[],
    [],
  )

/** When `search` was last answered: 0 if never, and Infinity when the store
 * cannot say, so that nothing is asked for that it could not keep. */
export const answeredAt = (search: string) =>
  withStore(
    (db) =>
      (
        db
          .prepare('SELECT answered FROM searches WHERE search = ?')
          .get(search) as { answered: number } | undefined
      )?.answered ?? 0,
    Infinity,
  )

/** Whether they were kept. A date already kept stays as it is, and takes the
 * size and the count of files it lacked. */
export function keepReleases(
  search: string,
  releases: readonly PublishedRelease[],
) {
  return withStore((db) => {
    const keep = db.prepare(
      `INSERT INTO releases VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (source, hash) DO UPDATE SET
         size = coalesce(size, excluded.size),
         files = coalesce(files, excluded.files)`,
    )
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const { source, hash, title, published, size, files } of releases)
        keep.run(source, hash, title, published, size, files)
      db.prepare(
        `DELETE FROM releases
         WHERE rowid <= (SELECT max(rowid) FROM releases) - ?`,
      ).run(MAX_RELEASES)
      db.prepare('INSERT OR REPLACE INTO searches VALUES (?, ?)').run(
        search,
        Date.now(),
      )
      db.exec('COMMIT')
      return true
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }, false)
}
