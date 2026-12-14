// `21_ano_da_estreia` (#1701): Wikidata's year over an IMDb year that is
// wrong. When `title.basics` puts a film more than one year after its
// earliest release (`estreias`, P577), `filmes.ano` takes the release's
// year, for the whole app: the posters, the filters, the Época do grupo,
// the year Restriction. One year apart is a festival against the release
// and stays; an IMDb year before the release stays too.

import { Effect } from 'effect'
import type { Step } from './Step.ts'

export const releaseYear: Step = {
  name: '21_ano_da_estreia',
  load: (db) =>
    Effect.asVoid(
      db.run(`
      UPDATE filmes
      SET ano = (SELECT CAST(substr(e.data, 1, 4) AS INTEGER) FROM estreias e WHERE e.filme_id = filmes.id)
      WHERE ano > (SELECT CAST(substr(e.data, 1, 4) AS INTEGER) FROM estreias e WHERE e.filme_id = filmes.id) + 1
    `),
    ),
}
