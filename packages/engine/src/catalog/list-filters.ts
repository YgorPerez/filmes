// The list filters (#988, map #985): every filter that takes a list of
// values (IMDb genre, Clima, tag, country, original language, decade,
// streaming service, prize, curated list, person, saga, composer and studio)
// takes them to include and to exclude, in the Galeria (`browseCatalog`) and in the Recomendação
// (the `list_filters` Restrição). Include is OR within a field and AND
// across fields: "Drama or Comédia, and from the 1990s". Exclude removes a
// film with any excluded value, of any field.
//
// Every field but the services is a SQL test over `filmes f`. Where a film
// streams in Brazil is asked per film, on demand (#478), so the services are
// a test of the film's offers (`passesServices`) that each caller runs where
// it asks TMDB: the Galeria's walk (#559), the Restrição's `resolve`. A film
// whose offers are unknown (TMDB does not know it, or past the reach) is out
// of an include and stays under an exclude: nothing says it is on the
// service.

import { Effect } from 'effect'
import type { TitleKind } from '../recommendation/candidates.ts'
import { LINK_PREDICATE } from '../sqlite/vocabulary.ts'
import { PERSON_PREDICATES } from '../recommendation/constraints/with-person.ts'
import { moodMembership } from '../recommendation/constraints/only-mood.ts'
import { tagMembership } from '../recommendation/constraints/only-tag.ts'
import { resolveMoods, type Mood } from '../recommendation/moods.ts'
import { resolveTags, tagText } from '../recommendation/tag-vocabulary.ts'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Weights } from '../runtime/Weights.ts'
import { text } from '../sqlite/row.ts'
import { CREDIT_PREDICATES } from './list-filter-search.ts'
import { LIST_FILTER_FIELDS } from './list-filter-fields.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import {
  browseServices,
  OFFER_TYPES,
  type OfferType,
  type ServiceFilter,
} from './browse-streaming.ts'
import {
  AWARD_STATUSES,
  predicatesOf,
  readShelves,
  topRatedClause,
  type AwardStatus,
} from './browse-shelves.ts'
import {
  AGE_RATING_SQL,
  CLASSIND_BADGES,
  CLASSIND_PROPERTIES,
  ratingAge,
  type ClassIndRating,
} from './age-rating.ts'
import { sagaLabels } from './saga-labels.ts'
import { allSagas } from './sagas.ts'
import { genreInPortuguese } from './genres.ts'

/** The values of each list filter. */
export interface ListFilter {
  /** IMDb genres as `generos_imdb` names them ("Drama"). */
  readonly genres?: ReadonlyArray<string>
  /** Climas of `moods.toml`, by name, by the test of "Só de um Clima"
   * (#444); conhecido and desconhecido by the `[popularity]` midpoint of
   * the IMDb votes (#557). */
  readonly moods?: ReadonlyArray<string>
  /** Tags of the vocabulary (#587), by English name or pt-BR label, by the
   * test of "só de uma tag". */
  readonly tags?: ReadonlyArray<string>
  /** Countries' Wikidata items: the film's País do filme (#1155). */
  readonly countries?: ReadonlyArray<string>
  /** Original languages' Wikidata items. */
  readonly languages?: ReadonlyArray<string>
  /** Decades by their first year: 1980 is 1980 to 1989. A film with no
   * year is in none. */
  readonly decades?: ReadonlyArray<number>
  /** TMDB provider ids: offered in Brazil by subscription, free or with
   * ads (rent and buy do not count). */
  readonly services?: ReadonlyArray<number>
  /** Keys of `awards.toml`: won, or with `awardStatus: 'nominated'`
   * nominated or won. */
  readonly awards?: ReadonlyArray<string>
  /** Keys of `curated_lists.toml`. */
  readonly curatedLists?: ReadonlyArray<string>
  /** People's Wikidata items: direção, roteiro, elenco (any billing),
   * fotografia or produtor, as Com fulano (#649). */
  readonly people?: ReadonlyArray<string>
  /** Film series and franchises with at least two titles, by Wikidata id. */
  readonly sagas?: ReadonlyArray<string>
  /** Composer and studio credits by Wikidata id. */
  readonly composers?: ReadonlyArray<string>
  readonly studios?: ReadonlyArray<string>
}

