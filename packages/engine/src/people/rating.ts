// The rating screen (#144), for a Dono with no Letterboxd nor Trakt: the
// Fila de Notas she rates from, and the Notas she gives there, written to
// her file in one commit when she is done.
//
// The Fila is the films with the most IMDb votes she has not seen, varied:
// the next film is the most voted one of another decade than the last, and
// of a genre not among the last two (an IMDb genre; a film without one
// varies only by decade). When nothing varies, the most voted goes next.

import { Effect } from 'effect'
import { imdbGenresOf } from '../catalog/genres.ts'
import type { FilmRef } from '../catalog/search.ts'
import { resolvePerson } from './people.ts'
import { ownRatingCount } from './rating-scale.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import {
  invalidUsage,
  type PersonServices,
  type PersonWriteError,
  type WrittenBy,
} from './actions.ts'
import { writeSeenBatch } from './seen-batch.ts'
import type { DataStore } from '../data/DataStore.ts'
import { titleColumnsSql, titlesOfRow } from '../catalog/title.ts'

/** Films in the Fila when the request names no limit, and the most it may. */
export const RATING_QUEUE_LIMIT = 50
export const RATING_QUEUE_LIMIT_MAX = 200

/** How many of the most voted films the variety picks from, per film
 * asked. */
const POOL_FACTOR = 4

export interface RatingQueueRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** 1 to `RATING_QUEUE_LIMIT_MAX`. */
  readonly limit?: number
}

export interface QueueFilm extends FilmRef {
  /** The original title when it differs from `title` (#470). */
  readonly originalTitle: string | null
  /** Its IMDb genres, in Portuguese, in the IMDb's order. */
  readonly genres: ReadonlyArray<string>
  /** The directors' labels, in name order, so she knows the film. */
  readonly directors: ReadonlyArray<string>
  /** The runtime in minutes, when the Catalog has it. */
  readonly runtime: number | null
}

export interface RatingQueue {
  readonly person: string
  /** Her Notas on her scale (`ownRatingCount`), the one count every
   * screen shows (#923). */
  readonly rated: number
  /** `[rating_percentile] min_ratings`, the one goal of Notas (#923). */
  readonly needed: number
  readonly films: ReadonlyArray<QueueFilm>
}

type PoolFilm = FilmRef & {
  readonly originalTitle: string | null
  readonly genre: string | null
  readonly runtime: number | null
}

const decadeOf = (film: PoolFilm) =>
  film.year === null ? null : Math.floor(film.year / 10)

/** The pool reordered for variety (the module's comment). */
function varied(pool: readonly PoolFilm[], limit: number): PoolFilm[] {
  const left = [...pool]
  const order: PoolFilm[] = []
  while (order.length < limit && left.length > 0) {
    const last = order.at(-1)
    const recentGenres = order
      .slice(-2)
      .map((f) => f.genre)
      .filter((g) => g !== null)
    const otherDecade = (f: PoolFilm) =>
      last === undefined ||
      decadeOf(f) === null ||
      decadeOf(f) !== decadeOf(last)
    const otherGenre = (f: PoolFilm) =>
      f.genre === null || !recentGenres.includes(f.genre)
    const index = [
      left.findIndex((f) => otherDecade(f) && otherGenre(f)),
      left.findIndex(otherDecade),
      0,
    ].find((i) => i !== -1) as number
    order.push(...left.splice(index, 1))
  }
  return order
}

/** The films' directors' labels, in name order. */
const directorsOf = (
  db: Connection,
  ids: readonly string[],
): Effect.Effect<Map<string, string[]>, SqliteError> =>
  Effect.map(
    db.all(
      `SELECT a.filme_id, e.rotulo FROM arestas a JOIN entidades e ON e.id = a.entidade_id
       WHERE a.predicado = 'diretor' AND a.filme_id IN (${ids.map(() => '?').join(', ')})
       ORDER BY a.filme_id, e.rotulo, e.id`,
      ...ids,
    ),
    (rows) => {
      const directors = new Map<string, string[]>()
      for (const row of rows) {
        const id = text(row, 'filme_id')
        directors.set(id, [...(directors.get(id) ?? []), text(row, 'rotulo')])
      }
      return directors
    },
  )

/** The films she has not seen, the most voted first, varied, `limit` of
 * them. */
const queueOrder = (db: Connection, person: string, limit: number) =>
  Effect.gen(function* () {
    const rows = yield* db.all(
      `SELECT f.id, ${titleColumnsSql('f')}, f.ano, f.duracao_min,
              (SELECT genero FROM generos_imdb g WHERE g.filme_id = f.id AND g.ordem = 1) AS genero
       FROM filmes f
       WHERE f.id NOT IN (SELECT filme_id FROM ja_vistos WHERE pessoa = ?)
       ORDER BY f.votos DESC, f.id
       LIMIT ?`,
      person,
      limit * POOL_FACTOR,
    )
    return varied(
      rows.map((row) => ({
        id: text(row, 'id'),
        ...titlesOfRow(row),
        year: numOrNull(row, 'ano'),
        runtime: numOrNull(row, 'duracao_min'),
        genre: row.genero === null ? null : text(row, 'genero'),
      })),
      limit,
    )
  })

/** The Pessoa's Fila de Notas. Fails `invalid_usage` on a limit out of
 * range, `unknown_person` on a name of no one. */
