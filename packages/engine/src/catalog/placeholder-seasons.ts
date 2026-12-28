import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { Run } from '../runtime/Run.ts'
import type { SourceCache } from '../sources/SourceCache.ts'
import type { Tmdb } from '../sources/Tmdb.ts'
import { text } from '../sqlite/row.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import { episodeCalendar } from './episode-names.ts'
import { unlistedIn } from './season-places.ts'

// The IMDb lists one Episódio for each season a show was renewed for, long before there is anything of it (#4950):
// Rick and Morty had one in each of the seasons 10, 11 and 12. A season that is only that is left out of what a screen
// lists and counts. Nothing is deleted, since a mark may point at it, and an Episódio asked for by its id is still
// found.

/** A season with how many numbered Episódios it has, and one of them. */
interface Season {
  readonly season: number
  readonly size: number
  readonly episode: string
}

/** The seasons of an ordered list of Episódios. */
export const seasonsIn = (
  episodes: ReadonlyArray<{
    readonly episode: string
    readonly season: number | null
  }>,
): ReadonlyArray<Season> =>
  [...Map.groupBy(episodes, (e) => e.season ?? 0)].map(([season, list]) => ({
    season,
    size: list.length,
    episode: list[0]!.episode,
  }))

/** What the rule reads: only what is kept here, never TMDB itself. */
export type PlaceholderServices = DataStore | Run | SourceCache | Tmdb

/** The Episódios alone in their season, from the last season back to the
 * first one that has more. The first season of a show is never one. */
const aloneAtTheEnd = (all: ReadonlyArray<Season>) => {
  const seasons = all.toSorted((a, b) => b.season - a.season)
  const more = seasons.findIndex(({ size }) => size !== 1)
  return seasons.slice(0, more < 0 ? -1 : more)
}

const placeholdersOf = Effect.fnUntraced(function* (
  db: Connection,
  show: string,
  alone: ReadonlyArray<Season>,
) {
  const unlisted = new Set(yield* unlistedIn(db, show))
  const coming = alone.filter(({ season }) => unlisted.has(season))
  if (coming.length === 0) return []
  const dated = yield* episodeCalendar(
    show,
    coming.map(({ season }) => season),
  )
  // The ones before a season with a day are no placeholders either.
  const day = coming.findIndex((e) => dated(e).airDate !== undefined)
  return coming
    .slice(0, day < 0 ? coming.length : day)
    .map(({ episode }) => episode)
})

/** Of `ids`, the ones any of `people` marked, rated or not, under any id of the work (#3377). */
const markedBy = Effect.fnUntraced(function* (
  db: Connection,
  ids: ReadonlyArray<string>,
  people: ReadonlyArray<string>,
) {
  const { episodeIds } = db.releases()
  const rows = yield* db.all(
    `SELECT DISTINCT episodio_id FROM episodios_vistos
     WHERE pessoa IN (SELECT value FROM json_each(?))
       AND episodio_id IN (SELECT value FROM json_each(?))`,
    JSON.stringify(people),
    JSON.stringify(ids.flatMap(episodeIds)),
  )
  return new Set(rows.flatMap((row) => episodeIds(text(row, 'episodio_id'))))
})

/** The placeholders among the Episódios of each show, but for the ones that
 * any of `people` marked. A failed read of what is kept hides nothing. */
export const placeholdersIn = (
  db: Connection,
  shows: ReadonlyMap<string, ReadonlyArray<Season>>,
  people: ReadonlyArray<string>,
): Effect.Effect<ReadonlySet<string>, never, PlaceholderServices> =>
  Effect.gen(function* () {
    const found: string[] = []
    for (const [show, seasons] of shows) {
      const alone = aloneAtTheEnd(seasons)
      if (alone.length > 0)
        found.push(...(yield* placeholdersOf(db, show, alone)))
    }
    if (found.length === 0 || people.length === 0) return new Set(found)
    const marked = yield* markedBy(db, found, people)
    return new Set(found.filter((id) => !marked.has(id)))
  }).pipe(
    Effect.catch((error) =>
      // The kind alone.
      Effect.as(
        Effect.logWarning(
          `placeholder seasons: ${'code' in error ? error.code : error._tag}`,
        ),
        new Set<string>(),
      ),
    ),
  )
