import { Effect, Schema } from 'effect'
import {
  pass,
  type Constraint,
  type ConstraintModule,
  type StoredConstraint,
  drop,
  filmsJson,
  type ConstraintContext,
  type Verdict,
  tagDrop,
  type ConstraintName,
  type Pass,
} from '../constraints.ts'
import { FILM_SERIES } from '../../catalog/dumps.ts'
import {
  engineError,
  Environment,
  type Weights,
  type EngineError,
} from '../../runtime/EngineError.ts'
import { text, textOrNull } from '../../sqlite/row.ts'
import {
  otherReleases,
  type Connection,
  type SqliteError,
  type Row,
} from '../../sqlite/Sqlite.ts'
import { isShownSql } from '../../catalog/shown-entry.ts'
import type { Candidate } from '../candidates.ts'
import { displayTitleSql, keywordLabels } from '../../catalog/title.ts'
import {
  requestLine,
  makeEvidence,
  guessStrength,
  type Evidence,
  similarStrength,
} from '../../evidence/ruler.ts'
import {
  durationText,
  ratingText,
  integerText,
  listText,
  neighborhoodText,
} from '../../evidence/wording.ts'
import {
  checkListFilters,
  type Clause,
  isEmptyListFilters,
  listFilterClauses,
  listFilterNames,
  listFiltersLabel,
  normalListFilters,
  type ListFilter,
  type ListFilters,
  passesServices,
  withAliases,
  type ServiceFilter,
} from '../../catalog/list-filters.ts'
import { Run } from '../../runtime/Run.ts'
import { Tmdb } from '../../sources/Tmdb.ts'
import { SEEN_AGAINST } from '../../people/actions.ts'
import { WANTED } from '../signals/index.ts'
import { readCollection } from '../../households/collection-file.ts'
import {
  DDD_ATTRIBUTION,
  DDD_NAME,
  DoesTheDogDie,
  findTopic,
  topicState,
} from '../../sources/Source.ts'
import {
  sameServiceIds,
  type WatchProviders,
} from '../../sources/watch-providers.ts'
import { pyStrip, factId, compareTuple } from '../../compat/text.ts'
import {
  isMapping,
  isSequence,
  pyStrValue,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../../data/yaml.ts'
import {
  currentVersion,
  readSession,
  shownFilms,
  shownFront,
} from '../../sessions/file.ts'
import { gesturedFilms } from '../../sessions/facts.ts'
import { taggedByGroup } from '../vetoes.ts'
import type { SQLInputValue } from 'node:sqlite'
import { sharedCountries, type SharedCountry } from '../shared-countries.ts'
import { mainThemes, measure, pairValue, type Pair } from '../similarity.ts'
import {
  childModule,
  type ChildRequest,
  languageModule,
  type LanguageRequest,
  withPersonModule,
  type WithPersonRequest,
  yearModule,
  type YearRequest,
  noMoodModule,
  type NoMoodRequest,
  onlyMoodModule,
  type OnlyMoodRequest,
  tagModule,
  type TagRequest,
  onlyTagModule,
  type OnlyTagRequest,
} from './filters.ts'

// Exceções [exceptions] of the Session (#537): the films the Dono brought back past a tag Restrição. A film here
// passes every tag Restrição (`no_sad`, `no_slow`, `no_mood`, `no_violence`), never a Veto, `unseen` or the others.
// It removes nothing itself; the Session stores it in `context.constraints`, and a refazer keeps the films it had
// and adds the ones it asks for. A Mantido every voter said yes to joins them when a refazer adds a tag Restrição
// (`sparedKept`), with a warning when that Restrição would have taken it.

interface ExceptionsRequest {
  /** Film ids that pass every tag Restrição. */
  readonly exceptions?: ReadonlyArray<string>
  /** The Mantidos every voter said yes to, on a refazer that adds a tag
   * Restrição: they join the Exceções, with a warning. */
  readonly sparedKept?: ReadonlyArray<string>
}

const filmsOf = (stored: StoredConstraint | undefined): string[] =>
  Array.isArray(stored?.['films']) ? stored['films'].map(String) : []

const exceptions = (
  films: ReadonlyArray<string>,
  spared: ReadonlyArray<string>,
): Constraint => ({
  name: 'exceptions',
  exempts: new Set(films),
  ...(spared.length > 0 && { spares: new Set(spared) }),
  toJson: () => ({ films: [...films] }),
  stored: () => ({ name: 'exceptions', films: [...films] }),
  result: () => ({}),
  evaluate: (_context, candidates) =>
    Effect.succeed(new Map([...candidates.keys()].map((id) => [id, pass()]))),
})

const exceptionsModule: ConstraintModule<ExceptionsRequest> = {
  name: 'exceptions',
  read: (request) => {
    const spared = request.sparedKept ?? []
    const films = [...new Set([...(request.exceptions ?? []), ...spared])]
    return Effect.succeed(
      films.length > 0 ? exceptions(films, spared) : undefined,
    )
  },
  label: (stored) => {
    const count = filmsOf(stored).length
    return count === 1
      ? '1 filme trazido de volta'
      : `${count} filmes trazidos de volta`
  },
  inherit: (request, stored) => {
    const films = [
      ...new Set([...filmsOf(stored), ...(request.exceptions ?? [])]),
    ]
    return films.length > 0 ? { ...request, exceptions: films } : request
  },
}

// Série na ordem [series_order]: a film of a film series is out when some Presente has not seen the film before it
// in that series (#165, the Dono's decision of 2026-11-25). On by default.
//
// - Only a film series counts (`series_de_filmes` with root Q24856); a
//   media franchise (Marvel, Star Wars) does not.
// - Seen is Já visto (any Nota, the Cartaz's Já vi, a recorded Já visto).
//   A Presente with no history has seen nothing.
// - The order is the release date (`estreias`). A film with no date is
//   neither before nor after any other, and so is a pair with the same
//   date, or the same year when one of them is known only to the year:
//   nothing leaves by mistake.
// - The film only leaves; the one before it is not pushed in.
// - A Série de TV is no film of a series: the rule does not apply to it
//   (#512).
//
// Three modes (`seriesOrder`): `previous` (the default) asks for the film right before it (when several share that
// date, any of them does); `all` asks for every film before it; `off` turns the rule off.
//
// In a Session the mode is stored in the version's `context.constraints` like the similar, and a refazer without
// `seriesOrder` keeps it (`inherit`). The default mode is not stored: a refazer brings it by itself, and the
// Cartaz's top says nothing about it. A change of mode does not replace the list: the kept films answer to it like
// to any Restrição, and the dropped one says who did not see what.

export const SERIES_ORDER_MODES = ['previous', 'all', 'off'] as const
export type SeriesOrderMode = (typeof SERIES_ORDER_MODES)[number]
export const DEFAULT_SERIES_ORDER: SeriesOrderMode = 'previous'

interface SeriesOrderRequest {
  /** How the Série na ordem holds; `previous` when absent. */
  readonly seriesOrder?: SeriesOrderMode
}

/** Presentes who did not see the same films before the one that left. */
export interface UnseenBefore {
  /** Slugs, in the Presentes' order. */
  readonly people: ReadonlyArray<string>
  /** Titles, the oldest first. */
  readonly films: ReadonlyArray<string>
}

const LABELS: Readonly<Record<SeriesOrderMode, string>> = {
  previous: 'série na ordem: só se viram o anterior',
  all: 'série na ordem: só se viram todos os anteriores',
  off: 'série na ordem: tanto faz',
}

/** "A", "A e B", "A, B e C". */
const andList = (items: ReadonlyArray<string>): string =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1) ?? ''}`

/** "X", "X nem Y", "X, Y nem Z". */
const norList = (items: ReadonlyArray<string>): string =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} nem ${items.at(-1) ?? ''}`

/** Who did not see what ("Teo não viu Cais 2"), with each Pessoa as
 * `nameOf` writes her. */
export const unseenText = (
  unseen: ReadonlyArray<UnseenBefore>,
  nameOf: (slug: string) => string,
): string =>
  unseen
    .map(
      ({ people, films }) =>
        `${andList(people.map(nameOf))} não ${people.length === 1 ? 'viu' : 'viram'} ${norList(films)}`,
    )
    .join('; ')

/** Whether release date `a` comes before `b`: by the year and, when both
 * are known to the day, by the day. */
const before = (a: string, b: string): boolean => {
  const [yearA, yearB] = [a.slice(0, 4), b.slice(0, 4)]
  if (yearA !== yearB) return yearA < yearB
  return a.length === 10 && b.length === 10 && a < b
}

interface Member {
  readonly id: string
  readonly title: string
  readonly date: string | null
}

const modeOf = (stored: StoredConstraint | undefined): SeriesOrderMode => {
  const mode = stored?.['mode']
  return SERIES_ORDER_MODES.find((m) => m === mode) ?? DEFAULT_SERIES_ORDER
}