export { LIST_FILTER_FIELDS }
export type ListFilterField = (typeof LIST_FILTER_FIELDS)[number]

export interface ListFilters {
  /** A film passes with one value of each field given. */
  readonly include?: ListFilter
  /** A film with any of these values is out. */
  readonly exclude?: ListFilter
  /** The offers a service counts by (#1177), as the Galeria's; the
   * default ones (subscription, free) when absent. Only with a service
   * (#1531). */
  readonly offerTypes?: ReadonlyArray<OfferType>
  /** Only the `[stats] top_rated_size` films of the highest IMDb rating,
   * the Galeria's "Os 250 de maior nota" (#658, #1531). */
  readonly topRated?: boolean
  /** Only the films rated up to this ClassInd badge by the stored chain,
   * the Galeria's "Classificação até" (#1102, #1531). */
  readonly maxAgeRating?: ClassIndRating
}

export interface Clause {
  readonly sql: string
  readonly params: ReadonlyArray<string | number>
}

const ITEM_FIELDS: readonly ListFilterField[] = [
  'countries',
  'languages',
  'people',
  'sagas',
  'composers',
  'studios',
]
const QID = /^Q\d+$/u

const invalid = (message: string) => engineError('invalid_usage', message)

const valuesOf = (filter: ListFilter | undefined, field: ListFilterField) =>
  (filter?.[field] ?? []) as ReadonlyArray<string | number>

/** Whether neither side names a value, and neither the top 250 nor an
 * age rating is asked. */
export const isEmptyListFilters = (filters: ListFilters | undefined) =>
  filters === undefined ||
  (filters.topRated !== true &&
    filters.maxAgeRating === undefined &&
    LIST_FILTER_FIELDS.every(
      (field) =>
        valuesOf(filters.include, field).length === 0 &&
        valuesOf(filters.exclude, field).length === 0,
    ))

/** Whether a service is asked, on either side. */
const servicesAsked = (filters: ListFilters) =>
  valuesOf(filters.include, 'services').length > 0 ||
  valuesOf(filters.exclude, 'services').length > 0

/** The filters with each list once and the empty ones left out, as a
 * Session stores them. */
export const normalListFilters = (filters: ListFilters): ListFilters => {
  const side = (filter: ListFilter | undefined): ListFilter | undefined => {
    const entries = LIST_FILTER_FIELDS.flatMap((field) => {
      const values = [...new Set(valuesOf(filter, field))]
      return values.length === 0 ? [] : [[field, values] as const]
    })
    return entries.length === 0
      ? undefined
      : (Object.fromEntries(entries) as ListFilter)
  }
  const include = side(filters.include)
  const exclude = side(filters.exclude)
  const offers = [...new Set(filters.offerTypes ?? [])]
  return {
    ...(include !== undefined && { include }),
    ...(exclude !== undefined && { exclude }),
    ...(offers.length > 0 && servicesAsked(filters) && { offerTypes: offers }),
    ...(filters.topRated === true && { topRated: true }),
    ...(filters.maxAgeRating !== undefined && {
      maxAgeRating: filters.maxAgeRating,
    }),
  }
}

/** Fails `invalid_usage` on a value of the wrong shape: a decade that is
 * not a year ending in 0, an item that is not a QID, a service that is not
 * a provider id, an empty name. The names a config or the vocabulary must
 * know are checked by `listFilterClauses`. */
