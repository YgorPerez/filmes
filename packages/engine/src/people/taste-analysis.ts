import { Effect } from 'effect'
import {
  type SecondTitle,
  genreInPortuguese,
  titlesSql,
  secondOf,
} from '../catalog/title.ts'
import type {
  Weights,
  EngineError,
  Environment,
} from '../runtime/EngineError.ts'
import {
  type Connection,
  type Row,
  type SqliteError,
  Sqlite,
} from '../sqlite/Sqlite.ts'
import { num, numOrNull, text, textOrNull } from '../sqlite/row.ts'
import { resolvePerson } from './people.ts'
import type { DataStore } from '../data/DataStore.ts'

// The Análise do gosto [taste analysis] on the Pessoa page (#404): the genres, directors, actors and decades she
// rates above her own median, each with the films and Notas behind it. A picture for her, as Meu gosto's
// `tasteSummary`: nothing here has a Força nor reaches a Motivo.

/** The Notas of her Escala (#172): Tipo nota, in force, not pairwise. */
const RATED = `SELECT filme_id, nota FROM notas_vigentes
  WHERE pessoa = ?1 AND tipo = 'nota' AND NOT par_a_par`

const FILMS = `
SELECT r.filme_id, r.nota, ${titlesSql('f')}, f.ano
FROM (${RATED}) r LEFT JOIN filmes f ON f.id = r.filme_id
`

const GENRES = `
SELECT DISTINCT filme_id, genero AS chave, genero AS rotulo FROM generos_imdb
WHERE filme_id IN (SELECT filme_id FROM (${RATED}))
`

const DIRECTORS = `
SELECT DISTINCT a.filme_id, e.id AS chave, e.rotulo
FROM arestas a JOIN entidades e ON e.id = a.entidade_id
WHERE a.predicado = 'diretor'
  AND a.filme_id IN (SELECT filme_id FROM (${RATED}))
`

/** As the content path reads the cast: the `elenco` edge `a` of an actor
 * of the film's first 3 IMDb credits, or of a film IMDb credits nobody
 * on. */
export const TOP_BILLED = `(NOT EXISTS (
         SELECT 1 FROM elenco_principal_imdb p WHERE p.filme_id = a.filme_id
       ) OR EXISTS (
         SELECT 1 FROM elenco_principal_imdb p
         JOIN atores_imdb i ON i.imdb = p.ator_imdb
         WHERE p.filme_id = a.filme_id AND i.item = a.entidade_id
       ))`

const ACTORS = `
SELECT DISTINCT a.filme_id, e.id AS chave, e.rotulo
FROM arestas a JOIN entidades e ON e.id = a.entidade_id
WHERE a.predicado = 'elenco'
  AND a.filme_id IN (SELECT filme_id FROM (${RATED}))
  AND ${TOP_BILLED}
`

/** A film she rated, with her Nota of 0,5 to 5. */
export interface TasteFilm extends SecondTitle {
  readonly filmId: string
  readonly title: string | null
  readonly year: number | null
  readonly rating: number
}

/** A genre, director, actor or decade she rates above her median. */
export interface TasteItem {
  /** The IMDb genre, the entity's QID, or the decade's first year. */
  readonly key: string
  /** The genre in Portuguese, the entity's name, or the decade's first
   * year. */
  readonly label: string
  /** The mean of her Notas on its films, 0,5 to 5. */
  readonly mean: number
  /** How many of her films it has. */
  readonly count: number
  /** Its films, her highest Notas first, at most
   * `[taste_analysis] max_films`. */
  readonly films: ReadonlyArray<TasteFilm>
}

export interface TasteAnalysis {
  /** How many Notas her Escala has. */
  readonly ratings: number
  /** The median of those Notas, 0,5 to 5. */
  readonly median: number
  readonly genres: ReadonlyArray<TasteItem>
  readonly directors: ReadonlyArray<TasteItem>
  readonly actors: ReadonlyArray<TasteItem>
  readonly decades: ReadonlyArray<TasteItem>
}

const median = (sorted: ReadonlyArray<number>): number => {
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2
}

const byRating = (a: TasteFilm, b: TasteFilm) =>
  b.rating - a.rating || a.filmId.localeCompare(b.filmId)

/** The items of `links` (film, key, label) above `middle`, the furthest
 * above first. */
const above = (
  links: ReadonlyArray<readonly [string, string, string]>,
  films: ReadonlyMap<string, TasteFilm>,
  middle: number,
  tuning: Weights['taste_analysis'],
): ReadonlyArray<TasteItem> => {
  const groups = new Map<string, { label: string; films: TasteFilm[] }>()
  for (const [film, key, label] of links) {
    const rated = films.get(film)
    if (rated === undefined) continue
    const group = groups.get(key) ?? { label, films: [] }
    group.films.push(rated)
    groups.set(key, group)
  }
  return [...groups]
    .filter(([, group]) => group.films.length >= tuning.min_films)
    .map(([key, group]) => {
      const sum = group.films.reduce((total, f) => total + f.rating, 0)
      const count = group.films.length
      return {
        item: {
          key,
          label: group.label,
          mean: sum / count,
          count,
          films: group.films.toSorted(byRating).slice(0, tuning.max_films),
        },
        excess: (sum - count * middle) / (count + tuning.prior),
      }
    })
    .filter(({ excess }) => excess > 0)
    .toSorted(
      (a, b) => b.excess - a.excess || a.item.label.localeCompare(b.item.label),
    )
    .slice(0, tuning.top)
    .map(({ item }) => item)
}