/** The films before `film` that each Presente must have seen, or none. */
const required = (
  mode: SeriesOrderMode,
  film: Member,
  members: ReadonlyArray<Member>,
): ReadonlyArray<Member> => {
  const date = film.date
  if (date === null) return []
  const earlier = members.filter(
    (m) => m.id !== film.id && m.date !== null && before(m.date, date),
  )
  if (mode === 'all') return earlier
  return earlier.filter((m) =>
    earlier.every(
      (other) => other.date === null || !before(m.date ?? '', other.date),
    ),
  )
}

const PASSED = pass()

/** Film series id → its films, of the series of some film of `films`. */
const readSeries = (
  db: Connection,
  films: ReadonlyMap<string, Candidate>,
): Effect.Effect<ReadonlyMap<string, ReadonlyArray<Member>>, SqliteError> =>
  Effect.gen(function* () {
    const series = new Map<string, Member[]>()
    for (const row of yield* db.all(
      `SELECT DISTINCT a.entidade_id AS serie, a.filme_id, ${displayTitleSql('f')} AS titulo, e.data
         FROM arestas a
         JOIN filmes f ON f.id = a.filme_id
         LEFT JOIN estreias e ON e.filme_id = a.filme_id
         WHERE a.predicado = 'serie' AND ${isShownSql('f.id')}
           AND a.entidade_id IN (SELECT item FROM series_de_filmes WHERE raiz = ?)
           AND a.entidade_id IN (
             SELECT entidade_id FROM arestas
             WHERE predicado = 'serie' AND filme_id IN (SELECT value FROM json_each(?)))
         ORDER BY a.entidade_id, e.data, a.filme_id`,
      FILM_SERIES,
      filmsJson(films),
    )) {
      const id = text(row, 'serie')
      series.set(id, [
        ...(series.get(id) ?? []),
        {
          id: text(row, 'filme_id'),
          title: text(row, 'titulo'),
          date: textOrNull(row, 'data'),
        },
      ])
    }
    return series
  })

/** Who among the Presentes did not see the films `film` needs, grouped by
 * the same missing films. */
const unseenBefore = (
  mode: SeriesOrderMode,
  attendees: ReadonlyArray<string>,
  needed: ReadonlyArray<Member>,
  saw: (person: string, film: Member) => boolean,
): UnseenBefore[] => {
  const groups = new Map<string, { people: string[]; films: string[] }>()
  for (const person of attendees) {
    const missing =
      mode === 'all'
        ? needed.filter((m) => !saw(person, m))
        : needed.some((m) => saw(person, m))
          ? []
          : needed
    if (missing.length === 0) continue
    const titles = missing.map((m) => m.title)
    const key = JSON.stringify(titles)
    const group = groups.get(key)
    if (group) group.people.push(person)
    else groups.set(key, { people: [person], films: titles })
  }
  return [...groups.values()]
}

const evaluateSeriesOrder = (
  mode: SeriesOrderMode,
  context: ConstraintContext,
  films: ReadonlyMap<string, Candidate>,
) =>
  Effect.gen(function* () {
    const { db, attendees } = context
    const everyone = new Map(
      [...films.keys()].map((id): [string, Verdict] => [id, PASSED]),
    )
    if (mode === 'off') return everyone
    const series = yield* readSeries(
      db,
      new Map([...films].filter(([, film]) => film.kind === 'film')),
    )
    if (series.size === 0) return everyone
    const members = [...series.values()].flat()
    const seen = new Set(
      (yield* db.all(
        `SELECT DISTINCT pessoa, filme_id FROM ja_vistos
           WHERE pessoa IN (SELECT value FROM json_each(?))
             AND filme_id IN (SELECT value FROM json_each(?))`,
        JSON.stringify(attendees),
        JSON.stringify([...new Set(members.map((m) => m.id))]),
      )).map((row) => `${text(row, 'pessoa')} ${text(row, 'filme_id')}`),
    )
    const saw = (person: string, film: Member) =>
      seen.has(`${person} ${film.id}`)
    const names = new Map(
      (yield* db.all(
        'SELECT slug, nome FROM pessoas WHERE slug IN (SELECT value FROM json_each(?))',
        JSON.stringify(attendees),
      )).map((row) => [text(row, 'slug'), text(row, 'nome')]),
    )
    for (const [, inSeries] of series) {
      for (const film of inSeries) {
        const verdict = everyone.get(film.id)
        // A film only evaluated once, though it may be in two series.
        if (verdict !== PASSED) continue
        const needed = required(mode, film, inSeries)
        if (needed.length === 0) continue
        const unseen = unseenBefore(mode, attendees, needed, saw)
        if (unseen.length === 0) continue
        everyone.set(
          film.id,
          drop(null, {
            label: unseenText(unseen, (slug) => names.get(slug) ?? slug),
            unseen,
          }),
        )
      }
    }
    return everyone
  })

const seriesOrder = (mode: SeriesOrderMode): Constraint => ({
  name: 'series_order',
  toJson: () => ({ mode }),
  stored: () => ({ name: 'series_order', mode }),
  unstored: mode === DEFAULT_SERIES_ORDER,
  result: () => ({}),
  evaluate: (context, films) => evaluateSeriesOrder(mode, context, films),
})

const seriesOrderModule: ConstraintModule<SeriesOrderRequest> = {
  name: 'series_order',
  read: (request) =>
    Effect.gen(function* () {
      const mode = request.seriesOrder ?? DEFAULT_SERIES_ORDER
      if (!SERIES_ORDER_MODES.includes(mode))
        return yield* engineError(
          'invalid_usage',
          `série na ordem: ${String(mode)} não é um modo (${SERIES_ORDER_MODES.join(', ')})`,
        )
      return seriesOrder(mode)
    }),
  label: (stored) => LABELS[modeOf(stored)],
  inherit: (request, stored) =>
    request.seriesOrder !== undefined || stored === undefined
      ? request
      : { ...request, seriesOrder: modeOf(stored) },
}

// Duração máxima [duration]: passes the film that fits the time asked (`restricoes/duracao.py`). A film with no
// runtime in the Catálogo is out: nobody can say it fits. A Série de TV fits by its episodes' runtime (#512;
// `Candidate.runtimeMinutes`).

interface DurationRequest {
  /** `--duracao-max`: the time there is, in minutes. */
  readonly maxDuration?: number
}

const duration = (max: number): Constraint => ({
  name: 'duration',
  toJson: () => ({ maxMinutes: max }),
  // The Session never stores it (its `max_duration` holds the request); a
  // kept film it removes reads it from here.
  stored: () => ({ name: 'duration', max_minutes: max }),
  result: () => ({}),
  evaluate: (_, films) =>
    Effect.succeed(
      new Map(
        [...films.values()].flatMap((film) =>
          film.runtimeMinutes !== null && film.runtimeMinutes <= max
            ? [
                [
                  film.id,
                  pass([
                    requestLine(
                      film.id,
                      `${film.kind === 'show' ? 'episódios de' : 'duração'} ${durationText(film.runtimeMinutes)}, dentro do limite de ${durationText(max)}`,
                      'IMDb',
                      film.imdbDate,
                      film.id,
                    ),
                  ]),
                ] as const,
              ]
            : [],
        ),
      ),
    ),
})

export const durationModule: ConstraintModule<DurationRequest> = {
  name: 'duration',
  read: ({ maxDuration }) =>
    Effect.gen(function* () {
      if (maxDuration === undefined) return undefined
      if (maxDuration < 1)
        return yield* engineError(
          'invalid_usage',
          '--duracao-max precisa ser 1 minuto ou mais',
        )
      return duration(maxDuration)
    }),
  label: (stored) => `até ${durationText(stored['max_minutes'] as number)}`,
}

// Duração mínima [min_duration]: "nada curto", "pelo menos 2h" (#540). The film shorter than the minimum is out. A
// film with no runtime in the Catálogo passes, since nobody can say it is short; that is the opposite of the
// maximum's rule. A short list never relaxes it.

interface MinDurationRequest {
  /** The least a film may last, in minutes. */
  readonly minDuration?: number
}

const minDuration = (min: number): Constraint => ({
  name: 'min_duration',
  toJson: () => ({ minMinutes: min }),
  stored: () => ({ name: 'min_duration', min_minutes: min }),
  result: () => ({}),
  evaluate: (_, films) =>
    Effect.succeed(
      new Map(
        [...films.values()].flatMap((film) => {
          if (film.runtimeMinutes === null) return [[film.id, pass()] as const]
          if (film.runtimeMinutes < min) return []
          const line = requestLine(
            film.id,
            `duração ${durationText(film.runtimeMinutes)}, acima do mínimo de ${durationText(min)}`,
            'IMDb',
            film.imdbDate,
            film.id,
          )
          return [[film.id, pass([line])] as const]
        }),
      ),
    ),
})

