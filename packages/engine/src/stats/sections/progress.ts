// Progress (#617): Letterboxd's "n of N" for her set. The official lists
// (curated lists, the top awards' winners, the highest IMDb ratings of the
// Catalog), the Séries de filmes she started and her watchlist.

import { Effect } from 'effect'
import type { Connection } from '../../sqlite/Sqlite.ts'
import type { FilmSet } from '../film-set.ts'
import {
  filmListsProgress,
  type FilmListProgress,
  type ListInView,
} from '../progress/film-lists.ts'
import { topRatedProgress, watchlistProgress } from '../progress/catalog.ts'
import {
  awardsProgress,
  curatedListsProgress,
  type ProgressConfig,
} from '../progress/lists.ts'
import { seriesProgress } from '../progress/series.ts'
import type { RankingTuning } from '../ranking.ts'

export const progress = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
  config: ProgressConfig,
  filmLists: ReadonlyArray<ListInView>,
) =>
  Effect.all({
    lists: curatedListsProgress(db, set, config),
    awards: awardsProgress(db, set, config),
    topRated: topRatedProgress(db, set, tuning),
    series: seriesProgress(db, set),
    watchlist: watchlistProgress(db, set),
    filmLists: Effect.succeed<ReadonlyArray<FilmListProgress>>(
      filmListsProgress(set, filmLists),
    ),
  })
