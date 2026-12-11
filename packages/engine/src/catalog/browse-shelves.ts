// The Galeria's editorial shelves (#658, map #461): a curated list of
// `config/curated_lists.toml`, an award of `config/awards.toml`, won or
// nominated, and "Os 250 de maior nota" are filters of the Galeria, not a
// page of their own. The curated list keeps every film on its edge, the top
// prize's included: the line rule that hides the competition (#411) is
// about what the Cartaz says, not about who competed.

import { Effect, Schema } from 'effect'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Weights } from '../runtime/Weights.ts'
import { num } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'

export const AWARD_STATUSES = ['won', 'nominated'] as const
export type AwardStatus = (typeof AWARD_STATUSES)[number]

export interface ShelfRequest {
  /** A key of `curated_lists.toml`: only the films on that list. */
  readonly curatedList?: string
  /** A key of `awards.toml`: only the films that won it, or with
   * `awardStatus: 'nominated'` that were nominated (a winner was too). */
  readonly award?: string
  readonly awardStatus?: AwardStatus
  /** Only "Os 250 de maior nota": the `[stats] top_rated_size` highest
   * IMDb ratings among the films with `top_rated_min_votes` votes; films
   * only, never a Série de TV (#531). */
  readonly topRated?: boolean
}

export interface CuratedListOption {
  /** The key of `curated_lists.toml`. */
  readonly id: string
  readonly label: string
  readonly films: number
}

export interface AwardOption {
  /** The key of `awards.toml`. */
  readonly id: string
  /** Its win's text ("Palma de Ouro"). */
  readonly label: string
  readonly won: number
  /** Nominated or won. */
  readonly nominated: number
}

export interface TopRatedOption {
  readonly size: number
  readonly minVotes: number
}

export interface ShelfOptions {
  readonly curatedLists: ReadonlyArray<CuratedListOption>
  readonly awards: ReadonlyArray<AwardOption>
  readonly topRated: TopRatedOption
}

interface Clause {
  readonly sql: string
  readonly params: ReadonlyArray<string | number>
}

const CuratedListsToml = Schema.Record(
  Schema.String,
  Schema.Struct({ name: Schema.String }),
)

const AwardsToml = Schema.Record(
  Schema.String,
  Schema.Struct({ win: Schema.String }),
)

export const readShelves = Effect.gen(function* () {
  const environment = yield* Environment
  return {
    lists: yield* environment.readConfig('curated_lists', CuratedListsToml),
    awards: yield* environment.readConfig('awards', AwardsToml),
    weights: environment.weights,
  }
})

const ON_LIST = `f.id IN (SELECT filme_id FROM arestas
   WHERE predicado IN ('colecao', 'competicao') AND entidade_id = ?)`

export const predicatesOf = (status: AwardStatus) =>
  status === 'won' ? `('premio')` : `('premio', 'indicacao')`

const awardClause = (award: string, status: AwardStatus): Clause => ({
  sql: `f.id IN (SELECT filme_id FROM arestas
     WHERE predicado IN ${predicatesOf(status)} AND entidade_id = ?)`,
  params: [award],
})

export const topRatedClause = (weights: Weights): Clause => ({
  sql: `f.id IN (SELECT id FROM filmes
     WHERE kind = 'film' AND votos >= ? AND nota_imdb IS NOT NULL
     ORDER BY nota_imdb DESC, votos DESC, id LIMIT ?)`,
  params: [weights.stats.top_rated_min_votes, weights.stats.top_rated_size],
})

const invalid = (message: string) => engineError('invalid_usage', message)

/** The shelves' clauses of a request, to AND with the other filters.
 * Fails `invalid_usage` on a list or an award outside the config, or a
 * status that is neither won nor nominated. */
export const shelfClauses = (
  request: ShelfRequest,
): Effect.Effect<ReadonlyArray<Clause>, EngineError, Environment> =>
  Effect.gen(function* () {
    const { curatedList, award, awardStatus = 'won', topRated } = request
    if (curatedList === undefined && award === undefined && topRated !== true)
      return []
    const { lists, awards, weights } = yield* readShelves
    const clauses: Clause[] = []
    if (curatedList !== undefined) {
      if (!(curatedList in lists))
        return yield* invalid(`a lista '${curatedList}' não é uma lista curada`)
      clauses.push({ sql: ON_LIST, params: [curatedList] })
    }
    if (award !== undefined) {
      if (!(award in awards))
        return yield* invalid(`o prêmio '${award}' não é um prêmio da Galeria`)
      if (!AWARD_STATUSES.includes(awardStatus))
        return yield* invalid(
          `o prêmio vale como ${AWARD_STATUSES.join(' ou ')}`,
        )
      clauses.push(awardClause(award, awardStatus))
    }
    if (topRated === true) clauses.push(topRatedClause(weights))
    return clauses
  })

const countFilms = (db: Connection, clause: Clause) =>
  Effect.map(
    db.get(
      `SELECT count(*) AS n FROM filmes f WHERE ${clause.sql}`,
      ...clause.params,
    ),
    (row) => (row === undefined ? 0 : num(row, 'n')),
  )

/** The shelves the Galeria offers, in the configs' order, each with its
 * films. A list or an award no film has stays: a link to it still names
 * it in the filters. */
export const shelfOptions = (
  db: Connection,
): Effect.Effect<ShelfOptions, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const { lists, awards, weights } = yield* readShelves
    const curatedLists: CuratedListOption[] = []
    for (const [id, list] of Object.entries(lists)) {
      const films = yield* countFilms(db, { sql: ON_LIST, params: [id] })
      curatedLists.push({ id, label: list.name, films })
    }
    const awardOptions: AwardOption[] = []
    for (const [id, award] of Object.entries(awards)) {
      const nominated = yield* countFilms(db, awardClause(id, 'nominated'))
      const won = yield* countFilms(db, awardClause(id, 'won'))
      awardOptions.push({ id, label: award.win, won, nominated })
    }
    return {
      curatedLists,
      awards: awardOptions,
      topRated: {
        size: weights.stats.top_rated_size,
        minVotes: weights.stats.top_rated_min_votes,
      },
    }
  })