export const checkListFilters = (
  filters: ListFilters,
): Effect.Effect<void, EngineError> =>
  Effect.gen(function* () {
    if (filters.offerTypes?.some((type) => !OFFER_TYPES.includes(type)))
      return yield* invalid(
        `cada tipo de oferta é um de: ${OFFER_TYPES.join(', ')}`,
      )
    if (
      filters.maxAgeRating !== undefined &&
      !CLASSIND_BADGES.includes(filters.maxAgeRating)
    )
      return yield* invalid(
        `a classificação é uma de: ${CLASSIND_BADGES.join(', ')}`,
      )
    for (const side of [filters.include, filters.exclude]) {
      if (side === undefined) continue
      for (const field of LIST_FILTER_FIELDS) {
        const values = valuesOf(side, field)
        if (!Array.isArray(values))
          return yield* invalid(`${field}: uma lista de valores`)
        if (field === 'decades') {
          if (
            !values.every(
              (d) =>
                Number.isInteger(d) &&
                Number(d) % 10 === 0 &&
                Number(d) >= 1800,
            )
          )
            return yield* invalid(
              'decades: cada década é o primeiro ano dela (1980 são os anos 80)',
            )
        } else if (field === 'services') {
          if (!values.every((id) => Number.isSafeInteger(id) && Number(id) > 0))
            return yield* invalid(
              'services: cada serviço é o id de um provedor do TMDB',
            )
        } else if (ITEM_FIELDS.includes(field)) {
          const wrong = values.find((id) => !QID.test(String(id)))
          if (wrong !== undefined)
            return yield* invalid(
              `${field} leva itens do Wikidata (veio '${String(wrong)}')`,
            )
        } else if (
          !values.every((v) => typeof v === 'string' && v.trim() !== '')
        )
          return yield* invalid(`${field}: nome vazio`)
      }
    }
  })

const marks = (items: ReadonlyArray<unknown>) => items.map(() => '?').join(',')

type Queries = ReadonlyArray<readonly [string, ReadonlyArray<string | number>]>

const unionOf = (queries: Queries): Clause =>
  queries.length === 0
    ? { sql: '0', params: [] }
    : {
        sql: `f.id IN (${queries.map(([sql]) => sql).join(' UNION ')})`,
        params: queries.flatMap(([, params]) => params),
      }

/** A film of one of the Climas: the "Só de um Clima" test for those of tags
 * and genres, and for those of popularity its IMDb votes above (conhecido)
 * or below (desconhecido) the middle of the `[popularity]` log scale, where
 * the Clima's pull changes sign. The squared votes against `low × high`
 * keep the comparison in integers. */
function moodClause(moods: ReadonlyArray<Mood>, weights: Weights): Clause {
  const any: Clause[] = []
  const membership = moods.filter((mood) => mood.popularity === null)
  if (membership.length > 0) {
    const { sql, params } = moodMembership(membership, weights)
    any.push({ sql: `f.id IN (${sql})`, params })
  }
  const { votes_low: low, votes_high: high } = weights.popularity
  for (const mood of moods.filter((m) => m.popularity !== null))
    any.push({
      sql: `f.votos * f.votos ${mood.popularity === 'known' ? '>' : '<'} ?`,
      params: [low * high],
    })
  return any.length === 0
    ? { sql: '0', params: [] }
    : {
        sql: `(${any.map((clause) => clause.sql).join(' OR ')})`,
        params: any.flatMap((clause) => clause.params),
      }
}

const listClause = (sql: (marks: string) => string, values: Clause['params']) =>
  ({ sql: sql(marks(values)), params: values }) satisfies Clause

/** The test of one field's values: a film with any of them. Fails
 * `invalid_usage` on a Clima or a tag outside the vocabulary and on a
 * prize or a curated list outside the config. */
