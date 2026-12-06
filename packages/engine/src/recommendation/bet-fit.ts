// What the Aposta may be (#528). The failed bets of the real Sessions were
// documentaries, animations and short films nobody was in the mood for,
// so a bet runs at least `[bet] min_runtime` minutes, has none of the
// `[bet] excluded_genres` among its IMDb genres, and shares an IMDb genre
// with the request: the first three genres of the Climas asked or, with no
// Clima with an IMDb genre, of the films on the list the bet completes. A
// genre the Climas or a "só de" ask for is never left out. A film with no
// runtime or no IMDb genre loaded is not judged by what it lacks.

import { Effect } from 'effect'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { Weights } from '../runtime/Weights.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { text } from '../sqlite/row.ts'
import type { Candidate } from './candidates.ts'
import type { Constraint } from './constraints.ts'
import { resolveMoods, type Mood } from './moods.ts'

/** What the request asks of the bet's genre. */
export interface BetAsk {
  /** The Climas asked, which pull the order. */
  readonly moods: ReadonlyArray<Mood>
  /** The Climas of a "só de" (`only_mood`, #444). */
  readonly onlyMoods: ReadonlyArray<Mood>
}

const TOP_GENRES = 3

/** The `TOP_GENRES` genres in most of `lists`; on a tie, the first seen. */
const topGenres = (lists: ReadonlyArray<ReadonlyArray<string>>): string[] => {
  const counts = new Map<string, number>()
  for (const genres of lists)
    for (const genre of new Set(genres))
      counts.set(genre, (counts.get(genre) ?? 0) + 1)
  return [...counts]
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, TOP_GENRES)
    .map(([genre]) => genre)
}

const genresOf = (
  db: Connection,
  ids: ReadonlyArray<string>,
): Effect.Effect<ReadonlyMap<string, ReadonlyArray<string>>, SqliteError> =>
  Effect.map(
    db.all(
      'SELECT filme_id, genero FROM generos_imdb WHERE filme_id IN (SELECT value FROM json_each(?)) ORDER BY filme_id, ordem',
      JSON.stringify(ids),
    ),
    (rows) => {
      const out = new Map<string, string[]>()
      for (const row of rows) {
        const id = text(row, 'filme_id')
        out.set(id, [...(out.get(id) ?? []), text(row, 'genero')])
      }
      return out
    },
  )

/** The genres a bet must share one of (`target`; empty, any) and the
 * ones it must not have (`excluded`): a genre the Climas ask for is in the
 * first and never in the second. */
const wanted = (
  ask: BetAsk,
  listed: ReadonlyArray<ReadonlyArray<string>>,
  excludedGenres: ReadonlyArray<string>,
) => {
  const fromMoods = ask.moods.map((mood) => mood.imdbGenres)
  const only = ask.onlyMoods.flatMap((mood) => mood.imdbGenres)
  const asked = new Set([...fromMoods.flat(), ...only])
  const lifted = excludedGenres.filter((g) => asked.has(g))
  return {
    target: new Set(
      asked.size > 0
        ? [...topGenres(fromMoods), ...only, ...lifted]
        : topGenres(listed),
    ),
    excluded: excludedGenres.filter((g) => !asked.has(g)),
  }
}

/** The ids among `films` that may be the bet, given the films already on
 * the list (`listed`). */
export const betFits = (
  db: Connection,
  weights: Weights['bet'],
  ask: BetAsk,
  films: ReadonlyArray<Candidate>,
  listed: ReadonlyArray<string>,
): Effect.Effect<ReadonlySet<string>, SqliteError> =>
  Effect.map(
    genresOf(db, [...films.map((film) => film.id), ...listed]),
    (genres) => {
      const { target, excluded } = wanted(
        ask,
        listed.map((id) => genres.get(id) ?? []),
        weights.excluded_genres,
      )
      const fits = (film: Candidate) => {
        const own = genres.get(film.id) ?? []
        return (
          (film.runtimeMinutes ?? weights.min_runtime) >= weights.min_runtime &&
          !own.some((g) => excluded.includes(g)) &&
          (target.size === 0 ||
            own.length === 0 ||
            own.some((g) => target.has(g)))
        )
      }
      return new Set(films.filter(fits).map((film) => film.id))
    },
  )

/** The Climas of the request's "só de", for `BetAsk`. */
export const onlyMoodsOf = (
  constraints: ReadonlyArray<Constraint>,
): Effect.Effect<ReadonlyArray<Mood>, EngineError, Environment> =>
  Effect.map(
    resolveMoods(
      constraints
        .filter((c) => c.name === 'only_mood')
        .flatMap((c) => {
          const { moods } = c.toJson()
          return Array.isArray(moods) ? moods.map(String) : []
        }),
    ),
    (resolved) => resolved.moods,
  )
