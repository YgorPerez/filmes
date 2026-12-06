// The sections of the Estatísticas (#610): each is a function of (her film
// set), one file each, listed here. A new section is a new file and a line
// below.

import { Effect } from 'effect'
import type { Connection } from '../../sqlite/Sqlite.ts'
import type { FilmSet } from '../film-set.ts'
import { calendar } from './calendar.ts'
import { decades } from './decades.ts'
import { ratings } from './ratings.ts'
import { totals } from './totals.ts'

/** Every section over the set. */
export const sections = (db: Connection, set: FilmSet) =>
  Effect.all({
    totals: totals(db, set),
    ratings: ratings(db, set),
    decades: decades(db, set),
    calendar: calendar(db, set),
  })
