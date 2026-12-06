// `catalogo/imdb.py`: the films with 100+ votes in the IMDb's published
// TSVs, with the genres of title.basics; an adult title is a Fato of
// `adultos` instead of a film. The TV series and miniseries go in too, as
// Séries de TV (`kind = 'show'`, #507), with every episode title.episode
// gives them, whatever its votes.

import { Effect } from 'effect'
import { factId } from '../compat/fact-id.ts'
import { pyParseFloat, pyParseInt } from '../compat/parse.ts'
import { pythonError } from '../compat/python-error.ts'
import { pyReprStr } from '../compat/text.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { forEachBatch } from './text-source.ts'
import { tsvColumns } from './tsv.ts'
import {
  dumpPath,
  IMDB_BASICS,
  IMDB_EPISODES,
  IMDB_RATINGS,
  type Dump,
  type Dumps,
} from './versions.ts'

const MIN_VOTES = 100
const NULL = '\\N'

/** The IMDb title types each kind of Título takes; `tvMovie`, `tvSpecial`
 * and `tvShort` stay out. */
const KIND_OF_TYPE: ReadonlyMap<string, 'film' | 'show'> = new Map([
  ['movie', 'film'],
  ['tvSeries', 'show'],
  ['tvMiniSeries', 'show'],
])
const EPISODE = 'tvEpisode'

/** Python's `int(text)`. */
export const int = (text: string): number => {
  const value = pyParseInt(text)
  if (value === null)
    throw pythonError(
      'ValueError',
      `invalid literal for int() with base 10: ${pyReprStr(text)}`,
    )
  return value
}

const optionalInt = (text: string): number | null =>
  text === NULL ? null : int(text)

/** title.ratings: the votes and rating of each title with 100+ votes. */
const readRatings = (catalog: string, ratings: Dump) =>
  Effect.gen(function* () {
    const ratingById = new Map<string, readonly [number, number]>()
    yield* forEachBatch(
      tsvColumns(dumpPath(catalog, IMDB_RATINGS, ratings), [
        'tconst',
        'averageRating',
        'numVotes',
      ]),
      (rows) =>
        Effect.sync(() => {
          for (const [id, rating, votes] of rows) {
            const count = int(votes!)
            if (count >= MIN_VOTES)
              ratingById.set(id!, [pyParseFloat(rating!), count])
          }
        }),
    )
    return ratingById
  })

/** Where an episode sits: its show, season and number. */
type EpisodePlace = readonly [string, number | null, number | null]

/** An `episodios` row. */
type EpisodeRow = readonly [
  string,
  ...EpisodePlace,
  string,
  number | null,
  number | null,
]

/** title.episode: the place of each episode of a title with 100+ votes
 * (no other can be a show of the Catálogo). */
const readEpisodes = (
  catalog: string,
  episodes: Dump,
  ratingById: ReadonlyMap<string, unknown>,
) =>
  Effect.gen(function* () {
    const placeById = new Map<string, EpisodePlace>()
    yield* forEachBatch(
      tsvColumns(dumpPath(catalog, IMDB_EPISODES, episodes), [
        'tconst',
        'parentTconst',
        'seasonNumber',
        'episodeNumber',
      ]),
      (rows) =>
        Effect.sync(() => {
          for (const [episode, show, season, number] of rows)
            if (ratingById.has(show!))
              placeById.set(episode!, [
                show!,
                optionalInt(season!),
                optionalInt(number!),
              ])
        }),
    )
    return placeById
  })

/** What reading title.basics gathers besides the films. */
interface BasicsScan {
  readonly ratingById: ReadonlyMap<string, readonly [number, number]>
  readonly placeById: ReadonlyMap<string, EpisodePlace>
  readonly basics: Dump
  readonly ratings: Dump
  readonly adults: string[][]
  readonly genres: Array<readonly [string, number, string]>
  /** The shows loaded: only their episodes go in. */
  readonly shows: Set<string>
  readonly episodes: EpisodeRow[]
}

/** The `filmes` rows of a batch of title.basics; an adult title goes to
 * `adults` instead, each title's genres to `genres` and each episode of a
 * rated title to `episodes`. */
function* filmRows(scan: BasicsScan, rows: readonly string[][]) {
  for (const [
    film,
    type,
    title,
    original,
    adult,
    year,
    end,
    runtime,
    names,
  ] of rows) {
    if (type === EPISODE) {
      const place = scan.placeById.get(film!)
      if (place !== undefined)
        scan.episodes.push([
          film!,
          ...place,
          title!,
          optionalInt(year!),
          optionalInt(runtime!),
        ])
      continue
    }
    const kind = KIND_OF_TYPE.get(type!)
    if (kind === undefined) continue
    const rated = scan.ratingById.get(film!)
    if (rated === undefined) continue
    if (adult === '1') {
      const values = [film!, 'IMDb', scan.basics.date]
      scan.adults.push([factId('adultos', ...values), ...values])
      continue
    }
    if (adult !== '0')
      throw pythonError(
        'ValueError',
        `isAdult inesperado no IMDb para ${film}: ${pyReprStr(adult!)}`,
      )
    if (names !== NULL)
      names!
        .split(',')
        .forEach((genre, i) => scan.genres.push([film!, i + 1, genre]))
    if (kind === 'show') scan.shows.add(film!)
    yield [
      film!,
      title!,
      original === NULL ? null : original!,
      optionalInt(year!),
      optionalInt(runtime!),
      rated[1],
      rated[0],
      scan.basics.date,
      scan.ratings.date,
      kind,
      kind === 'show' ? optionalInt(end!) : null,
    ]
  }
}

export const loadImdb = (
  db: Connection,
  catalog: string,
  dumps: Dumps,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const basics = dumps.get(IMDB_BASICS)!
    const ratings = dumps.get(IMDB_RATINGS)!
    const episodes = dumps.get(IMDB_EPISODES)
    const ratingById = yield* readRatings(catalog, ratings)
    const scan: BasicsScan = {
      ratingById,
      placeById:
        episodes === undefined
          ? new Map()
          : yield* readEpisodes(catalog, episodes, ratingById),
      basics,
      ratings,
      adults: [],
      genres: [],
      shows: new Set(),
      episodes: [],
    }
    yield* forEachBatch(
      tsvColumns(dumpPath(catalog, IMDB_BASICS, basics), [
        'tconst',
        'titleType',
        'primaryTitle',
        'originalTitle',
        'isAdult',
        'startYear',
        'endYear',
        'runtimeMinutes',
        'genres',
      ]),
      (rows) =>
        db.runMany(
          `INSERT INTO filmes (id, titulo, titulo_original, ano, duracao_min, votos, nota_imdb, data_imdb, data_votos_imdb, kind, ano_fim)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          filmRows(scan, rows),
        ),
    )
    yield* db.runMany(
      'INSERT INTO adultos (fato_id, filme_id, fonte, data) VALUES (?, ?, ?, ?)',
      scan.adults,
    )
    yield* db.runMany(
      'INSERT INTO generos_imdb (filme_id, ordem, genero) VALUES (?, ?, ?)',
      scan.genres,
    )
    yield* db.runMany(
      `INSERT INTO episodios (id, serie_id, temporada, numero, titulo, ano, duracao_min)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      scan.episodes.filter(([, show]) => scan.shows.has(show)),
    )
  })
