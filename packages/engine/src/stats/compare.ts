import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import {
  compatibilityFilm,
  pairOf,
  sharedFilms,
  type CompatibilityFilm,
  type SharedFilm,
  readRatingScale,
} from '../people/facts.ts'
import type { Person } from '../people/Person.ts'
import { resolvePerson } from '../people/people.ts'
import {
  engineError,
  type EngineError,
  Environment,
  type Weights,
} from '../runtime/EngineError.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { filmSet } from './film-set.ts'
import {
  type StatsRanking,
  directors,
  genres,
  decades,
  type StatsDecade,
  ratings,
  type StatsRatings,
} from './sections/index.ts'

// The taste comparison of two Pessoas (#622, map #586): their Compatibilidade as her page gives it
// (`people/compatibility.ts`), how many films both saw, the films both rated high (each Nota a Nota alta on its
// giver's Escala: from `[rating_percentile] moderate`, her top 30%), and each one's spread, genres, decades and
// directors of all time side by side, the same sections as her Estatísticas. A picture for the page: nothing here
// is Evidence.

export interface CompareStatsRequest {
  /** Slug, name or alias of each; "dono" is the Dono. */
  readonly a: string
  readonly b: string
}

/** One of the two, her all-time sections. */
export interface CompareSide {
  readonly person: string
  readonly name: string
  /** Her Filmes vistos (#2959). */
  readonly films: number
  readonly ratings: StatsRatings
  readonly genres: StatsRanking
  readonly decades: ReadonlyArray<StatsDecade>
  readonly directors: StatsRanking
}

export interface CompareStats {
  /** `a` and `b`, in the order asked. */
  readonly people: readonly [CompareSide, CompareSide]
  /** The fewest films both rated for a Compatibilidade. */
  readonly minShared: number
  /** Filmes vistos of both. */
  readonly bothSeen: number
  /** Films both rated. */
  readonly shared: number
  /** Her Compatibilidade with the other, 0 to 1; null below `minShared`. */
  readonly agreement: number | null
  /** The films both rated high, `mine` being `a`'s: the highest both
   * first, at most `[stats] top`. */
  readonly bothLoved: ReadonlyArray<CompatibilityFilm>
  /** The farthest films, as her Compatibilidade lists them; none below
   * `minShared`. */
  readonly disagreements: ReadonlyArray<CompatibilityFilm>
}

const inBoth = (a: readonly string[], b: readonly string[]) => {
  const other = new Set(b)
  return a.filter((film) => other.has(film)).length
}

const side = (
  db: Connection,
  person: Person,
  tuning: Weights['stats'],
): Effect.Effect<
  { readonly seen: readonly string[]; readonly side: CompareSide },
  SqliteError
> =>
  Effect.flatMap(filmSet(db, person.slug, 'all'), (set) =>
    Effect.map(
      Effect.all({
        ratings: ratings(db, set),
        genres: genres(db, set, tuning),
        decades: decades(db, set, tuning),
        directors: directors(db, set, tuning),
      }),
      (sections) => ({
        seen: set.films,
        side: {
          person: person.slug,
          name: person.name,
          films: set.films.length,
          ...sections,
        },
      }),
    ),
  )

/** Both Notas a Nota alta, the highest both first, ties by title. */
const loved = (
  shared: ReadonlyArray<SharedFilm>,
  high: number,
  top: number,
): ReadonlyArray<CompatibilityFilm> =>
  shared
    .filter(({ percentiles: [p, q] }) => p >= high && q >= high)
    .sort((x, y) => y.height - x.height || x.title.localeCompare(y.title))
    .slice(0, top)
    .map(compatibilityFilm)

/** The two side by side. Fails `unknown_person` on a name of no one and
 * `invalid_usage` on one Pessoa twice. */
export const compareStats = (
  request: CompareStatsRequest,
): Effect.Effect<
  CompareStats,
  EngineError | SqliteError,
  Sqlite | DataStore | Environment
> =>
  Effect.gen(function* () {
    const a = yield* resolvePerson(request.a)
    const b = yield* resolvePerson(request.b)
    if (a.slug === b.slug)
      return yield* engineError(
        'invalid_usage',
        `${a.name} veio dos dois lados: compare duas Pessoas diferentes`,
      )
    const { weights } = yield* Environment
    const { min_shared: minShared, films } = weights.compatibility
    return yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const scaleA = yield* readRatingScale(db, a.slug, weights)
        const scaleB = yield* readRatingScale(db, b.slug, weights)
        const shared = yield* sharedFilms(db, a.slug, scaleA, b.slug, scaleB)
        const pair = pairOf(b, shared, films)
        const counts = shared.length >= Math.max(1, minShared)
        const [ofA, ofB] = yield* Effect.all([
          side(db, a, weights.stats),
          side(db, b, weights.stats),
        ])
        return {
          people: [ofA.side, ofB.side] as const,
          minShared,
          bothSeen: inBoth(ofA.seen, ofB.seen),
          shared: shared.length,
          agreement: counts ? pair.agreement : null,
          bothLoved: loved(
            shared,
            weights.rating_percentile.moderate,
            weights.stats.top,
          ),
          disagreements: counts ? pair.diverge : [],
        }
      }),
    )
  })
