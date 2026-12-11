// `21_vetores_do_enredo` (#1412): the plot embeddings `pnpm embeddings
// merge` pinned go into `vetores_do_enredo`, for the films of the Catálogo. A
// catalog of ready tables (the fixture's) has no dumps and skips it.

import { Effect } from 'effect'
import { loadEmbeddings } from '../../catalog/embeddings.ts'
import { EMBEDDINGS } from '../../catalog/versions.ts'
import { Environment } from '../../runtime/Environment.ts'
import { pinnedDumps } from './real-catalog.ts'
import type { Step } from './Step.ts'

export const embeddings: Step = {
  name: '21_vetores_do_enredo',
  load: (db) =>
    Effect.gen(function* () {
      const dumps = yield* pinnedDumps(db)
      if (dumps === undefined) return
      const catalog = yield* (yield* Environment).path('catalog')
      yield* loadEmbeddings(db, catalog, dumps.get(EMBEDDINGS))
    }),
}
