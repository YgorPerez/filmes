import {
  outsideEntriesOf,
  type OutsideEntry,
} from '../catalog/anime-entries.ts'
import { isAnimeSql } from '../catalog/title-kind.ts'
import { Effect } from 'effect'
import { isProvisional } from '../episodes/added.ts'
import type { LiveService, ServiceTitle } from '../sources/connected-service.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import { text, numOrNull } from '../sqlite/row.ts'
import type { Ledger, Observation } from './service-agreement.ts'
import { partKey } from './service-snapshot.ts'

// One lookup per show. Never turn a partial or one-to-many match into
// a watch of a whole outside episode.
/** The title a row goes there by; null with none, or with more than one. */
export const target = Effect.fnUntraced(function* (
  service: LiveService,
  row: Observation,
  places: Map<string, ServiceTitle>,
  mapped: Map<string, readonly OutsideEntry[]>,
  anime: Set<string>,
) {
  const { kind, id } = row
  // No service knows an id of ours.
  if (kind === 'episode' && service.episodeIds && isProvisional(id)) return null
  const direct: ServiceTitle = { kind, ids: { imdb: id } }
  const title =
    kind === 'episode' && !service.episodeIds ? places.get(id) : direct
  const imdb = title?.ids.imdb
  if (!title || !imdb) return null
  const base = service.numbers[0]
  if (base === 'imdb') return row.part ? null : title
  const entries = mapped.get(imdb) ?? (yield* outsideEntriesOf(imdb))
  mapped.set(imdb, entries)
  if (base === 'simkl' && !anime.has(imdb) && !entries.length)
    return row.part ? null : title
  // A single outside entry and the Finder title describe the same show.
  // A split show needs a part-specific score or state.
  if (kind === 'show' && !row.part && entries.length > 1) return null
  const matches = entries.flatMap((entry) =>
    entry.sites.flatMap((site): ServiceTitle[] => {
      if (site.site !== base || (row.part && partKey(entry) !== row.part))
        return []
      const ids = { [site.site]: String(site.id) }
      if (kind !== 'episode')
        return site.ranges.length ? [{ kind, ids, anime: true }] : []
      const { season, number } = title
      if (number === undefined) return []
      return site.ranges.flatMap(
        ({ first, last, season: at, from, to }): ServiceTitle[] => {
          if (
            at !== season ||
            from === null ||
            to === null ||
            number < from ||
            number > to ||
            last - first !== to - from
          )
            return []
          return [{ kind, ids, anime: true, number: first + number - from }]
        },
      )
    }),
  )
  return matches.length === 1 ? matches[0]! : null
})

/** Where each Episódio of the rows is, and which titles are anime. */
export const positions = Effect.fnUntraced(function* (
  db: Connection,
  ledger: Ledger,
) {
  const episodes = [...ledger.values()]
    .filter((item) => item.kind === 'episode')
    .map((item) => item.id)
  const rows = yield* db.all(
    'SELECT id, serie_id, temporada, numero FROM episodios WHERE id IN (SELECT value FROM json_each(?))',
    JSON.stringify(episodes),
  )
  const result = new Map<string, ServiceTitle>()
  for (const row of rows) {
    const season = numOrNull(row, 'temporada')
    const number = numOrNull(row, 'numero')
    if (season !== null && number !== null)
      result.set(text(row, 'id'), {
        kind: 'episode',
        ids: { imdb: text(row, 'serie_id') },
        season,
        number,
      })
  }
  const ids = [
    ...new Set(
      [...ledger.values()].map((row) => result.get(row.id)?.ids.imdb ?? row.id),
    ),
  ]
  const anime = new Set(
    (yield* db.all(
      'SELECT f.id FROM filmes f WHERE f.id IN (SELECT value FROM json_each(?)) AND ' +
        isAnimeSql('f'),
      JSON.stringify(ids),
    )).map((row) => text(row, 'id')),
  )
  const undated = [...ledger.values()].flatMap(({ field, value, at, id }) =>
    field === 'watched' && value === 'watched' && at === null ? [id] : [],
  )
  /** The year each one watched on no day came out. */
  const released = new Map<string, number>()
  if (undated.length > 0)
    for (const row of yield* db.all(
      `SELECT id, ano FROM filmes WHERE id IN (SELECT value FROM json_each(?1))
       UNION ALL SELECT id, ano FROM episodios WHERE id IN (SELECT value FROM json_each(?1))`,
      JSON.stringify(undated),
    )) {
      const year = numOrNull(row, 'ano')
      if (year !== null) released.set(text(row, 'id'), year)
    }
  return { places: result, anime, released }
})
