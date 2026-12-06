// The TMDB pt-BR titles of the Candidatos (#468): `update` asks TMDB's
// /find in pt-BR for every film of title.basics with the Candidato's votes
// and IMDb rating, through the sources' cache (6 months), and pins the
// answers as a gzip JSONL dump, one line per film TMDB has a title for:
//
//     {"tconst": "tt0133093", "title": "Matrix", "original_title": "The Matrix", "fetched_on": "2026-11-20"}
//
// The dump stays in the catalog folder, never in git: TMDB's data is not
// ours to share. The rebuild puts each title in `titulos` under the Fonte
// "TMDB pt-BR", the first of the Brazilian title's sources, unless it is
// only the original title (TMDB answers that when it has no pt-BR one).

import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Effect } from 'effect'
import { pyParseFloat } from '../compat/parse.ts'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/Source.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { tsvColumns } from './tsv.ts'
import {
  dumpPath,
  IMDB_BASICS,
  IMDB_RATINGS,
  TMDB_TITLES,
  type Dump,
} from './versions.ts'

/** The Fonte of the prefetched title in `titulos`. */
export const TMDB_PT_BR_TITLE = 'TMDB pt-BR'

/** One line of the dump. */
interface TmdbTitle {
  readonly tconst: string
  readonly title: string
  readonly original_title: string
  readonly fetched_on: string
}

/** The pinned IMDb dumps `update` reads the Candidatos from. */
export interface ImdbDumps {
  readonly catalog: string
  readonly basics: Dump
  readonly ratings: Dump
}

/** The films of title.ratings with the Candidato's votes and rating. */
const rated = async (dumps: ImdbDumps, minVotes: number, minRating: number) => {
  const ids = new Set<string>()
  const path = dumpPath(dumps.catalog, IMDB_RATINGS, dumps.ratings)
  for await (const rows of tsvColumns(path, [
    'tconst',
    'averageRating',
    'numVotes',
  ]))
    for (const [id, rating, votes] of rows)
      if (Number(votes) >= minVotes && pyParseFloat(rating!) >= minRating)
        ids.add(id!)
  return ids
}

/** The Candidatos' tconsts, in title.basics' order: rated films (not adult)
 * with enough votes and a rating at the minimum. */
export const candidateIds = (dumps: ImdbDumps) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const { min_votes, min_imdb_rating } = weights.catalog
    return yield* Effect.promise(async () => {
      const ids = await rated(dumps, min_votes, min_imdb_rating)
      const films: string[] = []
      const path = dumpPath(dumps.catalog, IMDB_BASICS, dumps.basics)
      for await (const rows of tsvColumns(path, [
        'tconst',
        'titleType',
        'isAdult',
      ]))
        for (const [id, type, adult] of rows)
          if (type === 'movie' && adult === '0' && ids.has(id!)) films.push(id!)
      return films
    })
  })

/** The dump's text: the TMDB pt-BR title of each Candidato TMDB knows,
 * asked 8 at a time through the cache. `undefined` without the TMDB key,
 * with a warning. */
export const prefetchTmdbTitles = (
  dumps: ImdbDumps,
): Effect.Effect<
  string | undefined,
  EngineError | SqliteError,
  Environment | Run | Tmdb
> =>
  Effect.gen(function* () {
    const { sourceKeys } = yield* Environment
    const run = yield* Run
    if (sourceKeys.FILMES_TMDB_CHAVE === undefined) {
      yield* run.warn(
        'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os títulos em português do TMDB não foram baixados',
      )
      return undefined
    }
    const tmdb = yield* Tmdb
    const films = yield* candidateIds(dumps)
    const found = yield* Effect.forEach(
      films,
      (tconst) =>
        Effect.map(
          tmdb.titles(tconst),
          (titles): TmdbTitle | null =>
            titles && {
              tconst,
              title: titles.title,
              original_title: titles.originalTitle,
              fetched_on: run.today,
            },
        ),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    return found
      .filter((line) => line !== null)
      .map((line) => `${JSON.stringify(line)}\n`)
      .join('')
  })

/** The dump's lines, each checked for a tconst and a title. */
const parseTmdbTitles = (text: string): TmdbTitle[] =>
  text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line, index) => {
      const record = JSON.parse(line) as Partial<TmdbTitle>
      if (typeof record.tconst !== 'string' || typeof record.title !== 'string')
        throw new Error(`linha ${index + 1} sem tconst ou título`)
      return record as TmdbTitle
    })

/** Loads the pinned dump into `titulos`, for films of the Catálogo, leaving
 * out a title that only repeats the original one. Without the dump, the
 * rebuild goes on with a warning in the log. */
export const loadTmdbTitles = (
  db: Connection,
  catalog: string,
  dump: Dump | undefined,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    if (dump === undefined)
      return yield* Effect.logWarning(
        `${TMDB_TITLES} ausente no manifesto: o rebuild segue sem os títulos do TMDB`,
      )
    const records = yield* Effect.try({
      try: () =>
        parseTmdbTitles(
          gunzipSync(
            readFileSync(dumpPath(catalog, TMDB_TITLES, dump)),
          ).toString('utf8'),
        ),
      catch: (error) =>
        engineError(
          'invalid_catalog',
          `${TMDB_TITLES}: ${error instanceof Error ? error.message : String(error)}`,
        ),
    })
    yield* db.run(
      `INSERT OR IGNORE INTO titulos (filme_id, titulo, fonte)
       SELECT f.id, j.value ->> 'title', ? FROM json_each(?) j
       JOIN filmes f ON f.id = j.value ->> 'tconst'
       WHERE search_key(j.value ->> 'title')
             <> search_key(coalesce(j.value ->> 'original_title', ''))
       ORDER BY j.key`,
      TMDB_PT_BR_TITLE,
      JSON.stringify(records),
    )
  })
