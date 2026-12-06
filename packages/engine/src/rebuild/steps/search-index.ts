// `23_busca` (#469): the Catálogo search's tables. Each distinct key of a
// film's titles in `titulos` (with its votes and year, for the order) and
// each entity label's key, by search kind with how many films it links,
// each under a trigram index. It runs after
// `22_titulos`, so every title source a step put there is searched.

import { Effect } from 'effect'
import { ENTITY_LINKS } from '../../catalog/search.ts'
import { LINK_PREDICATE } from '../../sqlite/vocabulary.ts'
import type { Step } from './Step.ts'

export const searchIndex: Step = {
  name: '23_busca',
  load: (db) =>
    Effect.gen(function* () {
      yield* db.run(
        `INSERT INTO titulos_busca (filme_id, chave, votos, ano)
         SELECT DISTINCT t.filme_id, t.chave, f.votos, f.ano FROM titulos t
         JOIN filmes f ON f.id = t.filme_id
         WHERE t.chave <> '' ORDER BY t.filme_id, t.chave`,
      )
      for (const [kind, links] of Object.entries(ENTITY_LINKS))
        yield* db.run(
          `INSERT INTO rotulos_busca (entidade_id, tipo, chave, filmes)
           SELECT e.id, ?, search_key(e.rotulo), count(DISTINCT a.filme_id)
           FROM entidades e JOIN arestas a ON a.entidade_id = e.id
           WHERE a.predicado IN (SELECT value FROM json_each(?))
           GROUP BY e.id ORDER BY e.id`,
          kind,
          JSON.stringify(links.map((link) => LINK_PREDICATE[link])),
        )
      for (const fts of ['titulos_busca_fts', 'rotulos_busca_fts'])
        yield* db.run(`INSERT INTO ${fts} (${fts}) VALUES ('rebuild')`)
    }),
}