export const minDurationModule: ConstraintModule<MinDurationRequest> = {
  name: 'min_duration',
  read: ({ minDuration: min }) =>
    Effect.gen(function* () {
      if (min === undefined) return undefined
      if (min < 1)
        return yield* engineError(
          'invalid_usage',
          'a duração mínima precisa ser 1 minuto ou mais',
        )
      return minDuration(min)
    }),
  label: (stored) =>
    `pelo menos ${durationText(stored['min_minutes'] as number)}`,
}

// Nota mínima [min_rating] (#648): "só coisa nota 8". Above the Catálogo's fixed floor (`[catalog]
// min_imdb_rating`), the film whose IMDb rating is below the one asked leaves, and so does a film with no rating:
// nobody can say it is above. At the floor or below it removes nothing, since every Candidate already passed it. It
// never relaxes when the list falls short.

interface MinRatingRequest {
  /** The lowest IMDb rating, from 7 to 9,5 in steps of 0,5. */
  readonly minRating?: number
}

const MIN_RATING_LOWEST = 7
const MIN_RATING_HIGHEST = 9.5
const MIN_RATING_STEP = 0.5

/** Whether `rating` is one the Restrição takes. */
export const validMinRating = (rating: number): boolean =>
  rating >= MIN_RATING_LOWEST &&
  rating <= MIN_RATING_HIGHEST &&
  Number.isInteger(rating / MIN_RATING_STEP)

/** "nota 8+ no IMDb". */
export const minRatingLabel = (rating: number): string =>
  `nota ${ratingText(rating)}+ no IMDb`

const minRating = (rating: number): Constraint => ({
  name: 'min_rating',
  toJson: () => ({ rating }),
  stored: () => ({ name: 'min_rating', rating }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.succeed(
      new Map(
        [...films.values()]
          .filter(
            (film) =>
              rating <= context.weights.catalog.min_imdb_rating ||
              (film.imdbRating !== null && film.imdbRating >= rating),
          )
          .map((film) => [film.id, pass()]),
      ),
    ),
})

const minRatingModule: ConstraintModule<MinRatingRequest> = {
  name: 'min_rating',
  read: ({ minRating: rating }) =>
    Effect.gen(function* () {
      if (rating === undefined) return undefined
      if (!validMinRating(rating))
        return yield* engineError(
          'invalid_usage',
          `a nota mínima vai de 7 a 9,5, de meio em meio ponto (veio ${ratingText(rating)})`,
        )
      return minRating(rating)
    }),
  label: (stored) => minRatingLabel(Number(stored['rating'])),
}

// Votos mínimos [min_votes] (#648): "nada obscuro demais". Above the Catálogo's fixed floor (`[catalog]
// min_votes`), the film with fewer IMDb votes than asked leaves; at the floor or below it removes nothing. It never
// relaxes when the list falls short.

interface MinVotesRequest {
  /** The fewest IMDb votes, from 1.000 to 1.000.000. */
  readonly minVotes?: number
}

const MIN_VOTES_LOWEST = 1000
const MIN_VOTES_HIGHEST = 1_000_000

const minVotes = (votes: number): Constraint => ({
  name: 'min_votes',
  toJson: () => ({ votes }),
  stored: () => ({ name: 'min_votes', votes }),
  result: () => ({}),
  evaluate: (_, films) =>
    Effect.succeed(
      new Map(
        [...films.values()]
          .filter((film) => film.votes >= votes)
          .map((film) => [film.id, pass()]),
      ),
    ),
})

const minVotesModule: ConstraintModule<MinVotesRequest> = {
  name: 'min_votes',
  read: ({ minVotes: votes }) =>
    Effect.gen(function* () {
      if (votes === undefined) return undefined
      if (
        !Number.isInteger(votes) ||
        votes < MIN_VOTES_LOWEST ||
        votes > MIN_VOTES_HIGHEST
      )
        return yield* engineError(
          'invalid_usage',
          `os votos mínimos vão de 1.000 a 1.000.000 (veio ${integerText(votes)})`,
        )
      return minVotes(votes)
    }),
  label: (stored) => `${integerText(Number(stored['votes']))}+ votos no IMDb`,
}

// Filtros de lista [list_filters] (#988, map #985): the Galeria's list filters in the Recomendação
// (`catalog/list-filters.ts`). `filters` gives the values to include (OR within a field, AND across fields) and to
// exclude (any of them takes the film out): IMDb genre, Clima, tag, country, original language, decade, streaming
// service, prize, curated list and person; with the services, the offers that count, and the Galeria's top 250 and
// "Classificação até" (#1531). Like any Restrição it never relaxes, and in a Session the version stores it: a
// refazer without `filters` keeps it (`inherit`), new filters replace it, and empty ones (`filters: {}`) drop it.
// Other filters do not replace the list: the Mantidos they break leave, as with any new Restrição, but for one that
// only TMDB credits to an excluded studio or person (#4149, #4227).
//
// The services are asked on demand, up to `[watch_providers] reach`, as in Só o que temos (#496): past it, or a
// film TMDB does not know, is out of an include and stays under an exclude. Without the TMDB key the services do
// not apply, with a warning.

interface ListFiltersRequest {
  /** The list filters; on a refazer, empty ones drop the Session's. */
  readonly filters?: ListFilters
}

const WITHOUT_KEY =
  'O filtro de streaming não vale nesta Recomendação: sem a chave do TMDB (FILMES_TMDB_CHAVE), não há como saber onde cada filme está.'

/** The films of `ids` that pass every clause. */
const passingClauses = (
  db: Connection,
  ids: ReadonlyArray<string>,
  clauses: ReadonlyArray<Clause>,
) =>
  Effect.map(
    db.all(
      `SELECT f.id FROM filmes f
       WHERE f.id IN (SELECT value FROM json_each(?))
       ${clauses.map((clause) => `AND ${clause.sql}`).join(' ')}`,
      JSON.stringify(ids),
      ...clauses.flatMap((clause) => clause.params),
    ),
    (rows) => rows.map((row) => text(row, 'id')),
  )

/** The kept films that stay although TMDB alone credits an excluded studio or
 * person on them (#4149, #4227): they came in when the filter did not count it. */
const keptPastCredits = (
  { db, kept }: ConstraintContext,
  filters: ListFilters,
  films: ReadonlyMap<string, Candidate>,
) =>
  Effect.gen(function* () {
    const { studios = [], people = [], ...others } = filters.exclude ?? {}
    const ids = [...films.keys()].filter((id) => kept?.(id))
    if (studios.length + people.length === 0 || ids.length === 0) return []
    const rest = yield* listFilterClauses(db, { ...filters, exclude: others })
    const edges = yield* listFilterClauses(
      db,
      { exclude: { studios, people } },
      { credits: false },
    )
    return yield* passingClauses(db, ids, [...rest.clauses, ...edges.clauses])
  })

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
        const passed = [
          ...(yield* passingClauses(
            context.db,
            [...films.keys()],
            lists.clauses,
          )),
          ...(yield* keptPastCredits(context, filters, films)),
        ]
        const keyless =
          (yield* Environment).sourceKeys.FILMES_TMDB_CHAVE === undefined
        if (lists.services !== null && keyless)
          yield* (yield* Run).warn(WITHOUT_KEY)
        services =
          keyless || lists.services === null
            ? null
            : yield* withAliases(lists.services)
        const verdict: Verdict = services === null ? pass() : 'pending'
        return new Map(passed.map((id) => [id, verdict]))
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

/** The list filters a version kept, without their labels. */
export const storedFilters = (stored: StoredConstraint): ListFilters => {
  const include = storedSide(stored['include'])
  const exclude = storedSide(stored['exclude'])
  const offers = stored['offerTypes']
  const number = (key: 'belowRating' | 'belowVotes') =>
    typeof stored[key] === 'number' && { [key]: stored[key] }
  const badge = (key: 'maxAgeRating' | 'aboveAgeRating') =>
    typeof stored[key] === 'string' && {
      [key]: stored[key] as ListFilters['maxAgeRating'],
    }
  return {
    ...(include !== undefined && { include }),
    ...(exclude !== undefined && { exclude }),
    ...(Array.isArray(offers) && {
      offerTypes: offers as ListFilters['offerTypes'],
    }),
    ...(stored['allTags'] === true && { allTags: true }),
    ...(stored['topRated'] === true && { topRated: true }),
    ...(stored['notTopRated'] === true && { notTopRated: true }),
    ...number('belowRating'),
    ...badge('maxAgeRating'),
    ...badge('aboveAgeRating'),
    ...number('belowVotes'),
  }
}

const storedNames = (stored: StoredConstraint) => {
  const names = stored['names']
  return typeof names === 'object' && names !== null
    ? (names as Record<string, string>)
    : {}
}

const listFiltersModule: ConstraintModule<ListFiltersRequest> = {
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

// Só anime [anime] (#3190, spec #3166, D29): only the Anime of the list's kind stays, by the definition of
// `catalog/title-kind.ts`. The list is still all films or all Séries de TV (`kind`), which are weighed apart. It
// never relaxes. In a Session the version stores it, and every refazer and edit keeps it as they keep the kind;
// only `anime: false` drops it. It is not a list filter, whose new values replace all of them.

interface AnimeRequest {
  /** Only anime; on a refazer, `false` drops the Session's. */
  readonly anime?: boolean
}

const onlyAnime: Constraint = {
  name: 'anime',
  toJson: () => ({}),
  stored: () => ({ name: 'anime' }),
  result: () => ({}),
  evaluate: (_, films) =>
    Effect.succeed(
      new Map(
        [...films.values()]
          .filter((film) => film.anime)
          .map((film) => [film.id, pass()]),
      ),
    ),
}

const animeModule: ConstraintModule<AnimeRequest> = {
  name: 'anime',
  read: ({ anime }) => Effect.succeed(anime ? onlyAnime : undefined),
  label: () => 'só anime',
  inherit: (request, stored) =>
    request.anime !== undefined || stored === undefined
      ? request
      : { ...request, anime: true },
}

// Só filmes que ninguém viu [unseen]: the film some Presente has seen is out (`restricoes/sem_ja_visto.py`). On by
// default in every Sessão and Prateleira (#996): a Sessão's request without `unseen` gets it, and only `unseen:
// false` turns it off, and then a seen film competes with no penalty, since a Já visto weighs nothing (#996). A
// film the Presente would rewatch stays (#401).
//
// The default is not stored, as the Série na ordem's (#165): a version stores `{name: unseen, off: true}` when it
// is off, and a refazer keeps that. A Session stored before #996 with `{name: unseen}` reads as on. Outside a
// Session (`recommend` alone, the `evaluate`) nothing turns it on.

interface UnseenRequest {
  /** "Só filmes que ninguém viu": `false` turns the Sessão's default off. */
  readonly unseen?: boolean
}

/** Whether a stored `unseen` is the one turned off. */
export const unseenOff = (stored: StoredConstraint | undefined): boolean =>
  (stored as (StoredConstraint & { off?: unknown }) | undefined)?.off === true

const on: Constraint = {
  name: 'unseen',
  toJson: () => ({}),
  stored: () => ({ name: 'unseen' }),
  unstored: true,
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const rows = yield* context.db.all(
        `SELECT filme_id FROM ${SEEN_AGAINST} WHERE pessoa IN (${context.attendees.map(() => '?').join(', ')}) ORDER BY filme_id`,
        ...context.attendees,
      )
      const seen = new Set(rows.map((row) => text(row, 'filme_id')))
      return new Map(
        [...films.keys()]
          .filter((id) => !seen.has(id))
          .map((id) => [id, pass()]),
      )
    }),
}

