import { Effect } from 'effect'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/Source.ts'
import {
  type EpisodeDetails,
  type ListedEpisode,
  type SeasonSizes,
  Tmdb,
} from '../sources/Tmdb.ts'
import { num, numOrNull, text } from '../sqlite/row.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { searchKey } from './search-key.ts'

// Which of TMDB's episodes is each episode of a season, when TMDB splits the show in another way (#3397): Dragon Ball Z
// is one season of 291 in the IMDb and nine in TMDB. With the same total, an episode is the one in the same place of
// the whole run. The total alone does not prove the order, since the IMDb lists some shows as they were produced and
// TMDB as they aired: a season with one name that TMDB gives to an episode in another place has no certain place, and
// neither has an episode of another year. What is left is the episode with the same name.

interface Episode {
  readonly season: number
  readonly number: number
  readonly name: string
  readonly year: number | null
}

interface Candidate {
  readonly pt: ListedEpisode | undefined
  readonly en: ListedEpisode | undefined
}

type Listed = ReadonlyMap<number, ListedEpisode>

/** A name that only counts the episode says nothing of which one it is. */
const COUNTED = /^((episode|episodio|chapter|capitulo) )?[\d ]*$/

const wholeRun = (show: string) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.map(
        db.all(
          `SELECT temporada, numero, titulo, ano FROM episodios
           WHERE serie_id = ? AND temporada > 0 AND numero > 0
           ORDER BY temporada, numero, id`,
          show,
        ),
        (rows) =>
          rows.map((row): Episode => ({
            season: num(row, 'temporada'),
            number: num(row, 'numero'),
            name: searchKey(text(row, 'titulo')),
            year: numOrNull(row, 'ano'),
          })),
      ),
    ),
  )

const sizesOf = (run: ReadonlyArray<Episode>): SeasonSizes =>
  new Map(
    [...Map.groupBy(run, (episode) => episode.season)].map(
      ([season, episodes]) => [season, episodes.length],
    ),
  )

const total = (sizes: SeasonSizes) =>
  [...sizes.values()].reduce((sum, size) => sum + size, 0)

/** Whether the two split the show the same way, up to `last`. */
const sameSplit = (a: SeasonSizes, b: SeasonSizes, last = Infinity) =>
  [...new Set([...a.keys(), ...b.keys()])].every(
    (season) => season > last || a.get(season) === b.get(season),
  )

/** The TMDB season and the place in it of the episode at `place` of the run. */
const placeIn = (sizes: SeasonSizes, place: number) => {
  let before = 0
  for (const [season, size] of sizes) {
    if (place < before + size) return { season, index: place - before }
    before += size
  }
  return undefined
}

const details = ({
  title,
  synopsis,
  still,
}: ListedEpisode): EpisodeDetails => ({
  ...(title && { title }),
  ...(synopsis && { synopsis }),
  ...(still && { still }),
})

const sameName = ({ name }: Episode, { pt, en }: Candidate) =>
  name !== '' &&
  [pt, en].some(
    (listed) => listed?.title !== undefined && searchKey(listed.title) === name,
  )

const sameYear = ({ year }: Episode, listed: ListedEpisode) =>
  year === null || listed.year === undefined || year === listed.year

/** Whether TMDB's season of this number may be the same one: as many episodes, each of the same year. */
const fits = (run: ReadonlyArray<Episode>, season: number, list: Listed) => {
  const episodes = run.filter((episode) => episode.season === season)
  return (
    list.size === episodes.length &&
    episodes.every((episode) => {
      const listed = list.get(episode.number)
      return listed !== undefined && sameYear(episode, listed)
    })
  )
}

/** The values found once. */
const single = (names: ReadonlyArray<string>) => {
  const counts = Map.groupBy(names, (name) => name)
  return new Set(names.filter((name) => counts.get(name)?.length === 1))
}

/** Whether TMDB gives the name of one of these episodes to another one. */
const inAnotherOrder = (
  episodes: ReadonlyArray<Episode>,
  candidates: ReadonlyArray<Candidate>,
  english: ReadonlyArray<string>,
) => {
  const listed = single(english)
  const own = single(episodes.map(({ name }) => name))
  return episodes.some(
    (episode, n) =>
      !COUNTED.test(episode.name) &&
      own.has(episode.name) &&
      listed.has(episode.name) &&
      !sameName(episode, candidates[n]!),
  )
}

