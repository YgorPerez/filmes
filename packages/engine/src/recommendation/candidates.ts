// Candidatos [candidates]: the Catálogo's titles of one kind (films, or
// Séries de TV since #512) with enough IMDb votes and a high enough IMDb
// rating (`recomendacao/candidatos.py`). Vetos and Restrições remove films
// from here, before any ordering.

import { Effect, Schema } from 'effect'
import { compareTuple } from '../compat/compare.ts'
import type { Weights } from '../runtime/Weights.ts'
import { num, text } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'

/** A row of `filmes`, the derived database's Portuguese columns. */
const FilmRow = Schema.Struct({
  id: Schema.String,
  titulo: Schema.String,
  titulo_original: Schema.optional(Schema.NullOr(Schema.String)),
  titulo_br: Schema.optional(Schema.NullOr(Schema.String)),
  ano: Schema.NullOr(Schema.Int),
  duracao_min: Schema.NullOr(Schema.Int),
  votos: Schema.Int,
  nota_imdb: Schema.NullOr(Schema.Finite),
  data_imdb: Schema.NullOr(Schema.String),
  data_votos_imdb: Schema.NullOr(Schema.String),
  kind: Schema.Literals(['film', 'show']),
})

/** What a Título [title] is: a film or a Série de TV [show]. */
export type TitleKind = typeof FilmRow.Type.kind

export interface Candidate {
  /** The IMDb tconst. */
  readonly id: string
  /** The display title with no TMDB (`catalog/title.ts`). */
  readonly title: string
  /** The chosen Brazilian title (`titulo_br`), or null. */
  readonly brTitle: string | null
  /** IMDb's original title. */
  readonly originalTitle: string
  readonly year: number | null
  /** A show's is its episodes' (#512): the IMDb runtime of the show, else
   * the median of its episodes'. */
  readonly runtimeMinutes: number | null
  /** IMDb numVotes. */
  readonly votes: number
  readonly imdbRating: number | null
  readonly imdbDate: string | null
  readonly imdbVotesDate: string | null
  readonly kind: TitleKind
}

const decodeFilms = Schema.decodeUnknownEffect(Schema.Array(FilmRow))
const decodeFilm = Schema.decodeUnknownEffect(FilmRow)

/** The Candidates of one kind (films when absent; a list never mixes
 * them, #512), by id in id order. A title with no IMDb rating is not cut by
 * the rating; in the real Catálogo every one has one. Read from the
 * Catálogo alone, so once per database file (`Connection.memo`, #1059):
 * every Recomendação and Quem já viu? starts here. */
export const chooseCandidates = (
  db: Connection,
  weights: Pick<Weights, 'catalog'>,
  kind: TitleKind = 'film',
): Effect.Effect<ReadonlyMap<string, Candidate>, SqliteError> =>
  db.memo(
    `candidates:${kind}:${weights.catalog.min_votes}:${weights.catalog.min_imdb_rating}`,
    readCandidates(db, weights, kind),
  )

const readCandidates = (
  db: Connection,
  weights: Pick<Weights, 'catalog'>,
  kind: TitleKind,
): Effect.Effect<ReadonlyMap<string, Candidate>, SqliteError> =>
  Effect.gen(function* () {
    const rows = yield* Effect.orDie(
      decodeFilms(
        yield* db.all(
          `SELECT * FROM filmes WHERE kind = ? AND votos >= ?
           AND (nota_imdb IS NULL OR nota_imdb >= ?) ORDER BY id`,
          kind,
          weights.catalog.min_votes,
          weights.catalog.min_imdb_rating,
        ),
      ),
    )
    return new Map(
      (yield* withEpisodeRuntimes(db, rows)).map((row): [string, Candidate] => [
        row.id,
        toCandidate(row),
      ]),
    )
  })

/** `rows`, each Série de TV the IMDb gives no runtime for with the median
 * of its episodes' runtimes (#512), when they have one. */
