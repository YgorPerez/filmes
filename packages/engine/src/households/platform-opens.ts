import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { addDays } from '../compat/days.ts'
import { writeAccounts } from '../data/DataStore.ts'
import { Today } from '../runtime/EngineError.ts'

// How many files each Casa opened through a Chave do Finder, by day (#3452,
// ADR 0020), for an admin to decide whether it goes on using it. An open is a
// link handed out for a play or a Download. Only the Casa, the day and the
// number are kept: no title, file, Pessoa or time. Nothing is refused by it.

const KEPT_DAYS = 90

/** Drops the counts too old to keep. The night does it too, for when nobody
 * plays (`nightlyBackup`). */
export const forgetOldOpens = (db: DatabaseSync, today: string) =>
  db
    .prepare('DELETE FROM platform_key_opens WHERE day < ?')
    .run(addDays(today, -KEPT_DAYS))

/** One more open of the Casa today. Server only, for a caller that proved its
 * right to the Casa. A Casa deleted or no longer authorized while its file
 * opened counts nothing, so no row outlives it. */
export const countPlatformOpen = Effect.fnUntraced(function* (
  household: string,
) {
  const today = yield* (yield* Today).date
  yield* writeAccounts((db) => {
    forgetOldOpens(db, today)
    db.prepare(
      `INSERT INTO platform_key_opens (household, day, opens)
       SELECT household, ?, 1 FROM household_platform_key WHERE household = ?
       ON CONFLICT (household, day) DO UPDATE SET opens = opens + 1`,
    ).run(today, household)
  })
})

/** What a Casa opened on a day. */
export type PlatformOpens = { readonly day: string; readonly opens: number }

/** The counts still kept, by the Casa's slug, the latest day first. The caller
 * checked that an admin asks. */
export const platformOpens = (db: DatabaseSync, today: string) =>
  Map.groupBy(
    db
      .prepare(
        'SELECT household, day, opens FROM platform_key_opens WHERE day >= ? ORDER BY day DESC',
      )
      .all(addDays(today, -KEPT_DAYS))
      .map((row) => ({
        household: String(row['household']),
        day: String(row['day']),
        opens: Number(row['opens']),
      })),
    (row) => row.household,
  )
