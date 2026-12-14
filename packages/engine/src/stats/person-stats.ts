// The Estatísticas [stats] of a Pessoa (#610, map #586): plain counts and
// means over the films of a period, computed on request from the rebuilt
// database. A picture for her page: nothing here is Evidence.

import { batchReads } from '../sqlite/batch.ts'
import { TOP_RATED } from './progress/catalog.ts'
import { withMarkdown } from '../data/DataStore.ts'
import { Effect } from 'effect'
import {
  AwardsToml,
  CuratedListsToml,
} from '../recommendation/signals/acclaim.ts'
import type { DataStore } from '../data/DataStore.ts'
import { resolvePerson } from '../people/people.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import {
  filmSet,
  narrowTo,
  type FilmSet,
  type StatsAudience,
  type StatsPeriod,
} from './film-set.ts'
import { listInView, listsInView, type ListInView } from './progress/lists.ts'
import { cachedRead, type ResultCache } from '../runtime/ResultCache.ts'
import type { Run } from '../runtime/Run.ts'
import { Timing, timedPart } from '../runtime/Timing.ts'
import { filmSections, showSection } from './sections/index.ts'
import { noShows, showsPresence } from './sections/shows.ts'

export interface PersonStatsRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly period: StatsPeriod
  /** `public`: as anyone may see them, without her private Diário entries
   * (#630). `self`, the default, counts them. */
  readonly audience?: StatsAudience
  /** A Lista's id (#631): the set is then its films she saw in the period. */
  readonly list?: string
  /** What the page counts (#1085): `films` leaves her Séries de TV out,
   * `shows` the films; `all`, the default, counts both. The sections of
   * the kind left out are those of a Pessoa who has none of it. */
  readonly kind?: StatsKind
}

/** What a stats page counts: the films, the Séries de TV, or both. */
export type StatsKind = 'films' | 'shows' | 'all'

/** What the page's tabs offer, whatever the kind: every year with a film
 * or an episode of hers, the oldest first, and whether she has a Série de
 * TV to count. */
export interface StatsTabs {
  readonly years: ReadonlyArray<number>
  readonly shows: boolean
}

/** The Lista a request narrowed to. */
export interface StatsList {
  readonly id: string
  readonly title: string
  readonly owner: string
}

export type PersonStats = {
  readonly person: string
  readonly period: StatsPeriod
  /** The Lista of the set; null for all her films. */
  readonly list: StatsList | null
  readonly kind: StatsKind
} & Effect.Success<ReturnType<typeof statsSections>>

const reportTimes = (
  report: ((name: string, ms: number) => void) | null,
  times: ReadonlyMap<string, number>,
  sections: string[],
) => {
  // Report in section order even when the reads finish together.
  if (report)
    for (const name of [...sections, 'shows']) {
      const time = times.get(name)
      if (time !== undefined) report(name, time)
    }
}

/** Her set with no film, read from nothing: the film sections of a page
 * that counts only the Séries de TV, whose section reads her episodes. */
const noFilms = (
  person: string,
  period: StatsPeriod,
  audience: StatsAudience,
): FilmSet => ({
  person,
  audience,
  year: period === 'all' ? null : period.year,
  films: [],
  repeats: [],
  viewings: [],
  within: null,
})

/** Every section of her film set for the period, as `audience` may see
 * it, narrowed to a Lista's films when one is given, with the progress on
 * the Listas in view; the sections of the kind left out are empty. Each
 * section is a part of the call's timing (#1085). */
export const statsSections = (
  slug: string,
  period: StatsPeriod,
  audience: StatsAudience,
  list: ReadonlyArray<string> | null,
  filmLists: ReadonlyArray<ListInView>,
  kind: StatsKind = 'all',
) =>
  Effect.gen(function* () {
    const environment = yield* Environment
    const tuning = environment.weights.stats
    const config = {
      curatedLists: yield* environment.readConfig(
        'curated_lists',
        CuratedListsToml,
      ),
      awards: yield* environment.readConfig('awards', AwardsToml),
    }
    return yield* (yield* Sqlite).read((connection) =>
      Effect.gen(function* () {
        const db = batchReads(connection, TOP_RATED)
        const all =
          kind === 'shows'
            ? noFilms(slug, period, audience)
            : yield* timedPart('filmSet', filmSet(db, slug, period, audience))
        const set = list === null ? all : narrowTo(all, list)
        const sections = filmSections(db, set, tuning, config, filmLists)
        const report = yield* Timing
        const times = new Map<string, number>()
        const [films, shows] = yield* Effect.all(
          [
            Effect.all(sections, { concurrency: 'unbounded' }),
            kind === 'films'
              ? Effect.succeed(noShows(set))
              : showSection(db, set, tuning),
          ],
          { concurrency: 'unbounded' },
        ).pipe(
          Effect.provideService(
            Timing,
            report && ((name, ms) => times.set(name, ms)),
          ),
        )
        reportTimes(report, times, Object.keys(sections))
        const presence =
          kind === 'films'
            ? yield* timedPart('showsPresence', showsPresence(db, set))
            : {
                any: shows.episodes > 0,
                years: shows.years.map((y) => y.year),
              }
        const tabs: StatsTabs = {
          years: [
            ...new Set([...films.calendar.years, ...presence.years]),
          ].toSorted((a, b) => a - b),
          shows: presence.any || presence.years.length > 0,
        }
        return { ...films, shows, tabs }
      }),
    )
  })

const computePersonStats = (request: PersonStatsRequest) =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const list =
      request.list === undefined
        ? null
        : yield* listInView(person.slug, request.list)
    const kind = request.kind ?? 'all'
    const computed = yield* statsSections(
      person.slug,
      request.period,
      request.audience ?? 'self',
      list === null ? null : list.items.map((item) => item.film),
      yield* listsInView(person.slug),
      kind,
    )
    return {
      person: person.slug,
      period: request.period,
      list:
        list === null
          ? null
          : { id: list.id, title: list.title, owner: list.owner },
      kind,
      ...computed,
    }
  })

/** Her stats for the period, from the cache of results while the data is
 * the same (#1085): per viewer, since "dono" and the Listas in view depend
 * on who asks. Fails `unknown_person` on a name of no one, as her page
 * does, and `not_found` on a Lista she or the asker may not see. */
export const personStats = (
  request: PersonStatsRequest,
): Effect.Effect<
  PersonStats,
  EngineError | SqliteError,
  Sqlite | DataStore | Environment | ResultCache | Run
> =>
  cachedRead(
    'personStats',
    request,
    { perViewer: true, scope: { people: [request.person], sessions: true } },
    withMarkdown(
      ['people', 'lists', 'blocks', 'moderation'],
      computePersonStats(request),
    ),
  )
