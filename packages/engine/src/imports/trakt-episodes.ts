// The episodes of a Trakt export in the Catálogo (#514): by the episode's
// IMDb id, else by the show's IMDb id with the season and the number in
// `episodios`. One row per episode: the date of the first time she watched
// (or rated) it, and her latest rating. What does not resolve is reported
// like a film outside the Catálogo.

import { Effect } from 'effect'
import type { ImportedEpisode } from '../episodes/merge.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import type { Connection, Row, SqliteError } from '../sqlite/Sqlite.ts'
import type { TraktEpisodeRow } from './trakt-export.ts'

/** An episode the Catálogo could not resolve, as the report shows it. */
export interface TraktUnresolvedEpisode {
  readonly show: string | null
  readonly showImdb: string | null
  readonly season: number | null
  readonly number: number | null
  readonly imdb: string | null
}

interface TraktEpisodes {
  readonly episodes: readonly ImportedEpisode[]
  readonly unresolved: readonly TraktUnresolvedEpisode[]
}

const SELECT = `SELECT e.id, e.serie_id, e.temporada, e.numero, e.titulo,
  f.titulo AS serie FROM episodios e
  JOIN filmes f ON f.id = e.serie_id AND f.kind = 'show'`

/** The episodes at the row's place in its show: one, or none. */
const byPlace = (
  db: Connection,
  row: TraktEpisodeRow,
): Effect.Effect<readonly Row[], SqliteError> => {
  const { season, number } = row.episode
  if (row.show.imdb === null || season === null || number === null)
    return Effect.succeed([])
  return db.all(
    `${SELECT} WHERE e.serie_id = ? AND e.temporada = ? AND e.numero = ?`,
    row.show.imdb,
    season,
    number,
  )
}

const find = (
  db: Connection,
  row: TraktEpisodeRow,
): Effect.Effect<Row | undefined, SqliteError> =>
  Effect.gen(function* () {
    const imdb = row.episode.imdb
    const direct =
      imdb === null
        ? undefined
        : yield* db.get(`${SELECT} WHERE e.id = ?`, imdb)
    if (direct !== undefined) return direct
    const placed = yield* byPlace(db, row)
    return placed.length === 1 ? placed[0] : undefined
  })

const labelOf = (found: Row): string => {
  const season = numOrNull(found, 'temporada')
  const number = numOrNull(found, 'numero')
  const title = text(found, 'titulo')
  return season === null || number === null
    ? title
    : `T${season}E${number} ${title}`
}

const unresolvedOf = (row: TraktEpisodeRow): TraktUnresolvedEpisode => ({
  show: row.show.name,
  showImdb: row.show.imdb,
  season: row.episode.season,
  number: row.episode.number,
  imdb: row.episode.imdb,
})

const placeKey = (row: TraktEpisodeRow) =>
  JSON.stringify([
    row.show.imdb ?? row.show.name,
    row.episode.season,
    row.episode.number,
    row.episode.imdb,
  ])

/** One episode from its rows: the earliest instant, the latest rating. */
const merged = (found: Row, rows: readonly TraktEpisodeRow[]) => {
  const byTime = [...rows].sort((a, b) => a.instant.localeCompare(b.instant))
  const rating = byTime.findLast((r) => r.rating !== null)?.rating ?? null
  return {
    show: text(found, 'serie_id'),
    showLabel: text(found, 'serie'),
    episode: text(found, 'id'),
    episodeLabel: labelOf(found),
    date: byTime[0]!.instant.slice(0, 10),
    rating,
  } satisfies ImportedEpisode
}

/** The export's episodes the Catálogo has, each once, and the ones it does
 * not have, each once. */
export const resolveTraktEpisodes = (
  db: Connection,
  rows: readonly TraktEpisodeRow[],
): Effect.Effect<TraktEpisodes, SqliteError> =>
  Effect.gen(function* () {
    const found = new Map<string, { row: Row; rows: TraktEpisodeRow[] }>()
    const unresolved = new Map<string, TraktUnresolvedEpisode>()
    for (const row of rows) {
      const episode = yield* find(db, row)
      if (episode === undefined) {
        unresolved.set(placeKey(row), unresolvedOf(row))
        continue
      }
      const id = text(episode, 'id')
      const entry = found.get(id) ?? { row: episode, rows: [] }
      entry.rows.push(row)
      found.set(id, entry)
    }
    return {
      episodes: [...found.values()].map((e) => merged(e.row, e.rows)),
      unresolved: [...unresolved.values()],
    }
  })
