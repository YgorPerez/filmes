// `21_extras_tmdb` (#568): the TMDB extras `update` prefetched for the
// Candidatos go into `tmdb_extras`, their BR certification into
// `classificacoes` (before `60_faixas_etarias` converts it) and their BR
// alternative titles into `titulos` (before `22_titulos` picks the
// Brazilian title), and their keywords, recommendations and collection
// (#1403) into tables of their own. A catalog of ready tables (the fixture's) has no dumps
// and skips it.

import { Effect } from 'effect'
import { loadTmdbExtras } from '../../catalog/tmdb-extras.ts'
import { TMDB_EXTRAS } from '../../catalog/versions.ts'
import { Environment } from '../../runtime/Environment.ts'
import { pinnedDumps } from './real-catalog.ts'
import type { Step } from './Step.ts'

export const tmdbExtras: Step = {
  name: '21_extras_tmdb',
  load: (db) =>
    Effect.gen(function* () {
      const dumps = yield* pinnedDumps(db)
      if (dumps === undefined) return
      const catalog = yield* (yield* Environment).path('catalog')
      yield* loadTmdbExtras(db, catalog, dumps.get(TMDB_EXTRAS))
    }),
}
