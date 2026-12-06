// The Séries de TV of a TV Time backup in the Catálogo (#517, research
// #508). A show resolves by the Liberator's IMDb id, else by its TheTVDB
// id through Wikidata's P4835, offline, else through TMDB's /find; what
// none places is reported. An episode resolves by the Liberator's IMDb id
// of it under that show, else by the show with the season and the number
// in `episodios`, as the Trakt ZIP's (#514). One per episode: the first
// day she watched it, and her rating.

import { Effect } from 'effect'
import type { ImportedEpisode } from '../episodes/merge.ts'
import type { Run } from '../runtime/Run.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import type { Connection, Row, SqliteError } from '../sqlite/Sqlite.ts'
import type {
  TvTimeEpisode,
  TvTimeShow,
  TvTimeShows,
} from './tvtime-shows-backup.ts'

/** A show none of the routes placed. */
export interface TvTimeUnresolvedShow {
  readonly name: string | null
  readonly tvdb: string | null
}

/** An episode the Catálogo did not place. */
export interface TvTimeUnresolvedEpisode {
  readonly show: string | null
  readonly tvdb: string | null
  readonly season: number | null
  readonly number: number | null
}

export interface TvTimeShowsResolved {
  /** The show's tconst by its TheTVDB id, for the kept copy. */
  readonly byTvdb: ReadonlyMap<string, string>
  /** Shows of the backup the Catálogo has. */
  readonly resolved: number
  readonly unresolved: readonly TvTimeUnresolvedShow[]
}

const showKey = (show: TvTimeShow) =>
  show.tvdb ?? show.resolved ?? show.imdb ?? show.name ?? ''

const isShow = (db: Connection, tconst: string | null) =>
  tconst === null
    ? Effect.succeed(false)
    : Effect.map(
        db.get("SELECT 1 FROM filmes WHERE id = ? AND kind = 'show'", tconst),
        (row) => row !== undefined,
      )

/** The one show of the Catálogo Wikidata gives the TheTVDB id. */
const byP4835 = (db: Connection, tvdb: string) =>
  Effect.map(
    db.all(
      `SELECT DISTINCT f.id FROM metadados_wikidata t
       JOIN metadados_wikidata i ON i.item = t.item AND i.propriedade = 'P345'
       JOIN filmes f ON f.id = i.valor AND f.kind = 'show'
       WHERE t.propriedade = 'P4835' AND t.valor = ?`,
      tvdb,
    ),
    (rows) => (rows.length === 1 ? text(rows[0]!, 'id') : null),
  )

const resolveShow = (
  db: Connection,
  show: TvTimeShow,
): Effect.Effect<string | null, EngineError | SqliteError, Tmdb | Run> =>
  Effect.gen(function* () {
    for (const tconst of [show.resolved, show.imdb])
      if (yield* isShow(db, tconst)) return tconst
    if (show.tvdb === null) return null
    const wikidata = yield* byP4835(db, show.tvdb)
    if (wikidata !== null) return wikidata
    const tmdb = (yield* (yield* Tmdb).showImdbId(show.tvdb)) ?? null
    return (yield* isShow(db, tmdb)) ? tmdb : null
  })

const showsOf = ({ episodes, listed }: TvTimeShows) =>
  [...episodes, ...listed].map((e) => e.show)

/** Each show of the backup, placed once. */
export const resolveTvTimeShows = (
  db: Connection,
  backup: TvTimeShows,
): Effect.Effect<
  TvTimeShowsResolved & { readonly byKey: ReadonlyMap<string, string> },
  EngineError | SqliteError,
  Tmdb | Run
> =>
  Effect.gen(function* () {
    const byKey = new Map<string, string | null>()
    const unresolved: TvTimeUnresolvedShow[] = []
    for (const show of showsOf(backup)) {
      const key = showKey(show)
      if (byKey.has(key)) continue
      const tconst = yield* resolveShow(db, show)
      byKey.set(key, tconst)
      if (tconst === null) unresolved.push({ name: show.name, tvdb: show.tvdb })
    }
    const found = new Map(
      [...byKey].flatMap(([k, v]) => (v === null ? [] : [[k, v] as const])),
    )
    const byTvdb = new Map<string, string>()
    for (const show of showsOf(backup)) {
      const tconst = found.get(showKey(show))
      if (show.tvdb !== null && tconst !== undefined)
        byTvdb.set(show.tvdb, tconst)
    }
    return {
      byKey: found,
      byTvdb,
      resolved: new Set(found.values()).size,
      unresolved,
    }
  })

const SELECT = `SELECT e.id, e.serie_id, e.temporada, e.numero, e.titulo,
  f.titulo AS serie FROM episodios e
  JOIN filmes f ON f.id = e.serie_id AND f.kind = 'show'`

const findEpisode = (
  db: Connection,
  show: string,
  e: TvTimeEpisode,
): Effect.Effect<Row | undefined, SqliteError> =>
  Effect.gen(function* () {
    if (e.imdb !== null) {
      const direct = yield* db.get(
        `${SELECT} WHERE e.id = ? AND e.serie_id = ?`,
        e.imdb,
        show,
      )
      if (direct !== undefined) return direct
    }
    if (e.season === null || e.number === null) return undefined
    const placed = yield* db.all(
      `${SELECT} WHERE e.serie_id = ? AND e.temporada = ? AND e.numero = ?`,
      show,
      e.season,
      e.number,
    )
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

/** One episode from its watches: the first day, else no day (`today`,
 * undated), and the latest rating. */
const merged = (
  found: Row,
  watches: readonly TvTimeEpisode[],
  today: string,
): ImportedEpisode => {
  const dated = watches
    .map((w) => w.date)
    .filter((d): d is string => d !== null)
    .sort()
  const byTime = [...watches].sort((a, b) =>
    (a.date ?? '').localeCompare(b.date ?? ''),
  )
  return {
    show: text(found, 'serie_id'),
    showLabel: text(found, 'serie'),
    episode: text(found, 'id'),
    episodeLabel: labelOf(found),
    date: dated[0] ?? today,
    undated: dated.length === 0,
    rating: byTime.findLast((w) => w.rating !== null)?.rating ?? null,
  }
}

/** The backup's episodes the Catálogo has, each once, and the ones it does
 * not, each once. */
export const resolveTvTimeEpisodes = (
  db: Connection,
  episodes: readonly TvTimeEpisode[],
  shows: ReadonlyMap<string, string>,
  today: string,
): Effect.Effect<
  {
    readonly episodes: readonly ImportedEpisode[]
    readonly unresolved: readonly TvTimeUnresolvedEpisode[]
  },
  SqliteError
> =>
  Effect.gen(function* () {
    const found = new Map<string, { row: Row; watches: TvTimeEpisode[] }>()
    const unresolved = new Map<string, TvTimeUnresolvedEpisode>()
    for (const e of episodes) {
      const show = shows.get(showKey(e.show))
      const row =
        show === undefined ? undefined : yield* findEpisode(db, show, e)
      if (row === undefined) {
        const missing = {
          show: e.show.name,
          tvdb: e.show.tvdb,
          season: e.season,
          number: e.number,
        }
        unresolved.set(JSON.stringify(missing), missing)
        continue
      }
      const id = text(row, 'id')
      const entry = found.get(id) ?? { row, watches: [] }
      entry.watches.push(e)
      found.set(id, entry)
    }
    return {
      episodes: [...found.values()].map((e) => merged(e.row, e.watches, today)),
      unresolved: [...unresolved.values()],
    }
  })
