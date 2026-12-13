// Filtros de lista [list_filters] (#988, map #985): the Galeria's list
// filters in the Recomendação (`catalog/list-filters.ts`). `filters` gives
// the values to include (OR within a field, AND across fields) and to
// exclude (any of them takes the film out): IMDb genre, Clima, tag, country,
// original language, decade, streaming service, prize, curated list and
// person; with the services, the offers that count, and the Galeria's top
// 250 and "Classificação até" (#1531). Like any Restrição it never relaxes, and in a Session the version
// stores it: a refazer without `filters` keeps it (`inherit`), new filters
// replace it, and empty ones (`filters: {}`) drop it. Other filters do not
// replace the list: the Mantidos they break leave, as with any new
// Restrição.
//
// The services are asked on demand, up to `[watch_providers] reach`, as in
// Só o que temos (#496): past it, or a film TMDB does not know, is out of an
// include and stays under an exclude. Without the TMDB key the services do
// not apply, with a warning.

import { Effect } from 'effect'
import {
  checkListFilters,
  isEmptyListFilters,
  listFilterClauses,
  listFilterNames,
  listFiltersLabel,
  normalListFilters,
  type ListFilter,
  type ListFilters,
} from '../../catalog/list-filters.ts'
import {
  passesServices,
  withAliases,
  type ServiceFilter,
} from '../../catalog/browse-streaming.ts'
import { Environment } from '../../runtime/Environment.ts'
import { Run } from '../../runtime/Run.ts'
import { Tmdb } from '../../sources/Tmdb.ts'
import { text } from '../../sqlite/row.ts'
import {
  drop,
  filmsJson,
  pass,
  type Constraint,
  type ConstraintModule,
  type StoredConstraint,
  type Verdict,
} from '../constraints.ts'

export interface ListFiltersRequest {
  /** The list filters; on a refazer, empty ones drop the Session's. */
  readonly filters?: ListFilters
}

const WITHOUT_KEY =
  'O filtro de streaming não vale nesta Recomendação: sem a chave do TMDB (FILMES_TMDB_CHAVE), não há como saber onde cada filme está.'

const listFilters = (filters: ListFilters): Constraint => {
  // The labels are known once `evaluate` has read them, as Com fulano's
  // names are.
  let names: Readonly<Record<string, string>> = {}
  let services: ServiceFilter | null = null
  return {
    name: 'list_filters',
    toJson: () => ({ ...filters, label: listFiltersLabel(filters, names) }),
    stored: () => ({
      name: 'list_filters',
      ...filters,
      ...(Object.keys(names).length > 0 && { names: { ...names } }),
    }),
    result: () => ({}),
    reach: (weights) => weights.watch_providers.reach,
    evaluate: (context, films) =>
      Effect.gen(function* () {
        const lists = yield* listFilterClauses(context.db, filters)
        names = yield* listFilterNames(context.db, filters)
        const rows = yield* context.db.all(
          `SELECT f.id FROM filmes f
           WHERE f.id IN (SELECT value FROM json_each(?))
           ${lists.clauses.map((clause) => `AND ${clause.sql}`).join(' ')}`,
          filmsJson(films),
          ...lists.clauses.flatMap((clause) => clause.params),
        )
        const keyless =
          (yield* Environment).sourceKeys.FILMES_TMDB_CHAVE === undefined
        if (lists.services !== null && keyless)
          yield* (yield* Run).warn(WITHOUT_KEY)
        services =
          keyless || lists.services === null
            ? null
            : yield* withAliases(lists.services)
        const verdict: Verdict = services === null ? pass() : 'pending'
        return new Map(rows.map((row) => [text(row, 'id'), verdict]))
      }),
    resolve: (_, film, consult) =>
      Effect.gen(function* () {
        if (services === null) return pass()
        if (!consult) return services.include === null ? pass() : drop()
        const offers = yield* (yield* Tmdb).watchProviders(film.id)
        return passesServices(offers, services) ? pass() : drop()
      }),
  }
}

const storedSide = (value: unknown): ListFilter | undefined =>
  typeof value === 'object' && value !== null
    ? (value as ListFilter)
    : undefined

const storedFilters = (stored: StoredConstraint): ListFilters => {
  const include = storedSide(stored['include'])
  const exclude = storedSide(stored['exclude'])
  const offers = stored['offerTypes']
  const age = stored['maxAgeRating']
  return {
    ...(include !== undefined && { include }),
    ...(exclude !== undefined && { exclude }),
    ...(Array.isArray(offers) && {
      offerTypes: offers as ListFilters['offerTypes'],
    }),
    ...(stored['topRated'] === true && { topRated: true }),
    ...(typeof age === 'string' && {
      maxAgeRating: age as ListFilters['maxAgeRating'],
    }),
  }
}

const storedNames = (stored: StoredConstraint) => {
  const names = stored['names']
  return typeof names === 'object' && names !== null
    ? (names as Record<string, string>)
    : {}
}

export const listFiltersModule: ConstraintModule<ListFiltersRequest> = {
  name: 'list_filters',
  read: ({ filters }) =>
    Effect.gen(function* () {
      if (filters === undefined || isEmptyListFilters(filters)) return undefined
      yield* checkListFilters(filters)
      return listFilters(normalListFilters(filters))
    }),
  label: (stored) =>
    listFiltersLabel(storedFilters(stored), storedNames(stored)),
  inherit: (request, stored) =>
    request.filters !== undefined || stored === undefined
      ? request
      : { ...request, filters: storedFilters(stored) },
}