/** Turned off: every film passes, and the version stores that it is off. */
const off: Constraint = {
  name: 'unseen',
  toJson: () => ({ off: true }),
  stored: () => ({ name: 'unseen', off: true }),
  result: () => ({}),
  evaluate: (_context, films) =>
    Effect.succeed(new Map([...films.keys()].map((id) => [id, pass()]))),
}

export const unseenModule: ConstraintModule<UnseenRequest> = {
  name: 'unseen',
  read: (request) =>
    Effect.succeed(
      request.unseen === true ? on : request.unseen === false ? off : undefined,
    ),
  label: (stored) => (unseenOff(stored) ? 'já vistos também' : 'ninguém viu'),
  inherit: (request, stored) =>
    request.unseen !== undefined
      ? request
      : { ...request, unseen: !unseenOff(stored) },
}

// Só das listas [watchlist_only]: "das nossas listas", "da watchlist" (#504). Only the film on some Presente's
// current Watchlist stays: the list of her latest import that has one, less the films she has seen, as the
// Watchlist signal reads it. A film she saw stays while it is on another Presente's list. In a Session of a Casa, a
// film on the Lista da Casa (#502) stays too. The card already says whose list it is on (the Watchlist Evidence),
// so the Restrição adds no line. Stored in the version and brought back by a redo; it never relaxes.

interface WatchlistOnlyRequest {
  /** Only films on some Presente's watchlist. */
  readonly watchlistOnly?: boolean
}

const watchlistOnly: Constraint = {
  name: 'watchlist_only',
  toJson: () => ({}),
  stored: () => ({ name: 'watchlist_only' }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const rows = yield* context.db.all(
        `SELECT DISTINCT w.filme_id ${WANTED} AND w.pessoa IN (${context.attendees.map(() => '?').join(', ')})`,
        ...context.attendees,
      )
      const wanted = new Set([
        ...rows.map((row) => text(row, 'filme_id')),
        ...(context.householdFilms ?? []),
      ])
      return new Map(
        [...films.keys()]
          .filter((id) => wanted.has(id))
          .map((id) => [id, pass()]),
      )
    }),
}

export const watchlistOnlyModule: ConstraintModule<WatchlistOnlyRequest> = {
  name: 'watchlist_only',
  read: (request) =>
    Effect.succeed(request.watchlistOnly ? watchlistOnly : undefined),
  label: () => 'só das listas',
}

// Só o que temos [only_ours] (#496): only a film the group can watch on one of its services stays. A film passes
// when TMDB's Brazilian offers (`results.BR`, JustWatch's data) have one of the services as a subscription
// (`flatrate`), free or with ads; rent and buy do not count. A film TMDB does not know, one with no Brazilian offer
// and one past the Restrição's own reach (`[watch_providers] reach`, wider than `on_demand_reach`: the answers are
// cheap and cached) cannot be confirmed and are out. Without the TMDB key the Restrição does not apply, with a
// warning. A refazer keeps the services the version stored (`inherit`) unless it names others; `services: []` turns
// it off. With no `services` ("só o que temos" read with no Casa yet), the caller has the Casa's to put in: alone,
// it asks for nothing new. It never relaxes.
//
// With a Casa (`household`, #656), a film in its Coleção passes too, with the line "na coleção da Casa" and no TMDB
// asked; with no services, only the Coleção stays, and the TMDB key is not needed. A Session from a Casa fills it
// in (`sessions/household-collection.ts`).

interface OnlyOursRequest {
  /** The services (TMDB provider ids) the group has; empty turns off the
   * one a refazer would bring, and none left out means "the Casa's", for
   * the caller to fill in. */
  readonly onlyOurs?: {
    readonly services?: ReadonlyArray<number>
    /** The Casa (slug) whose Coleção counts too (#656). */
    readonly household?: string
  }
}

/** The Cartaz's top and the Leitura do pedido say this. */
export const ONLY_OURS_LABEL = 'só no que vocês têm'

const ViewingWITHOUT_KEY =
  'Só o que temos não vale nesta Recomendação: sem a chave do TMDB (FILMES_TMDB_CHAVE), não há como saber onde cada filme está.'

/** Whether one of `services` offers the film to watch without paying for
 * it alone: by subscription, free or with ads. */
const onOurs = (
  offers: WatchProviders | null,
  services: ReadonlySet<number>,
): boolean =>
  offers !== null &&
  [...offers.flatrate, ...offers.free, ...offers.ads].some((offer) =>
    services.has(offer.id),
  )

/** The line of a film the Casa owns (#656): no Fato, no utility. The
 * Session keeps it with the film for the Cartaz (`sessions/open.ts`). */
export const IN_COLLECTION = 'na coleção da Casa'

const inCollection = (filmId: string) =>
  makeEvidence({
    person: null,
    filmId,
    text: IN_COLLECTION,
    source: null,
    date: null,
    strength: guessStrength(),
    kind: 'guess',
    factId: null,
    base: 0,
    countsAsFact: false,
  })