/** The seasons of TMDB, in both languages: the Catálogo's names are the IMDb's, most of them English. */
const listSeasons = (show: string, seasons: ReadonlyArray<number>) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const lists = yield* Effect.forEach(
      seasons.flatMap((season) => [
        { season, language: 'pt-BR' as const },
        { season, language: 'en-US' as const },
      ]),
      ({ season, language }) => tmdb.season(show, season, language),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    return new Map(
      seasons.map((season, n) => [
        season,
        { pt: lists[2 * n]!, en: lists[2 * n + 1]! },
      ]),
    )
  })

/** What TMDB says of the episodes of `season` that `numbers` has, when it splits the show as `sizes`. */
const placed = (
  show: string,
  run: ReadonlyArray<Episode>,
  sizes: SeasonSizes,
  season: number,
  numbers: ReadonlySet<number>,
): Effect.Effect<Listed, EngineError | SqliteError, Tmdb | Run> =>
  Effect.gen(function* () {
    const byPlace = total(sizes) === run.length
    const start = run.findIndex((episode) => episode.season === season)
    const episodes = run.filter((episode) => episode.season === season)
    const places = episodes.map((_, n) =>
      byPlace ? placeIn(sizes, start + n) : { season, index: -1 },
    )
    const wanted = episodes.flatMap(({ number }, n) =>
      numbers.has(number) ? [places[n]!.season] : [],
    )
    const lists = yield* listSeasons(show, [...new Set(wanted)])
    const candidates = episodes.map(({ number }, n): Candidate => {
      const { season: listed, index } = places[n]!
      const list = lists.get(listed)
      const key = byPlace
        ? [...(list?.pt.keys() ?? [])].toSorted((a, b) => a - b)[index]
        : number
      return {
        pt: key === undefined ? undefined : list?.pt.get(key),
        en: key === undefined ? undefined : list?.en.get(key),
      }
    })
    const certain =
      (byPlace || sameSplit(sizesOf(run), sizes, season)) &&
      [...lists].every(
        ([listed, { pt, en }]) =>
          pt.size === sizes.get(listed) && en.size === pt.size,
      ) &&
      !inAnotherOrder(
        episodes,
        candidates,
        [...lists.values()].flatMap(({ en }) =>
          [...en.values()].map(({ title }) => searchKey(title ?? '')),
        ),
      )
    return new Map(
      episodes.flatMap((episode, n) => {
        const candidate = candidates[n]!
        const { pt } = candidate
        if (pt === undefined || !numbers.has(episode.number)) return []
        return (certain && sameYear(episode, pt)) ||
          sameName(episode, candidate)
          ? [[episode.number, pt] as const]
          : []
      }),
    )
  })

/** What TMDB says of the episodes `numbers` of a season, by number. A show it splits as the IMDb costs the request of
 * the season and no other: the split comes with the page of the show, and is asked for only when it did not and the
 * season does not fit. */
export const seasonByPlace = (
  show: string,
  season: number,
  numbers: ReadonlySet<number>,
): Effect.Effect<
  ReadonlyMap<number, EpisodeDetails>,
  EngineError | SqliteError,
  Sqlite | Tmdb | Run
> =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const run = yield* wholeRun(show)
    const own = sizesOf(run)
    const asIs = tmdb.season(show, season)
    const cached = yield* tmdb.cachedSeasonSizes(show)
    if (cached === undefined) {
      const list = yield* asIs
      if (fits(run, season, list)) return list
    }
    const sizes = cached ?? (yield* tmdb.seasonSizes(show))
    return sizes !== undefined && sameSplit(own, sizes)
      ? yield* asIs
      : yield* placed(show, run, sizes ?? new Map(), season, numbers)
  }).pipe(
    Effect.map(
      (list) =>
        new Map([...list].map(([number, listed]) => [number, details(listed)])),
    ),
  )
