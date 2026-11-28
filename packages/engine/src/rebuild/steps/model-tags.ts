// `11_tags_do_modelo` (#390): the model tags dump pinned in the manifest,
// after the real catalog has loaded the genome, so a film with a genome row
// gets none. A catalog of ready tables (the fixture's) brings
// `tags_do_modelo.csv` through `20_tabelas_csv` instead.

import { Effect } from 'effect'
import { loadModelTags } from '../../catalog/model-tags.ts'
import { Environment } from '../../runtime/Environment.ts'
import { pinnedDumps } from './real-catalog.ts'
import type { Step } from './Step.ts'

export const modelTags: Step = {
  name: '11_tags_do_modelo',
  load: (db) =>
    Effect.gen(function* () {
      const dumps = yield* pinnedDumps(db)
      if (dumps === undefined) return
      const catalog = yield* (yield* Environment).path('catalog')
      yield* loadModelTags(db, catalog, dumps)
    }),
}