const links = (
  rows: ReadonlyArray<Row>,
  label: (row: Row) => string = (row) => text(row, 'rotulo'),
) =>
  rows.map(
    (row) => [text(row, 'filme_id'), text(row, 'chave'), label(row)] as const,
  )

/** Her taste analysis, or null below `[rating_percentile] min_ratings`
 * Notas: under her own Escala, her median says little. */
export const personTasteAnalysis = (
  db: Connection,
  person: string,
  weights: Pick<Weights, 'rating_percentile' | 'taste_analysis'>,
): Effect.Effect<TasteAnalysis | null, SqliteError> =>
  Effect.gen(function* () {
    const rows = yield* db.all(FILMS, person)
    if (
      rows.length === 0 ||
      rows.length < weights.rating_percentile.min_ratings
    )
      return null
    const films = new Map(
      rows.map((row): [string, TasteFilm] => {
        const filmId = text(row, 'filme_id')
        return [
          filmId,
          {
            filmId,
            title: textOrNull(row, 'titulo'),
            ...secondOf(row),
            year: numOrNull(row, 'ano'),
            rating: num(row, 'nota'),
          },
        ]
      }),
    )
    const middle = median(
      [...films.values()].map((f) => f.rating).toSorted((a, b) => a - b),
    )
    const decades = [...films.values()].flatMap((f) => {
      if (f.year === null) return []
      const decade = String(Math.floor(f.year / 10) * 10)
      return [[f.filmId, decade, decade] as const]
    })
    const aboveMedian = (
      items: ReadonlyArray<readonly [string, string, string]>,
    ) => above(items, films, middle, weights.taste_analysis)
    return {
      ratings: films.size,
      median: middle,
      genres: aboveMedian(
        links(yield* db.all(GENRES, person), (row) =>
          genreInPortuguese(text(row, 'rotulo')),
        ),
      ),
      directors: aboveMedian(links(yield* db.all(DIRECTORS, person))),
      actors: aboveMedian(links(yield* db.all(ACTORS, person))),
      decades: aboveMedian(decades),
    }
  })

// Meu gosto's opening ficha (#274): what the filmes reads in a Pessoa's Notas, in one look. The genres and the
// directors of the films she gave a high Nota (8 or more of 10), the three she has most of each. A picture for her,
// not Evidence: nothing here has a Força nor reaches a Motivo.

/** A Nota from 4 of 5 (8 of 10) on counts as liked. */
const LIKED = 4

/** How many of each the summary names. */
const TOP = 3

export interface TasteSummaryRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
}

export interface TasteSummary {
  readonly person: string
  /** How many films she gave a high Nota. */
  readonly liked: number
  /** The IMDb genres of those films, in Portuguese, most first. */
  readonly genres: ReadonlyArray<string>
  /** Their directors, most first; only one with two films or more. */
  readonly directors: ReadonlyArray<string>
}

/** The Pessoa's taste in one look. Fails `unknown_person` on a name of no
 * one. */
export const tasteSummary = (
  request: TasteSummaryRequest,
): Effect.Effect<
  TasteSummary,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const liked = `SELECT DISTINCT filme_id FROM notas
                       WHERE pessoa = ? AND tipo = 'nota' AND nota >= ${LIKED}`
        const count = yield* db.get(
          `SELECT COUNT(*) AS n FROM (${liked})`,
          person.slug,
        )
        const genres = yield* db.all(
          `SELECT genero, COUNT(*) AS n FROM generos_imdb
           WHERE filme_id IN (${liked})
           GROUP BY genero ORDER BY n DESC, genero LIMIT ${TOP}`,
          person.slug,
        )
        const directors = yield* db.all(
          `SELECT e.rotulo, COUNT(DISTINCT a.filme_id) AS n
           FROM arestas a JOIN entidades e ON e.id = a.entidade_id
           WHERE a.predicado = 'diretor' AND a.filme_id IN (${liked})
           GROUP BY e.id HAVING n >= 2 ORDER BY n DESC, e.rotulo LIMIT ${TOP}`,
          person.slug,
        )
        return {
          person: person.slug,
          liked: Number(count?.n ?? 0),
          genres: genres.map((row) => genreInPortuguese(text(row, 'genero'))),
          directors: directors.map((row) => text(row, 'rotulo')),
        }
      }),
    )
  })
