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

/** Every section over the set. */
export const sections = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
  config: ProgressConfig,
  filmLists: ReadonlyArray<ListInView>,
) =>
  Effect.all({
    totals: totals(db, set),
    ratings: ratings(db, set),
    decades: decades(db, set),
    calendar: calendar(db, set),
    genres: genres(db, set, tuning),
    countries: countries(db, set, tuning),
    languages: languages(db, set, tuning),
    crew: crew(db, set, tuning),
    mostWatchedFilms: mostWatchedFilms(db, set, tuning),
    crowd: crowd(db, set, tuning),
    progress: progress(db, set, tuning, config, filmLists),
    themes: themes(db, set, tuning),
    shows: shows(db, set, tuning),
  })