export const ratingQueue = (
  request: RatingQueueRequest,
): Effect.Effect<
  RatingQueue,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const limit = request.limit ?? RATING_QUEUE_LIMIT
    if (!Number.isInteger(limit) || limit < 1 || limit > RATING_QUEUE_LIMIT_MAX)
      return yield* engineError(
        'invalid_usage',
        `o limite da fila vai de 1 a ${RATING_QUEUE_LIMIT_MAX}`,
      )
    const person = yield* resolvePerson(request.person)
    const { weights } = yield* Environment
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const order = yield* queueOrder(db, person.slug, limit)
        const rated = yield* ownRatingCount(db, person.slug)
        const ids = order.map((f) => f.id)
        const none = new Map<string, string[]>()
        const genres = ids.length === 0 ? none : yield* imdbGenresOf(db, ids)
        const directors = ids.length === 0 ? none : yield* directorsOf(db, ids)
        return {
          person: person.slug,
          rated,
          needed: weights.rating_percentile.min_ratings,
          films: order.map(({ id, title, originalTitle, year, runtime }) => ({
            id,
            title,
            originalTitle,
            year,
            genres: genres.get(id) ?? [],
            directors: directors.get(id) ?? [],
            runtime,
          })),
        }
      }),
    )
  })

export interface PersonRatingsOfRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The films' Catalog ids (tt...). */
  readonly films: ReadonlyArray<string>
}

/** Her Nota in force for each of the films that has one, on 1 to 10 as the
 * rating screen gives it (#274): the screen says "sua nota 9" before she
 * rates a film again. */
export const personRatingsOf = (
  request: PersonRatingsOfRequest,
): Effect.Effect<
  Readonly<Record<string, number>>,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const films = [...new Set(request.films)]
    if (films.length === 0) return {}
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT filme_id, nota FROM notas_vigentes
         WHERE pessoa = ? AND filme_id IN (${films.map(() => '?').join(', ')})`,
        person.slug,
        ...films,
      ),
    )
    return Object.fromEntries(
      rows.map((row) => [text(row, 'filme_id'), Number(row.nota) * 2]),
    )
  })

export interface PersonRatingOfRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The film's Catalog id (tt...). */
  readonly film: string
}

/** Her Nota in force of one film, with where it came from. */
export interface CurrentRating {
  /** 1 to 10, as the screens give it. */
  readonly rating: number
  /** Its Fonte: "Trakt de Bruno", "diário"... */
  readonly source: string
  readonly date: string
}

/** Her Nota in force of the film, or null: the Diário's form shows it and
 * starts from it, so a second Nota never contradicts the first unseen
 * (#923). Only a Nota of her own, no pairwise answer. */
export const personRatingOf = (
  request: PersonRatingOfRequest,
): Effect.Effect<
  CurrentRating | null,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const row = yield* (yield* Sqlite).read((db) =>
      db.get(
        `SELECT nota, fonte, data FROM notas_vigentes
         WHERE pessoa = ? AND filme_id = ? AND tipo = 'nota' AND NOT par_a_par`,
        person.slug,
        request.film,
      ),
    )
    if (row === undefined) return null
    return {
      rating: Math.min(10, Math.max(1, Math.round(Number(row.nota) * 2))),
      source: text(row, 'fonte'),
      date: text(row, 'data'),
    }
  })

/** What the Galeria's poster says of a film she has seen (#562): her Nota
 * in force, 1 to 10, or `seen` for a Já visto without one. */
export type SeenMark = number | 'seen'

/** Her Já visto of each of the films she has seen: the Nota in force, or
 * `seen` without one. The Galeria (#562) stamps the poster with it. */
export const personSeenOf = (
  request: PersonRatingsOfRequest,
): Effect.Effect<
  Readonly<Record<string, SeenMark>>,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const films = [...new Set(request.films)]
    if (films.length === 0) return {}
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT j.filme_id, max(n.nota) AS nota FROM ja_vistos j
         LEFT JOIN notas_vigentes n
           ON n.pessoa = j.pessoa AND n.filme_id = j.filme_id
         WHERE j.pessoa = ? AND j.filme_id IN (${films.map(() => '?').join(', ')})
         GROUP BY j.filme_id`,
        person.slug,
        ...films,
      ),
    )
    return Object.fromEntries(
      rows.map((row): [string, SeenMark] => [
        text(row, 'filme_id'),
        row.nota === null ? 'seen' : Number(row.nota) * 2,
      ]),
    )
  })

/** Where a Nota of the rating screen comes from. */
export const RATING_SCREEN_SOURCE = 'notas no site'

export interface GivenRating {
  /** The film's Catalog id (tt...). */
  readonly film: string
  /** 1 to 10, as in the Cartaz's Já vi. */
  readonly rating: number
}

export interface PersonRateInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** A film given twice keeps the last. */
  readonly ratings: ReadonlyArray<GivenRating>
  /** Films she has seen and gives no Nota ("Vi, sem nota", #569): each a
   * Já visto without one. A film also in `ratings` keeps its Nota. One of
   * the two lists has a film at least. */
  readonly seen?: ReadonlyArray<string>
}

export interface PersonRateResult {
  readonly person: string
  /** How many Notas went into her file; one she had already is not new. */
  readonly added: number
}

/** Records the Notas the Pessoa gave on the rating screen, each a Já visto
 * with its Nota of 1 to 10, and the films she saw without one, in one
 * commit. A Nota off the scale or a film out of the Catálogo refuses them
 * all. */
export const personRate = (
  input: PersonRateInput,
): Effect.Effect<PersonRateResult, PersonWriteError, PersonServices> =>
  input.ratings.length === 0 && (input.seen ?? []).length === 0
    ? invalidUsage('nenhuma nota para gravar')
    : writeSeenBatch(
        {
          ...input,
          // A film also given a Nota keeps it: the later entry wins.
          films: [
            ...(input.seen ?? []).map((film) => ({ film, rating: null })),
            ...input.ratings,
          ],
        },
        RATING_SCREEN_SOURCE,
        (count) => `pessoa notas ${input.person}: ${count}`,
      )
