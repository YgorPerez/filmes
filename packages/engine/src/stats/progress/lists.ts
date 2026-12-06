// The official lists of the progress (#617): each curated list of
// `config/curated_lists.toml` and the winners of each award of
// `config/awards.toml`, seen against the Catalog's films on them. A film
// with a festival's top prize, won or nominated, competed there too (#411).

import { Effect } from 'effect'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import { num, text } from '../../sqlite/row.ts'
import { asJson, type FilmSet } from '../film-set.ts'

/** A list of the config: its films in the Catalog and how many she saw. */
interface ProgressList {
  /** The list's or the award's QID. */
  readonly key: string
  readonly label: string
  readonly seen: number
  readonly total: number
}

/** The configs the progress reads, as `curated_lists` and `awards`. */
export interface ProgressConfig {
  readonly curatedLists: Readonly<
    Record<string, { readonly label: string; readonly top_prize?: string }>
  >
  readonly awards: Readonly<Record<string, { readonly win: string }>>
}

/** A list key, an edge predicate and the entity the edge points to. */
type Target = readonly [key: string, predicate: string, entity: string]

const COUNTS = `
WITH alvo AS (
  SELECT json_extract(value, '$[0]') AS chave,
         json_extract(value, '$[1]') AS predicado,
         json_extract(value, '$[2]') AS entidade
  FROM json_each(?2)
)
SELECT alvo.chave, count(DISTINCT a.filme_id) AS total,
       count(DISTINCT CASE WHEN a.filme_id IN (SELECT value FROM json_each(?1))
                           THEN a.filme_id END) AS vistos
FROM alvo
JOIN arestas a ON a.predicado = alvo.predicado AND a.entidade_id = alvo.entidade
JOIN filmes f ON f.id = a.filme_id
GROUP BY alvo.chave
`

/** Each label's list with its counts, in the order of `labels`; a list
 * without a film in the Catalog is out. */
const counted = (
  db: Connection,
  set: FilmSet,
  labels: ReadonlyArray<readonly [string, string]>,
  targets: ReadonlyArray<Target>,
): Effect.Effect<ReadonlyArray<ProgressList>, SqliteError> =>
  Effect.map(
    db.all(COUNTS, asJson(set.films), JSON.stringify(targets)),
    (rows) => {
      const byKey = new Map(rows.map((row) => [text(row, 'chave'), row]))
      return labels.flatMap(([key, label]) => {
        const row = byKey.get(key)
        return row === undefined
          ? []
          : [{ key, label, seen: num(row, 'vistos'), total: num(row, 'total') }]
      })
    },
  )

const listTargets = (
  key: string,
  topPrize: string | undefined,
): ReadonlyArray<Target> => [
  [key, 'colecao', key],
  [key, 'competicao', key],
  ...(topPrize === undefined
    ? []
    : ([
        [key, 'premio', topPrize],
        [key, 'indicacao', topPrize],
      ] as const)),
]

/** The curated lists. */
export const curatedListsProgress = (
  db: Connection,
  set: FilmSet,
  config: ProgressConfig,
) => {
  const lists = Object.entries(config.curatedLists)
  return counted(
    db,
    set,
    lists.map(([key, list]) => [key, list.label]),
    lists.flatMap(([key, list]) => listTargets(key, list.top_prize)),
  )
}

/** The winners of each award; a nomination is not a win. */
export const awardsProgress = (
  db: Connection,
  set: FilmSet,
  config: ProgressConfig,
) => {
  const awards = Object.entries(config.awards)
  return counted(
    db,
    set,
    awards.map(([key, award]) => [key, award.win]),
    awards.map(([key]) => [key, 'premio', key]),
  )
}