const onlyOurs = (
  services: ReadonlyArray<number>,
  household: string | undefined,
): Constraint => {
  let ours: ReadonlySet<number> = new Set(services)
  const asked = {
    services: [...services],
    ...(household !== undefined && { household }),
  }
  return {
    name: 'only_ours',
    toJson: () => asked,
    stored: () => ({ name: 'only_ours', ...asked }),
    result: () => ({}),
    reach: (weights) => weights.watch_providers.reach,
    evaluate: (_, films) =>
      Effect.gen(function* () {
        const { shown } = yield* otherReleases
        const owned = new Set(
          household === undefined
            ? []
            : (yield* readCollection(household)).map((f) => shown(f.film)),
        )
        const { sourceKeys } = yield* Environment
        const keyless = sourceKeys.FILMES_TMDB_CHAVE === undefined
        if (keyless && services.length > 0)
          yield* (yield* Run).warn(ViewingWITHOUT_KEY)
        if (!keyless && services.length > 0) {
          // A service under another TMDB id is the same service (#1186).
          const known = yield* (yield* Tmdb).streamingServices
          if (known !== null) ours = sameServiceIds(known, new Set(services))
        }
        const rest: Verdict =
          services.length === 0 ? drop() : keyless ? pass() : 'pending'
        return new Map(
          [...films.keys()].map((id) => [
            id,
            owned.has(id) ? pass([inCollection(id)]) : rest,
          ]),
        )
      }),
    resolve: (_, film, consult) =>
      Effect.gen(function* () {
        if (!consult) return drop()
        const offers = yield* (yield* Tmdb).watchProviders(film.id)
        return onOurs(offers, ours) ? pass() : drop()
      }),
  }
}

const storedServices = (stored: StoredConstraint): number[] => {
  const services = stored['services']
  return Array.isArray(services) ? services.map(Number) : []
}

const storedHousehold = (stored: StoredConstraint) => {
  const household = stored['household']
  return typeof household === 'string' && household !== '' ? { household } : {}
}

const onlyOursModule: ConstraintModule<OnlyOursRequest> = {
  name: 'only_ours',
  read: ({ onlyOurs: asked }) =>
    Effect.gen(function* () {
      const services = asked?.services ?? []
      const household = asked?.household
      if (services.length === 0 && household === undefined) return undefined
      if (
        household !== undefined &&
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(household)
      )
        return yield* engineError(
          'invalid_usage',
          'onlyOurs: household é o slug de uma Casa',
        )
      if (!services.every((id) => Number.isSafeInteger(id) && id > 0))
        return yield* engineError(
          'invalid_usage',
          'onlyOurs: cada serviço é o id de um provedor do TMDB',
        )
      return onlyOurs([...new Set(services)], household)
    }),
  label: () => ONLY_OURS_LABEL,
  inherit: (request, stored) =>
    request.onlyOurs?.services !== undefined || stored === undefined
      ? request
      : {
          ...request,
          onlyOurs: {
            services: storedServices(stored),
            ...storedHousehold(stored),
          },
        },
}

// Fora da Sessão [out_of_session]: on a refazer of an open Session (`session`), the film the Dono swapped in some
// version of it and the one some Presente marked Já vi in it are out (`restricoes/fora_da_sessao.py`, #66, the
// Dono's decision of 2026-11-24, which drops #57's no repeat).
//
// It turns on by itself with `session`, with or without `keep` or `swap`. The rest of what the Session already
// showed may come back. A kept film (`keep`, #59) that was on the current screen does not leave through here: the
// Dono asked for it to stay. Other Sessions do not count, and a Já visto from outside the Session only weighs
// against.
//
// - Swapped: each version's `swapped`. `cartaz responder` writes the
//   Cartaz's Trocar there; the refazer writes, in the version that leaves,
//   the films of `swap` (the chat's "outras opções") and, with `keep`, what
//   did not stay of its screen (the Dono chose what stayed; he swapped the
//   rest), even when no kept film survives. A refazer with neither `keep`
//   nor `swap` swaps nothing. An old version, from before the refazer wrote
//   `swapped`, counts by its `dropped` with cause `swapped` when it had kept
//   films.
// - Já vi: the film a version showed and that a Presente of the Session, of
//   now or of some version, has seen since that version's date (the
//   Cartaz's Já vi, or a Já visto recorded during the Session), and the
//   film a Presente gave a Vi e gostei / Vi e não gostei on the swipe,
//   even while it waits for the Dono's yes (#378). A Já vi, mas reveria
//   is no Já vi here: the film stays (#401).

interface OutOfSessionRequest {
  /** The Session being redone (`--sessao`). */
  readonly session?: string | null
  /** `--manter`: the previous version's films that stay at their number;
   * an item may hold several separated by commas. */
  readonly keep?: ReadonlyArray<string>
  /** `--trocar`: films recorded as swapped before the refazer (the chat's
   * "outras opções"); an item may hold several separated by commas. */
  readonly swap?: ReadonlyArray<string>
}

/** The ids of `--manter`/`--trocar`, in order, commas accepted, no
 * repeats (`_ids`). */
export const requestIds = (
  items: ReadonlyArray<string> | undefined,
): string[] => [
  ...new Set(
    (items ?? [])
      .flatMap((item) => item.split(','))
      .map(pyStrip)
      .filter((id) => id !== ''),
  ),
]

const idsOf = (value: YamlValue | undefined): string[] =>
  pyTruthy(value) && isSequence(value) ? value.map((id) => pyStrValue(id)) : []

/** What the Dono swapped in the current version: the Cartaz's Trocar,
 * `swap` and, with `keep`, what does not stay of its screen. The refazer
 * writes this in the version that leaves (`trocados_agora`). */
export const swappedNow = (
  version: YamlMapping,
  keep: ReadonlyArray<string>,
  swap: ReadonlyArray<string>,
): Set<string> => {
  const now = new Set([...idsOf(version.get('swapped')), ...swap])
  if (keep.length > 0)
    for (const film of shownFilms(version))
      if (!keep.includes(film.id)) now.add(film.id)
  return now
}

/** Every version's swapped films (`_trocados`). */
const swappedIn = (versions: ReadonlyArray<YamlMapping>): Set<string> => {
  const swapped = new Set<string>()
  for (const version of versions) {
    for (const id of idsOf(version.get('swapped'))) swapped.add(id)
    // A version from before the refazer wrote `swapped`.
    if (pyTruthy(version.get('kept'))) {
      const dropped = version.get('dropped')
      if (pyTruthy(dropped) && isSequence(dropped))
        for (const item of dropped)
          if (isMapping(item) && item.get('cause') === 'swapped')
            swapped.add(pyStrValue(item.get('id') ?? null))
    }
  }
  return swapped
}

/** The film the Session showed and some Presente of it, of now or of some
 * version, has seen since the version that showed it (`_vistos`). */
const seenIn = (
  db: Connection,
  versions: ReadonlyArray<YamlMapping>,
  now: ReadonlyArray<string>,
): Effect.Effect<Set<string>, SqliteError> =>
  Effect.gen(function* () {
    const seen = new Set<string>()
    const everyone = new Set(now)
    for (const version of versions) {
      const attendees = yamlToJson(version.get('attendees') ?? null)
      if (Array.isArray(attendees))
        for (const p of attendees) everyone.add(String(p))
    }
    const people = [...everyone].sort()
    for (const version of versions) {
      const shown = shownFilms(version).map((f) => f.id)
      if (shown.length === 0) continue
      const rows = yield* db.all(
        `SELECT DISTINCT filme_id FROM ${SEEN_AGAINST} WHERE data >= ? ` +
          `AND filme_id IN (${shown.map(() => '?').join(', ')}) AND pessoa IN (${people.map(() => '?').join(', ')}) ` +
          'ORDER BY filme_id',
        pyStrValue(version.get('date') ?? null),
        ...shown,
        ...people,
      )
      for (const row of rows) seen.add(text(row, 'filme_id'))
    }
    return seen
  })

const outOfSession = (
  session: string,
  keep: ReadonlyArray<string>,
  swap: ReadonlyArray<string>,
): Constraint => ({
  name: 'out_of_session',
  toJson: () => ({}),
  stored: () => ({ name: 'out_of_session' }),
  result: (drops) => ({
    swapped: drops.get('swapped') ?? 0,
    seen: drops.get('seen') ?? 0,
  }),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const { frontmatter } = yield* readSession(session)
      const front = shownFront(context.db.releases(), frontmatter)
      const earlier = front.get('versions')
      const versions = [
        ...(pyTruthy(earlier) && isSequence(earlier)
          ? earlier.filter(isMapping)
          : []),
        currentVersion(front),
      ]
      const current = versions.at(-1) ?? currentVersion(front)
      const onScreen = new Set(shownFilms(current).map((f) => f.id))
      const kept = new Set(keep.filter((id) => onScreen.has(id)))
      const swapped = swappedIn(versions)
      for (const id of swappedNow(current, keep, swap)) swapped.add(id)
      const seen = yield* seenIn(context.db, versions, context.attendees)
      for (const id of gesturedFilms(front).keys()) seen.add(id)
      return new Map(
        [...films.keys()].map((id): [string, Verdict] => [
          id,
          kept.has(id)
            ? pass()
            : seen.has(id)
              ? drop('seen')
              : swapped.has(id)
                ? drop('swapped')
                : pass(),
        ]),
      )
    }),
})

