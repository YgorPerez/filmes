// `21_titulos_tmdb` (#468): the TMDB pt-BR titles `update` prefetched for
// the Candidatos go into `titulos` before `22_titulos` picks the Brazilian
// title, where their Fonte comes first. A catalog of ready tables (the
// fixture's) has no dumps and skips it.

import { Effect } from 'effect'
import { loadTmdbTitles } from '../../catalog/tmdb-titles.ts'
import { TMDB_TITLES } from '../../catalog/versions.ts'
import { Environment } from '../../runtime/Environment.ts'
import { pinnedDumps } from './real-catalog.ts'
import type { Step } from './Step.ts'

export const tmdbTitles: Step = {
  name: '21_titulos_tmdb',
  load: (db) =>
    Effect.gen(function* () {
      const dumps = yield* pinnedDumps(db)
      if (dumps === undefined) return
      const catalog = yield* (yield* Environment).path('catalog')
      yield* loadTmdbTitles(db, catalog, dumps.get(TMDB_TITLES))
    }),
}
