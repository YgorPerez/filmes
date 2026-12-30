import type { DatabaseSync } from 'node:sqlite'

// What bounds the TMDB answers of `SourceCache` (#5525): a row per answer, small enough to say which to delete
// without reading the answers. `respostas` cannot say it: its dates come after the body, so reading one reads all of
// it, and an index over 10 GB would hold the write lock for minutes. The answers an older version left get their rows
// a few at a time, and so do the ones a script or the other container of a deploy wrote.
//
// Rows are named by the key and not by the rowid, which a `VACUUM` may renumber.

export const LEDGER_SCHEMA = `
CREATE TABLE IF NOT EXISTS tmdb_answers (
    chave      TEXT PRIMARY KEY,
    used_on    TEXT NOT NULL,    -- the last day it was read; '' when unknown
    small      INTEGER NOT NULL, -- 0: goes before the day's others
    expires_on TEXT              -- its expira_em; NULL until it is read
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS tmdb_answers_by_use ON tmdb_answers (used_on, small, chave DESC);
CREATE INDEX IF NOT EXISTS tmdb_answers_by_expiry ON tmdb_answers (expires_on);
`

/** The answers of 4 to 100 KB: a title's sheet, offers and season, a name's and
 * a studio's titles. On 2026-12-29 they were a third of the rows and nine
 * tenths of the bytes. Deleting the others frees little. */
const LARGE = [
  'extras-*',
  'provedores-*',
  'temporada-*',
  'pessoa-*-pt-BR',
  'estudio-*-movie',
]
const SMALL = `NOT (${LARGE.map((glob) => `chave GLOB '${glob}'`).join(' OR ')})`

/** Rows given to answers that have none, in one batch: only keys are read. */
const ENTERED = 500
/** Answers deleted in one batch, and the bytes after which it stops. */
const DELETED = 40
const DELETED_BYTES = 512 * 1024
/** Answers read for their date in one batch. */
const DATED = 50

/** `run` in one write transaction. */
export const inWrite = <A>(db: DatabaseSync, run: () => A): A => {
  db.exec('BEGIN IMMEDIATE')
  try {
    const done = run()
    db.exec('COMMIT')
    return done
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

/** The row of an answer just written. */
export const enter = (
  db: DatabaseSync,
  key: string,
  today: string,
  expiresOn: string,
) => {
  db.prepare(
    `INSERT OR REPLACE INTO tmdb_answers (chave, used_on, small, expires_on)
     SELECT chave, ?, ${SMALL}, ? FROM (SELECT ? AS chave)`,
  ).run(today, expiresOn, key)
}

/** Marks the answers read today. */
export const markUsed = (
  db: DatabaseSync,
  keys: readonly string[],
  today: string,
) => {
  const mark = db.prepare(
    `INSERT INTO tmdb_answers (chave, used_on, small)
     SELECT chave, ?, ${SMALL} FROM (SELECT ? AS chave) WHERE true
     ON CONFLICT (chave) DO UPDATE SET used_on = excluded.used_on`,
  )
  inWrite(db, () => {
    for (const key of keys) mark.run(today, key)
  })
}

const pragma = (db: DatabaseSync, name: string) =>
  Number(db.prepare(`PRAGMA ${name}`).get()?.[name])

/** The bytes the file has in use, whatever holds them. A deleted answer's
 * pages stay in the file and are the first to be written again. */
const usedBytes = (db: DatabaseSync) =>
  (pragma(db, 'page_count') - pragma(db, 'freelist_count')) *
  pragma(db, 'page_size')

const keysOf = (rows: ReadonlyArray<Record<string, unknown>>) =>
  rows.map((row) => String(row['chave']))

/** Gives a row to each answer that has none, in key order. */
const enterMissing = (db: DatabaseSync, after: string) => {
  const last = db
    .prepare(
      `SELECT max(chave) AS last FROM (
         SELECT chave FROM respostas WHERE fonte = 'tmdb' AND chave > ?
         ORDER BY chave LIMIT ${ENTERED})`,
    )
    .get(after)?.['last']
  if (typeof last !== 'string') return undefined
  inWrite(db, () =>
    db
      .prepare(
        `INSERT OR IGNORE INTO tmdb_answers (chave, used_on, small)
         SELECT chave, '', ${SMALL} FROM respostas
         WHERE fonte = 'tmdb' AND chave > ? AND chave <= ?`,
      )
      .run(after, last),
  )
  return last
}

/** Deletes the first of `keys`, up to a batch's bytes. */
const remove = (db: DatabaseSync, keys: readonly string[]) => {
  // The size comes from the row's header, without its body.
  const size = db.prepare(
    "SELECT octet_length(corpo) AS bytes FROM respostas WHERE fonte = 'tmdb' AND chave = ?",
  )
  const answer = db.prepare(
    "DELETE FROM respostas WHERE fonte = 'tmdb' AND chave = ?",
  )
  const row = db.prepare('DELETE FROM tmdb_answers WHERE chave = ?')
  inWrite(db, () => {
    let bytes = 0
    for (const key of keys) {
      bytes += Number(size.get(key)?.['bytes'] ?? 0)
      answer.run(key)
      row.run(key)
      if (bytes >= DELETED_BYTES) break
    }
  })
}

/** Reads when some answers expire; a row whose answer is gone goes too. */
const readDates = (db: DatabaseSync, keys: readonly string[]) => {
  const read = db.prepare(
    "SELECT expira_em FROM respostas WHERE fonte = 'tmdb' AND chave = ?",
  )
  const keep = db.prepare(
    'UPDATE tmdb_answers SET expires_on = ? WHERE chave = ?',
  )
  const drop = db.prepare('DELETE FROM tmdb_answers WHERE chave = ?')
  inWrite(db, () => {
    for (const key of keys) {
      const date = read.get(key)?.['expira_em']
      if (date === undefined) drop.run(key)
      else keep.run(date, key)
    }
  })
}

/** The sweep of one connection: each call does one batch, in one short
 * transaction, and says whether there may be more. First every answer gets
 * its row; then the expired go; then, over `maxBytes`, the ones that went
 * the most days without being read, the large of each day first; last, the
 * dates still unknown are read. */
export const makeSweep = (db: DatabaseSync, maxBytes: number) => {
  let entered: string | undefined = ''
  return (today: string): boolean => {
    if (entered !== undefined) {
      entered = enterMissing(db, entered)
      return true
    }
    const expired = keysOf(
      db
        .prepare(
          `SELECT chave FROM tmdb_answers WHERE expires_on <= ? LIMIT ${DELETED}`,
        )
        .all(today),
    )
    if (expired.length > 0) {
      remove(db, expired)
      return true
    }
    if (usedBytes(db) > maxBytes) {
      // Of one day, backwards by key: the week's offers and the names go
      // before the titles' own sheets.
      const oldest = keysOf(
        db
          .prepare(
            `SELECT chave FROM tmdb_answers ORDER BY used_on, small, chave DESC LIMIT ${DELETED}`,
          )
          .all(),
      )
      if (oldest.length > 0) {
        remove(db, oldest)
        return true
      }
    }
    const undated = keysOf(
      db
        .prepare(
          `SELECT chave FROM tmdb_answers WHERE expires_on IS NULL LIMIT ${DATED}`,
        )
        .all(),
    )
    if (undated.length > 0) readDates(db, undated)
    return undated.length > 0
  }
}