const outOfSessionModule: ConstraintModule<OutOfSessionRequest> = {
  name: 'out_of_session',
  read: (request) =>
    Effect.gen(function* () {
      const swap = requestIds(request.swap)
      if (swap.length > 0 && !request.session)
        return yield* engineError(
          'invalid_usage',
          '--trocar só vale com --sessao: são filmes que a Sessão mostrou',
        )
      return request.session
        ? outOfSession(request.session, requestIds(request.keep), swap)
        : undefined
    }),
  label: () => 'nada trocado nem já visto nesta Sessão',
}

// Nada lento [no_slow]: only when the Dono asks, the slow-paced film is out (`restricoes/sem_lento.py`, #57). The
// list is the `slow` group of `tag_vetoes.toml`, with the `[tag_vetoes]` minimums: relevance in the Tag Genome or
// users in MovieLens' tags.csv. The same group is a Veto target.

interface NoSlowRequest {
  /** `--sem-lento`. */
  readonly noSlow?: boolean
}

/** The Restrição `name` that takes out the films the tag group `group` of
 * `tag_vetoes.toml` marks, in any genre (also Nada violento's, #539). */
const tagGroupConstraint = (
  name: ConstraintName,
  group: string,
): Constraint => ({
  name,
  byTag: true,
  toJson: () => ({}),
  stored: () => ({ name }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const marked = yield* taggedByGroup(context.db, group, context.weights)
      return new Map(
        [...films.keys()].map((id) => {
          const tag = marked.get(id)
          return [id, tag === undefined ? pass() : tagDrop(tag)]
        }),
      )
    }),
})

const noSlow = tagGroupConstraint('no_slow', 'slow')

export const noSlowModule: ConstraintModule<NoSlowRequest> = {
  name: 'no_slow',
  read: (request) => Effect.succeed(request.noSlow ? noSlow : undefined),
  label: () => 'nada lento',
}

// Nada violento [no_violence]: only when the Dono asks, the violent film is out (#539). The list is the `violent`
// group of `tag_vetoes.toml`, with the `[tag_vetoes]` minimums, as Nada lento's. The same group is a Veto target.

interface NoViolenceRequest {
  /** "nada violento", "sem tiroteio". */
  readonly noViolence?: boolean
}

const noViolence = tagGroupConstraint('no_violence', 'violent')

export const noViolenceModule: ConstraintModule<NoViolenceRequest> = {
  name: 'no_violence',
  read: (request) =>
    Effect.succeed(request.noViolence ? noViolence : undefined),
  label: () => 'nada violento',
}

// Nada triste [no_sad]: only when the Dono asks, the sad or heavy-themed film is out
// (`restricoes/sem_tristeza.py`). Two signals, with the lists in `sadness.toml` and the minimums in `[no_sad]` of
// `weights.toml`:
//
// - sad: a sadness tag ("sad", "bleak"...) in MovieLens' tags.csv or in the
//   Tag Genome;
// - heavy theme: a heavy-theme tag ("massacre", "suicide"...) in the same two
//   tables, or a Wikidata item (Holocaust, suicide...) as `tema` or
//   `baseado_em`.
//
// A film with no signal passes. A missing tag does not prove the film is light, so the line of a film that passes
// is a guess.

interface NoSadRequest {
  /** `--sem-tristeza`. */
  readonly noSad?: boolean
}

/** In this order: a film with both signals counts in the first. */
const SIGNALS = ['sad', 'heavy_theme'] as const
type SadSignal = (typeof SIGNALS)[number]

const SignalList = Schema.Struct({
  tags: Schema.optionalKey(Schema.Array(Schema.String)),
  wikidata: Schema.optionalKey(Schema.Array(Schema.String)),
})
const SadnessToml = Schema.Struct({
  sad: SignalList,
  heavy_theme: SignalList,
})

const MIN_USERS: Record<SadSignal, keyof Weights['no_sad']> = {
  sad: 'min_users_sad',
  heavy_theme: 'min_users_heavy_theme',
}

const marks = (items: ReadonlyArray<unknown>) => items.map(() => '?').join(',')

/** The films one signal marks, each with the tag (or the Wikidata
 * item's label) that marks it, in Python's query order. These stay
 * catalog-wide: the tag and entity indexes keep them to a few thousand rows,
 * and filtering them to a 14k-id `json_each` cost more than it saved
 * (#129). */
const marked = (
  db: Connection,
  list: typeof SignalList.Type,
  minimums: Weights['no_sad'],
  signal: SadSignal,
): Effect.Effect<Array<readonly [string, string]>, SqliteError> => {
  const tags = (list.tags ?? []).map((tag) => tag.toLowerCase())
  const items = list.wikidata ?? []
  const queries: Array<[string, SQLInputValue[]]> = [
    [
      `SELECT filme_id, tag FROM tags_movielens WHERE tag IN (${marks(tags)}) AND usuarios >= ?
         ORDER BY usuarios DESC, tag`,
      [...tags, minimums[MIN_USERS[signal]]],
    ],
    [
      `SELECT filme_id, tag FROM genoma WHERE tag IN (${marks(tags)}) AND relevancia >= ?
         ORDER BY relevancia DESC, tag`,
      [...tags, minimums.min_relevance],
    ],
  ]
  if (items.length > 0)
    queries.push([
      `SELECT a.filme_id, coalesce(e.rotulo, a.entidade_id) AS tag
         FROM arestas a LEFT JOIN entidades e ON e.id = a.entidade_id
         WHERE a.predicado IN ('tema', 'baseado_em')
         AND a.entidade_id IN (${marks(items)})
         ORDER BY tag`,
      [...items],
    ])
  return Effect.forEach(queries, ([sql, params]) =>
    db.all(sql, ...params),
  ).pipe(
    Effect.map((results) =>
      results
        .flat()
        .map((row) => [text(row, 'filme_id'), text(row, 'tag')] as const),
    ),
  )
}

const passes = (filmId: string, hasTags: boolean) =>
  pass([
    makeEvidence({
      person: null,
      filmId,
      text: hasTags
        ? 'nada triste: nenhuma tag de tristeza ou de tema pesado no MovieLens, nenhum tema pesado no Wikidata'
        : 'nada triste: o filme não tem tags no MovieLens, e o Wikidata não dá tema pesado',
      source: null,
      date: null,
      strength: guessStrength(),
      kind: 'guess',
      factId: null,
      base: 0,
    }),
  ])

const noSad: Constraint = {
  name: 'no_sad',
  byTag: true,
  toJson: () => ({}),
  stored: () => ({ name: 'no_sad' }),
  /** The films removed by signal. */
  result: (drops) => ({
    bySignal: Object.fromEntries(
      SIGNALS.map((signal) => [signal, drops.get(signal) ?? 0]),
    ),
  }),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const lists = yield* (yield* Environment).readConfig(
        'sadness',
        SadnessToml,
      )
      const found = new Map<string, readonly [SadSignal, string]>()
      for (const signal of SIGNALS)
        for (const [filmId, tag] of yield* marked(
          context.db,
          lists[signal],
          context.weights.no_sad,
          signal,
        ))
          if (films.has(filmId) && !found.has(filmId))
            found.set(filmId, [signal, tag])
      // Whether the film has any tag: two lookups on the `(filme_id, tag)`
      // index per film, instead of the catalog-wide UNION.
      const tagged = yield* context.db.all(
        `SELECT value AS filme_id FROM json_each(?)
           WHERE EXISTS (SELECT 1 FROM tags_movielens WHERE filme_id = value)
              OR EXISTS (SELECT 1 FROM genoma WHERE filme_id = value)`,
        filmsJson(films),
      )
      const withTags = new Set(tagged.map((row) => text(row, 'filme_id')))
      return new Map<string, Verdict>(
        [...films.keys()].map((filmId) => {
          const signal = found.get(filmId)
          return [
            filmId,
            signal === undefined
              ? passes(filmId, withTags.has(filmId))
              : tagDrop(signal[1], signal[0]),
          ]
        }),
      )
    }),
}

export const noSadModule: ConstraintModule<NoSadRequest> = {
  name: 'no_sad',
  read: (request) => Effect.succeed(request.noSad ? noSad : undefined),
  label: () => 'nada triste',
}