const fieldClause = (
  db: Connection,
  field: Exclude<ListFilterField, 'services'>,
  values: ReadonlyArray<string | number>,
  awardStatus: AwardStatus,
  kind: TitleKind,
): Effect.Effect<Clause, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    switch (field) {
      case 'genres':
        return listClause(
          (m) =>
            `f.id IN (SELECT filme_id FROM generos_imdb WHERE genero IN (${m}))`,
          values,
        )
      case 'moods': {
        const { moods, warnings } = yield* resolveMoods(values.map(String))
        if (warnings.length > 0) return yield* invalid(warnings.join(' '))
        return moodClause(moods, weights)
      }
      case 'tags': {
        const { tags, warnings } = yield* resolveTags(db, values.map(String))
        if (warnings.length > 0) return yield* invalid(warnings.join(' '))
        return unionOf(tagMembership(tags, weights))
      }
      case 'countries':
        return listClause(
          (m) =>
            `f.id IN (SELECT film_id FROM main_countries WHERE country_id IN (${m}))`,
          values,
        )
      case 'languages':
        return listClause(
          (m) =>
            `f.id IN (SELECT filme_id FROM idiomas_originais WHERE idioma_id IN (${m}))`,
          values,
        )
      case 'decades':
        return listClause(
          (m) => `(f.ano IS NOT NULL AND (f.ano / 10) * 10 IN (${m}))`,
          values,
        )
      case 'awards': {
        const { awards } = yield* readShelves
        const wrong = values.find((award) => !(String(award) in awards))
        if (wrong !== undefined)
          return yield* invalid(
            `o prêmio '${String(wrong)}' não é um prêmio da Galeria`,
          )
        if (!AWARD_STATUSES.includes(awardStatus))
          return yield* invalid(
            `o prêmio vale como ${AWARD_STATUSES.join(' ou ')}`,
          )
        return listClause(
          (m) =>
            `f.id IN (SELECT filme_id FROM arestas WHERE predicado IN ${predicatesOf(awardStatus)} AND entidade_id IN (${m}))`,
          values,
        )
      }
      case 'curatedLists': {
        const { lists } = yield* readShelves
        const wrong = values.find((list) => !(String(list) in lists))
        if (wrong !== undefined)
          return yield* invalid(
            `a lista '${String(wrong)}' não é uma lista curada`,
          )
        return listClause(
          (m) =>
            `f.id IN (SELECT filme_id FROM arestas WHERE predicado IN ('colecao', 'competicao') AND entidade_id IN (${m}))`,
          values,
        )
      }
      case 'sagas': {
        const wanted = new Set(values)
        const films = (yield* allSagas(db)).flatMap((saga) =>
          wanted.has(saga.id) ? saga.filmIds : [],
        )
        return {
          sql: 'f.id IN (SELECT value FROM json_each(?))',
          params: [JSON.stringify(films)],
        }
      }
      case 'composers':
      case 'studios':
        return {
          sql: `f.id IN (SELECT filme_id FROM arestas WHERE predicado = ? AND entidade_id IN (${marks(values)}))`,
          params: [CREDIT_PREDICATES[field], ...values],
        }
      case 'people': {
        const roles =
          kind === 'show'
            ? [...PERSON_PREDICATES, LINK_PREDICATE.creator]
            : PERSON_PREDICATES
        return {
          sql: `f.id IN (SELECT filme_id FROM arestas WHERE entidade_id IN (${marks(values)}) AND predicado IN (${marks(roles)}))`,
          params: [...values, ...roles],
        }
      }
    }
  })

/** The SQL tests of the filters over `filmes f`, to AND with the others,
 * and the services part (null with no service asked). Fails as
 * `checkListFilters` and on a name outside the vocabulary or the config. */
export const listFilterClauses = (
  db: Connection,
  filters: ListFilters,
  awardStatus: AwardStatus = 'won',
  kind: TitleKind = 'film',
): Effect.Effect<
  {
    readonly clauses: ReadonlyArray<Clause>
    readonly services: ServiceFilter | null
  },
  EngineError | SqliteError,
  Environment
> =>
  Effect.gen(function* () {
    yield* checkListFilters(filters)
    const clauses: Clause[] = []
    for (const field of LIST_FILTER_FIELDS) {
      if (field === 'services') continue
      const include = [...new Set(valuesOf(filters.include, field))]
      const exclude = [...new Set(valuesOf(filters.exclude, field))]
      if (include.length > 0)
        clauses.push(yield* fieldClause(db, field, include, awardStatus, kind))
      if (exclude.length > 0) {
        const clause = yield* fieldClause(db, field, exclude, awardStatus, kind)
        clauses.push({ sql: `NOT (${clause.sql})`, params: clause.params })
      }
    }
    if (filters.topRated === true) {
      const { weights } = yield* Environment
      clauses.push(topRatedClause(weights))
    }
    if (filters.maxAgeRating !== undefined)
      clauses.push({
        sql: AGE_RATING_SQL,
        params: [...CLASSIND_PROPERTIES, ratingAge(filters.maxAgeRating)],
      })
    const services = (filter: ListFilter | undefined) => {
      const ids = (filter?.services ?? []).map(Number)
      return ids.length === 0 ? null : new Set(ids)
    }
    const include = services(filters.include)
    const exclude = services(filters.exclude)
    return {
      clauses,
      services:
        include === null && exclude === null
          ? null
          : {
              include,
              exclude,
              ...(filters.offerTypes !== undefined && {
                types: filters.offerTypes,
              }),
            },
    }
  })

