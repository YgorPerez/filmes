import { Effect } from 'effect'
import type { Connection } from '../sqlite/Sqlite.ts'

// Whether `adultos` has every title the IMDb calls adult (#4185). A database built before that has only the ones with the
// catalog's votes, and a migration cannot tell the others: they come with the first rebuild from title.basics. The mark is
// in the file's header, `application_id`, which a copy and a migration keep, and is no part of the schema.

const EVERY_FLAG = 1

/** A rebuild puts the mark on the database it makes. */
export const markEveryAdultFlag = (db: Connection) =>
  db.exec(`PRAGMA application_id = ${EVERY_FLAG}`)

export const hasEveryAdultFlag = (db: Connection) =>
  Effect.map(
    db.get('PRAGMA application_id'),
    (row) => Number(row?.['application_id']) === EVERY_FLAG,
  )