// Parecido [similar]: only the films most similar to one or more references pass (`restricoes/parecido.py`, #67).
//
// The similarity of each pair comes from `similarity.ts`; with several references it is the mean over them (a
// reference the film has nothing in common with counts 0). Among the films that pass the other Restrições, the IMDb
// minimum and the Vetos, only the `[similar] candidates` most similar pass. A reference never comes in. The Regra
// orders the matches, with the Parecença's bonus.
//
// Each film that passes carries, per reference it has something in common with, the line "parecido com X: tags em
// comum; vizinho do MovieLens; mesmo diretor", cited from what comes first (the Wikidata edge when it is only the
// director). The country in common comes last, and counts in the order beside the similarity (#3824,
// `shared-countries.ts`). The line is no Fato: it adds to nobody's utility, and a film with only it is still "só palpites". The
// line of the closest reference adds `[similar] order_weight` × that Parecença to the Regra's score, as the Clima's
// does (#534), so the similarity orders too.
//
// A film passes only if it shares an IMDb genre with some reference it has something in common with (#534); a film
// or reference with no IMDb genre is not held back by that. If fewer pass than asked, the list comes out shorter,
// with a warning; the Session's Recomendação relaxes it instead (#358): the films that are not similar fill the
// places after the similar ones. Nothing is written to any Pessoa.
//
// In a Session (#68), the references are stored in the version's `context.constraints`, and a refazer without
// `similar` keeps them (`inherit`); other references replace them, and `noSimilar` drops the filter. New references
// on an open Session replace the whole list (`replacesList`): `--manter` is ignored, and whoever leaves leaves
// through it.

interface SimilarRequest {
  /** `--parecido`: IMDb ids; an item may hold several separated by
   * commas. */
  readonly similar?: ReadonlyArray<string>
  /** `--sem-parecido`: on a refazer, drops the filter the Session had. */
  readonly noSimilar?: boolean
  /** The Session being redone (`--sessao`); `noSimilar` holds only with
   * it. */
  readonly session?: string | null
}

const storedFilms = (stored: StoredConstraint | undefined): string[] => {
  const films = stored?.['films']
  return Array.isArray(films) ? films.map(String) : []
}

/** The text and citation of the line for one reference (`_linhas`). */
const line = (
  reference: Row,
  referenceId: string,
  filmId: string,
  pair: Pair,
  country: SharedCountry | undefined,
  base: number,
  keywordLabel: (keyword: string) => string | undefined,
): Evidence => {
  const themes = mainThemes(pair, keywordLabel)
  const parts: string[] = []
  if (themes.length > 0) parts.push(themes.map(([tag]) => tag).join(', '))
  if (pair.neighbor) {
    const { base, both } = pair.neighbor
    parts.push(neighborhoodText(base, both))
  }
  if (pair.tmdbRecommendation) parts.push('recomendado pelo TMDB')
  if (pair.director) parts.push('mesmo diretor')
  if (country) parts.push(`mesmo país: ${country.name}`)
  const cited = themes[0]?.[1] ??
    pair.neighbor ??
    pair.tmdbRecommendation ??
    pair.director ??
    country ?? {
      source: 'IMDb',
      date: textOrNull(reference, 'data_imdb'),
    }
  const title = text(reference, 'exibido')
  return makeEvidence({
    person: null,
    filmId,
    text: `parecido com ${title}${parts.length > 0 ? `: ${parts.join('; ')}` : ''}`,
    source: cited.source,
    date: cited.date,
    strength: similarStrength(),
    kind: 'review',
    factId: factId('parecido', referenceId, filmId),
    base,
    countsAsFact: false,
  })
}

/** Each reference's row, in the order asked; fails on one outside the
 * Catálogo. */
const readReferences = (db: Connection, films: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const references = new Map<string, Row>()
    for (const id of films) {
      const row = yield* db.get(
        `SELECT *, ${displayTitleSql('filmes')} AS exibido FROM filmes WHERE id = ?`,
        id,
      )
      if (row === undefined)
        return yield* engineError(
          'invalid_usage',
          `--parecido ${id}: filme fora do Catálogo`,
        )
      references.set(id, row)
    }
    return references
  })

/** Whether the pair shares an IMDb genre (#534); a pair where one side
 * has no IMDb genre has no `genre` source and is not held back. */
const sharesGenre = (pair: Pair): boolean =>
  (pair.sources.get('genre') ?? 1) > 0

/** The pairs and the order by mean similarity among the remaining Candidates,
 * with `country_weight` × what each pair shares in its countries on top
 * (#3824); a title's page shows the same films (`similar-titles.ts`). */
export const similarOrder = (
  db: Connection,
  films: Iterable<string>,
  {
    similar: config,
    model_tags: model,
  }: Pick<Weights, 'similar' | 'model_tags'>,
  alive: ReadonlyMap<string, Candidate>,
) =>
  Effect.gen(function* () {
    const references = new Set(films)
    const pairs = new Map<string, Map<string, Pair>>()
    for (const id of references)
      pairs.set(id, yield* measure(db, id, config, model, alive.keys()))
    const sharing = new Set(
      [...pairs.values()].flatMap((ofReference) =>
        [...ofReference]
          .filter(([, pair]) => sharesGenre(pair))
          .map(([id]) => id),
      ),
    )
    const countries = yield* sharedCountries(db, references, sharing)
    const values = new Map<string, number>()
    for (const [reference, ofReference] of pairs)
      for (const [filmId, pair] of ofReference)
        if (!references.has(filmId) && sharing.has(filmId)) {
          const country = countries.get(reference)?.get(filmId)?.value ?? 0
          values.set(
            filmId,
            (values.get(filmId) ?? 0) +
              (pairValue(pair, config.weight) +
                config.country_weight * country) /
                references.size,
          )
        }
    const key = (id: string) => [
      -(values.get(id) ?? 0),
      -(alive.get(id)?.votes ?? 0),
      id,
    ]
    const ordered = [...values.keys()].sort((a, b) =>
      compareTuple(key(a), key(b)),
    )
    return { pairs, countries, ordered }
  })

/** A film's lines, one per reference it is close to; the closest
 * reference's line carries the order bonus (#534): its contribution is
 * `order_weight` × that Parecença. */
const verdictOf = (
  filmId: string,
  references: ReadonlyMap<string, Row>,
  {
    pairs,
    countries,
  }: Pick<
    Effect.Success<ReturnType<typeof similarOrder>>,
    'pairs' | 'countries'
  >,
  weights: Weights,
  keywordLabel: (keyword: string) => string | undefined,
): Pass => {
  const ofFilm = [...references].flatMap(([referenceId, reference]) => {
    const pair = pairs.get(referenceId)?.get(filmId)
    return pair ? [{ referenceId, reference, pair }] : []
  })
  const value = ({ pair }: { pair: Pair }) =>
    pairValue(pair, weights.similar.weight)
  const closest = ofFilm.reduce((a, b) => (value(b) > value(a) ? b : a))
  const bonus = (similar: Pair) =>
    similar === closest.pair
      ? (weights.similar.order_weight * value(closest)) /
        weights.strength.multiplier[similarStrength()]
      : 0
  return pass(
    ofFilm.map(({ referenceId, reference, pair }) =>
      line(
        reference,
        referenceId,
        filmId,
        pair,
        countries.get(referenceId)?.get(filmId),
        bonus(pair),
        keywordLabel,
      ),
    ),
  )
}

const similar = (films: ReadonlyArray<string>): Constraint => {
  // The titles are known once `evaluate` has read the references, as in
  // Python, where `avaliar` fills `self.titulos`.
  let titles: string[] = []
  return {
    name: 'similar',
    toJson: () => ({ films: [...films], titles: [...titles] }),
    stored: () => ({ name: 'similar', films: [...films], titles: [...titles] }),
    result: () => ({}),
    candidateLimit: (weights) => weights.similar.candidates,
    relaxes: (film) => !films.includes(film.id),
    relaxedText: () => 'que não são parecidos',
    replacesList: (stored) => {
      const before = new Set(storedFilms(stored))
      return films.length !== before.size || films.some((id) => !before.has(id))
    },
    evaluate: (context, alive) =>
      Effect.gen(function* () {
        const { db } = context
        const references = yield* readReferences(db, films)
        titles = [...references.values()].map((row) => text(row, 'exibido'))
        const { ordered, ...compared } = yield* similarOrder(
          db,
          references.keys(),
          context.weights,
          alive,
        )
        const { weights } = context
        const keywordLabel = yield* keywordLabels
        const verdicts = new Map<string, Pass>()
        for (const filmId of ordered)
          verdicts.set(
            filmId,
            verdictOf(filmId, references, compared, weights, keywordLabel),
          )
        return verdicts
      }),
    listWarning: (found, count) => {
      if (found >= count) return null
      if (found === 1)
        return `só 1 parecido com ${listText(titles)} passou nas Restrições`
      return `só ${found} parecidos com ${listText(titles)} passaram nas Restrições`
    },
  }
}

/** The Parecido's warning of a short list: the Session's Falta says it. */
export const isShortSimilarWarning = (warning: string): boolean =>
  /^só \d+ parecidos? com .+ passa(?:ram|ou) nas Restrições$/.test(warning)