const withEpisodeRuntimes = (
  db: Connection,
  rows: ReadonlyArray<typeof FilmRow.Type>,
): Effect.Effect<ReadonlyArray<typeof FilmRow.Type>, SqliteError> =>
  Effect.gen(function* () {
    const without = rows.filter(
      (row) => row.kind === 'show' && row.duracao_min === null,
    )
    if (without.length === 0) return rows
    const byShow = new Map<string, number[]>()
    for (const row of yield* db.all(
      `SELECT serie_id, duracao_min FROM episodios
       WHERE duracao_min IS NOT NULL
         AND serie_id IN (SELECT value FROM json_each(?))
       ORDER BY serie_id, duracao_min`,
      JSON.stringify(without.map((row) => row.id)),
    )) {
      const show = text(row, 'serie_id')
      byShow.set(show, [...(byShow.get(show) ?? []), num(row, 'duracao_min')])
    }
    return rows.map((row) => {
      const minutes = byShow.get(row.id)
      return minutes === undefined || row.duracao_min !== null
        ? row
        : { ...row, duracao_min: median(minutes) }
    })
  })

/** The middle of sorted `values`, the mean of the two middle ones rounded
 * when their count is even. */
const median = (values: ReadonlyArray<number>): number => {
  const middle = Math.floor(values.length / 2)
  return values.length % 2 === 1
    ? (values[middle] ?? 0)
    : Math.round(((values[middle - 1] ?? 0) + (values[middle] ?? 0)) / 2)
}

const toCandidate = (row: typeof FilmRow.Type): Candidate => {
  const names = {
    brTitle: row.titulo_br ?? null,
    originalTitle: row.titulo_original ?? row.titulo,
  }
  return {
    id: row.id,
    // `filmTitles(names).title` without the search keys of its original,
    // which every Candidate of every round would pay for.
    title: names.brTitle ?? names.originalTitle,
    ...names,
    year: row.ano,
    runtimeMinutes: row.duracao_min,
    votes: row.votos,
    imdbRating: row.nota_imdb,
    imdbDate: row.data_imdb,
    imdbVotesDate: row.data_votos_imdb,
    kind: row.kind,
  }
}

export const catalogFilms = (db: Connection, ids: readonly string[]) =>
  Effect.gen(function* () {
    const rows = yield* Effect.orDie(
      decodeFilms(
        yield* db.all(
          'SELECT * FROM filmes WHERE id IN (SELECT value FROM json_each(?))',
          JSON.stringify(ids),
        ),
      ),
    )
    return new Map(
      (yield* withEpisodeRuntimes(db, rows)).map((row) => [
        row.id,
        toCandidate(row),
      ]),
    )
  })

/** A film of the Catálogo by id, Candidate or not; undefined when it is
 * not there. */
export const catalogFilm = (
  db: Connection,
  id: string,
): Effect.Effect<Candidate | undefined, SqliteError> =>
  Effect.gen(function* () {
    const row = yield* db.get('SELECT * FROM filmes WHERE id = ?', id)
    if (row === undefined) return undefined
    const [film] = yield* withEpisodeRuntimes(db, [
      yield* Effect.orDie(decodeFilm(row)),
    ])
    return film === undefined ? undefined : toCandidate(film)
  })

/** Every title of the Catálogo, of both kinds, that some user of the
 * MovieLens taste sample rated: the only ones a Nota prevista can be
 * given to (#1703). Kept while the file is the same. */
export const sampleRatedTitles = (
  db: Connection,
): Effect.Effect<ReadonlyMap<string, Candidate>, SqliteError> =>
  db.memo(
    'sample-rated-titles',
    Effect.gen(function* () {
      const rows = yield* Effect.orDie(
        decodeFilms(
          yield* db.all(
            `SELECT * FROM filmes
             WHERE id IN (SELECT DISTINCT filme_id FROM notas_gosto_movielens)
             ORDER BY id`,
          ),
        ),
      )
      return new Map(
        (yield* withEpisodeRuntimes(db, rows)).map(
          (row): [string, Candidate] => [row.id, toCandidate(row)],
        ),
      )
    }),
  )

/** The Candidates and their ids from the most voted, reused across the
 * rounds of `avaliar` (Python's `Selecao`). */
export interface CandidateSelection {
  readonly films: ReadonlyMap<string, Candidate>
  /** Most votes first; on a tie, by id. */
  readonly popular: ReadonlyArray<string>
}

export const prepareSelection = (
  db: Connection,
  weights: Pick<Weights, 'catalog'>,
): Effect.Effect<CandidateSelection, SqliteError> =>
  Effect.map(chooseCandidates(db, weights), (films) => ({
    films,
    popular: [...films.values()]
      .sort((a, b) => compareTuple([-a.votes, a.id], [-b.votes, b.id]))
      .map((film) => film.id),
  }))
