// The sections of the Estatísticas (#610): each is a function of (her film
// set), one file each, listed here. A new section is a new file and a line
// below.

import { Effect } from 'effect'
import type { Connection } from '../../sqlite/Sqlite.ts'
import type { FilmSet } from '../film-set.ts'
import { calendar } from './calendar.ts'
import type { RankingTuning } from '../ranking.ts'
import { countries } from './countries.ts'
import { crew } from './crew.ts'
import { crowd } from './crowd.ts'
import { decades } from './decades.ts'
import { genres } from './genres.ts'
import { languages } from './languages.ts'
import { mostWatchedFilms } from './most-watched.ts'
import type { ListInView } from '../progress/film-lists.ts'
import type { ProgressConfig } from '../progress/lists.ts'
import { progress } from './progress.ts'
import { ratings } from './ratings.ts'
import { shows } from './shows.ts'
import { themes } from './themes.ts'
import { totals } from './totals.ts'
import { timedPart } from '../../runtime/Timing.ts'

/** Every section of the films over the set, each a part of the call's
 * timing (#1085). */
export const filmSections = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
  config: ProgressConfig,
  filmLists: ReadonlyArray<ListInView>,
) =>
  Effect.all({
    totals: timedPart('totals', totals(db, set)),
    ratings: timedPart('ratings', ratings(db, set)),
    decades: timedPart('decades', decades(db, set, tuning)),
    calendar: timedPart('calendar', calendar(db, set, tuning)),
    genres: timedPart('genres', genres(db, set, tuning)),
    countries: timedPart('countries', countries(db, set, tuning)),
    languages: timedPart('languages', languages(db, set, tuning)),
    crew: timedPart('crew', crew(db, set, tuning)),
    mostWatchedFilms: timedPart(
      'mostWatchedFilms',
      mostWatchedFilms(db, set, tuning),
    ),
    crowd: timedPart('crowd', crowd(db, set, tuning)),
    progress: timedPart(
      'progress',
      progress(db, set, tuning, config, filmLists),
    ),
    themes: timedPart('themes', themes(db, set, tuning)),
  })

/** The section of her Séries de TV over the set, timed as a part. */
export const showSection = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
) => timedPart('shows', shows(db, set, tuning))