export const similarModule: ConstraintModule<SimilarRequest> = {
  name: 'similar',
  read: (request) =>
    Effect.gen(function* () {
      if (request.noSimilar) {
        if (!request.session)
          return yield* engineError(
            'invalid_usage',
            '--sem-parecido só vale com --sessao: tira o parecido que a Sessão trazia',
          )
        if (request.similar?.length)
          return yield* engineError(
            'invalid_usage',
            '--parecido e --sem-parecido juntos: escolha um',
          )
        return undefined
      }
      const ids = (request.similar ?? [])
        .flatMap((item) => item.split(','))
        .map(pyStrip)
        .filter((id) => id !== '')
      return ids.length > 0 ? similar([...new Set(ids)]) : undefined
    }),
  label: (stored) => {
    const titles = stored['titles']
    const names =
      Array.isArray(titles) && titles.length > 0
        ? titles.map(String)
        : storedFilms(stored)
    return `parecidos com ${listText(names)}`
  },
  inherit: (request, stored) => {
    if (!stored || request.similar?.length || request.noSimilar) return request
    const films = storedFilms(stored)
    return films.length > 0
      ? { ...request, similar: films }
      : { ...request, similar: undefined }
  },
}

// Gatilho [trigger]: the Dono asks to avoid a Does the Dog Die topic ("a dog dies") (`restricoes/gatilho.py`).
//
// The film is out when the topic has 3 or more votes and more yes than no. With no data (the site does not know the
// film, has no such topic, the key is missing, or the film is past the top `on_demand_reach` and was not asked),
// the film stays, with a warning line. Does the Dog Die's text is quoted as it came, never paraphrased.

interface TriggerRequest {
  /** `--gatilho`, repeatable: Does the Dog Die topics to avoid. */
  readonly triggers?: ReadonlyArray<string>
}

const noInformation = (filmId: string, topic: string): Evidence =>
  makeEvidence({
    person: null,
    filmId,
    text: `sem informação do ${DDD_NAME} sobre "${topic}"`,
    source: null,
    date: null,
    strength: guessStrength(),
    kind: 'guess',
    factId: null,
    base: 0,
  })

const trigger = (themes: ReadonlyArray<string>): Constraint => ({
  name: 'trigger',
  toJson: () => ({ themes: [...themes] }),
  stored: () => ({ name: 'trigger', themes: [...themes] }),
  result: () => ({}),
  evaluate: (_, films) =>
    Effect.succeed(
      new Map<string, Verdict>([...films.keys()].map((id) => [id, 'pending'])),
    ),
  resolve: (_, film, consult) =>
    Effect.gen(function* () {
      const topics = consult
        ? yield* (yield* DoesTheDogDie).topics(film.id)
        : undefined
      const lines: Evidence[] = []
      for (const asked of themes) {
        const topic = topics ? findTopic(topics, asked) : undefined
        if (topics === undefined || topic === undefined)
          lines.push(noInformation(film.id, asked))
        else if (topicState(topic) === 'yes') return drop()
        else
          lines.push(
            requestLine(
              film.id,
              `${DDD_NAME}, "${topic.name}": ${topic.yes} sim, ${topic.no} não. ${DDD_ATTRIBUTION}`,
              DDD_NAME,
              topics.date,
              topics.factId,
            ),
          )
      }
      return pass(lines)
    }),
})

const triggerModule: ConstraintModule<TriggerRequest> = {
  name: 'trigger',
  read: ({ triggers }) =>
    Effect.gen(function* () {
      if (!triggers || triggers.length === 0) return undefined
      const themes = [...new Set(triggers.map((t) => pyStrip(t)))]
      if (!themes.every((t) => t !== ''))
        return yield* engineError('invalid_usage', '--gatilho vazio')
      return trigger(themes)
    }),
  label: (stored) => {
    const themes = stored['themes']
    return `sem ${(Array.isArray(themes) ? themes : []).map((t) => `“${String(t)}”`).join(', ')}`
  },
}

// The Restrições' files and what holds over all of them (`restricoes/__init__.py` `ler`, `rotulo`, `herdar`,
// `trocam_a_lista`).
//
// Register each domain's request fields in `ConstraintRequest` and its modules in `CONSTRAINT_MODULES`. Preserve
// the order of validation errors.

/** What a request can ask of the Restrições: each file's part. */
export type ConstraintRequest = YearRequest &
  ChildRequest &
  DurationRequest &
  OutOfSessionRequest &
  TriggerRequest &
  LanguageRequest &
  SimilarRequest &
  UnseenRequest &
  NoSlowRequest &
  NoViolenceRequest &
  NoSadRequest &
  NoMoodRequest &
  OnlyMoodRequest &
  SeriesOrderRequest &
  TagRequest &
  OnlyTagRequest &
  MinRatingRequest &
  MinVotesRequest &
  WithPersonRequest &
  OnlyOursRequest &
  WatchlistOnlyRequest &
  MinDurationRequest &
  ListFiltersRequest &
  AnimeRequest &
  ExceptionsRequest

/** The Restrições ported so far, in `CONSTRAINT_ORDER`. */
export const CONSTRAINT_MODULES: ReadonlyArray<
  ConstraintModule<ConstraintRequest>
> = [
  yearModule,
  childModule,
  durationModule,
  outOfSessionModule,
  triggerModule,
  languageModule,
  similarModule,
  unseenModule,
  noSlowModule,
  noSadModule,
  noMoodModule,
  onlyMoodModule,
  seriesOrderModule,
  tagModule,
  onlyTagModule,
  minRatingModule,
  minVotesModule,
  withPersonModule,
  onlyOursModule,
  watchlistOnlyModule,
  noViolenceModule,
  minDurationModule,
  listFiltersModule,
  animeModule,
  exceptionsModule,
]

type Modules<R> = ReadonlyArray<ConstraintModule<R>>

/** The Restrições the request asks for, in `CONSTRAINT_ORDER`; the first
 * request that makes no sense fails `invalid_usage` (Python's `ler`). */
export const readConstraints = <R extends ConstraintRequest>(
  request: R,
  modules: Modules<R> = CONSTRAINT_MODULES,
): Effect.Effect<ReadonlyArray<Constraint>, EngineError> =>
  Effect.forEach(modules, (module) => module.read(request)).pipe(
    Effect.map((read) => read.filter((c): c is Constraint => c !== undefined)),
  )

/** A stored Restrição as it reads ("nada triste"); `null` when no file has
 * that name any more (the `no_repeat` a Session stored before #66). */
export const constraintLabel = (
  stored: StoredConstraint,
  modules: ReadonlyArray<
    Pick<ConstraintModule<never>, 'name' | 'label'>
  > = CONSTRAINT_MODULES,
): string | null =>
  modules.find((module) => module.name === stored.name)?.label(stored) ?? null

/** The Restrições the engine turns on by itself (`out_of_session`, #66):
 * they filter, and the "Saiu" lines say so, but a summary of what the Dono
 * asked (the shelf label, the Sessions list) leaves them out (#272). The
 * Exceções (#537) remove nothing, so the summary leaves them out too. */
const AUTOMATIC = new Set(['out_of_session', 'exceptions'])

/** `constraintLabel` for a summary of the request: null for a Restrição
 * the engine turned on by itself. */
export const askedConstraintLabel = (stored: StoredConstraint): string | null =>
  AUTOMATIC.has(stored.name) ? null : constraintLabel(stored)

/** The stored Restrições of the current version, by name (the last one
 * wins, as in Python's dict). */
const byName = (stored: ReadonlyArray<StoredConstraint>) =>
  new Map(stored.map((s) => [s.name, s]))

/** On a refazer: each file with `inherit` gets its Restrição as the
 * current version stored it, and may put it back in the request (Python's
 * `herdar`, given `frente["contexto"]["restricoes"]`). */
export const inheritConstraints = <R extends ConstraintRequest>(
  request: R,
  stored: ReadonlyArray<StoredConstraint>,
  modules: Modules<R> = CONSTRAINT_MODULES,
): R => {
  const current = byName(stored)
  return modules.reduce<R>(
    (inherited, module) =>
      module.inherit
        ? module.inherit(inherited, current.get(module.name))
        : inherited,
    request,
  )
}

/** The Restrições asked for that, on a refazer, replace the whole list
 * (`replacesList`; Python's `trocam_a_lista`). */
export const replacingList = (
  asked: ReadonlyArray<Constraint>,
  stored: ReadonlyArray<StoredConstraint>,
): ReadonlyArray<Constraint> => {
  const current = byName(stored)
  return asked.filter((c) => c.replacesList?.(current.get(c.name)) ?? false)
}

/** What the Session stores of the Restrições asked for: all but the
 * duration, which `max_duration` holds (Python's `_contexto`), and the
 * ones a refazer brings by itself (`unstored`). */
export const storedConstraints = (
  asked: ReadonlyArray<Constraint>,
): ReadonlyArray<StoredConstraint> =>
  asked
    .filter((c) => c.name !== 'duration' && !c.unstored)
    .map((c) => c.stored())