/** The label of each value that is not its own: the Wikidata items, the
 * prizes, the curated lists and the services, by id. */
export const listFilterNames = (
  db: Connection,
  filters: ListFilters,
): Effect.Effect<
  Readonly<Record<string, string>>,
  EngineError | SqliteError,
  Environment
> =>
  Effect.gen(function* () {
    const names: Record<string, string> = {}
    const all = (field: ListFilterField) => [
      ...valuesOf(filters.include, field),
      ...valuesOf(filters.exclude, field),
    ]
    const items = [...new Set(ITEM_FIELDS.flatMap(all).map(String))]
    if (items.length > 0)
      for (const row of yield* db.all(
        `SELECT e.id, coalesce(r.pt, e.rotulo) AS rotulo FROM entidades e
           LEFT JOIN rotulos_wikidata r ON r.item = e.id
           WHERE e.id IN (SELECT value FROM json_each(?))`,
        JSON.stringify(items),
      ))
        names[text(row, 'id')] = text(row, 'rotulo')
    const sagas = all('sagas').map(String)
    if (sagas.length > 0) {
      const labels = yield* sagaLabels
      for (const id of sagas) names[id] = labels.get(id) ?? names[id] ?? id
    }
    const languages = all('languages').map(String)
    if (languages.length > 0)
      for (const row of yield* db.all(
        `SELECT idioma_id, min(rotulo) AS rotulo FROM idiomas_originais
           WHERE idioma_id IN (SELECT value FROM json_each(?)) GROUP BY idioma_id`,
        JSON.stringify(languages),
      ))
        names[text(row, 'idioma_id')] ??= text(row, 'rotulo')
    if (all('awards').length > 0 || all('curatedLists').length > 0) {
      const { awards, lists } = yield* readShelves
      for (const id of all('awards').map(String))
        if (awards[id] !== undefined) names[id] = awards[id].win
      for (const id of all('curatedLists').map(String))
        if (lists[id] !== undefined) names[id] = lists[id].name
    }
    if (all('services').length > 0)
      for (const service of yield* browseServices)
        names[String(service.id)] = service.name
    return names
  })

/** How one value reads. */
const valueText = (
  field: ListFilterField,
  value: string | number,
  names: Readonly<Record<string, string>>,
): string => {
  if (field === 'genres') return genreInPortuguese(String(value))
  if (field === 'decades') return `anos ${String(value)}`
  if (field === 'tags') return tagText({ name: String(value), label: null })
  if (field === 'services')
    return names[String(value)] ?? `serviço ${String(value)}`
  return names[String(value)] ?? String(value)
}

const TOP_RATED_LABEL = 'os 250 de maior nota'

/** How the label says an offer type. */
const OFFER_LABELS: Readonly<Record<OfferType, string>> = {
  subscription: 'assinatura',
  free: 'grátis',
  rent: 'aluguel',
  buy: 'compra',
}

/** "só Drama ou Comédia, anos 1990; sem Terror, Netflix": the included
 * fields (each one's values with "ou"), then the excluded values. */
export const listFiltersLabel = (
  filters: ListFilters,
  names: Readonly<Record<string, string>> = {},
): string => {
  const side = (filter: ListFilter | undefined, or: boolean) =>
    LIST_FILTER_FIELDS.flatMap((field) => {
      const values = valuesOf(filter, field).map((v) =>
        valueText(field, v, names),
      )
      if (values.length === 0) return []
      return or ? [values.join(' ou ')] : values
    })
  const include = [
    ...side(filters.include, true),
    ...(filters.topRated === true ? [TOP_RATED_LABEL] : []),
    ...(filters.maxAgeRating !== undefined
      ? [`classificação até ${filters.maxAgeRating}`]
      : []),
  ]
  const exclude = side(filters.exclude, false)
  const offers = (filters.offerTypes ?? []).map((type) => OFFER_LABELS[type])
  return [
    ...(include.length > 0 ? [`só ${include.join(', ')}`] : []),
    ...(exclude.length > 0 ? [`sem ${exclude.join(', ')}`] : []),
    ...(offers.length > 0 ? [`conta ${offers.join(' ou ')}`] : []),
  ].join('; ')
}
