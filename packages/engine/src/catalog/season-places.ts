import type { EpisodeDetails } from '../sources/tmdb-season.ts'
import { Effect } from 'effect'
import { addDays } from '../compat/days.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/concurrency.ts'
import { type ListedEpisode, type SeasonSizes, Tmdb } from '../sources/Tmdb.ts'
import { num, numOrNull, text } from '../sqlite/row.ts'
import { type Connection, Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { searchKey } from './search-key.ts'

// Which of TMDB's episodes is each episode of a season, when TMDB splits the show in another way (#3397): Dragon Ball Z
// is one season of 291 in the IMDb and nine in TMDB. With the same total, an episode is the one in the same place of
// the whole run. The total alone does not prove the order, since the IMDb lists some shows as they were produced and
// TMDB as they aired: a season with one name that TMDB gives to an episode in another place has no certain place, and
// neither has an episode of another year. What is left is the episode with the same name.
//
// With another total, as in a show still on air, a season is the one of the same number when its own names, or its
// years when it has no names, speak for it.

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

type Language = 'pt-BR' | 'en-US'

/** A name that only counts the episode says nothing of which one it is. */
const COUNTED = /^((episode|episodio|chapter|capitulo) )?[\d ]*$/

const runIn = (db: Connection, show: string) =>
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
  )

const wholeRun = (show: string) =>
  Effect.flatMap(Sqlite, (sqlite) => sqlite.read((db) => runIn(db, show)))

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

const sameName = ({ name }: Episode, { pt, en }: Candidate) =>
  name !== '' &&
  [pt, en].some(
    (listed) => listed?.title !== undefined && searchKey(listed.title) === name,
  )

const sameYear = ({ year }: Episode, listed: EpisodeDetails) =>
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

/** How many of a name's words another one has. The short ones are in too many names to tell them apart. */
const sharedWords = (name: string, title: string | undefined) => {
  const words = new Set(searchKey(title ?? '').split(' '))
  return [...new Set(name.split(' '))].filter(
    (word) => word.length > 3 && words.has(word),
  ).length
}

/** What a name says of its place in TMDB's season of the same number: that it shares the most words with the episode
 * there (`near`) or with another one (`elsewhere`), or nothing (`unknown`). */
const likeness = (
  { name }: Episode,
  { pt, en }: Candidate,
  titles: ReadonlyArray<string | undefined>,
) => {
  const shared = (title: string | undefined) => sharedWords(name, title)
  const here = Math.max(shared(pt?.title), shared(en?.title))
  if (titles.some((title) => shared(title) > here)) return 'elsewhere'
  return here > 0 ? 'near' : 'unknown'
}

/** What each name of a season says, `same` when it is the one there. A name that only counts, on either side, is left
 * out. */
const nameVotes = (
  episodes: ReadonlyArray<Episode>,
  candidates: ReadonlyArray<Candidate>,
  titles: ReadonlyArray<string | undefined>,
) =>
  episodes.flatMap((episode, n) => {
    const candidate = candidates[n]!
    if (COUNTED.test(episode.name)) return []
    if (sameName(episode, candidate)) return ['same']
    return COUNTED.test(searchKey(candidate.en?.title ?? ''))
      ? []
      : [likeness(episode, candidate, titles)]
  })

/** Whether TMDB's season of the same number is this one (#3397): half of the names are the same in their place, or half
 * are alike and none is more like another's. Without names the years decide, when none differs; one that a side does not
 * know, as of an episode to come, says nothing. Names alike in fewer places are in another language, and then the years
 * decide only when there are two, since a single one does not show the order. */
const speakForIt = (
  episodes: ReadonlyArray<Episode>,
  candidates: ReadonlyArray<Candidate>,
  titles: ReadonlyArray<string | undefined>,
) => {
  const votes = nameVotes(episodes, candidates, titles)
  const half = (...kinds: ReadonlyArray<string>) =>
    votes.filter((vote) => kinds.includes(vote)).length * 2 >= votes.length
  const years = candidates.flatMap(({ pt }) => pt?.year ?? [])
  const yearsAgree = episodes.every((episode, n) => {
    const { pt } = candidates[n]!
    return pt === undefined || sameYear(episode, pt)
  })
  if (votes.length === 0) return yearsAgree
  if (half('same')) return true
  if (votes.includes('elsewhere')) return false
  return half('same', 'near') || (yearsAgree && new Set(years).size > 1)
}

/** The seasons of TMDB, in both languages: the Catálogo's names are the IMDb's, most of them English. */
const listSeasons = (
  show: string,
  seasons: ReadonlyArray<number>,
  sizes: SeasonSizes,
) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const lists = yield* Effect.forEach(
      seasons.flatMap((season) => [
        { season, language: 'pt-BR' as const },
        { season, language: 'en-US' as const },
      ]),
      ({ season, language }) =>
        tmdb.season(show, season, language, sizes.get(season)),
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
  language: Language,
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
    const lists = yield* listSeasons(show, [...new Set(wanted)], sizes)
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
      (byPlace ||
        sameSplit(sizesOf(run), sizes, season) ||
        speakForIt(
          episodes,
          candidates,
          [...lists.values()].flatMap(({ pt, en }) =>
            [...pt.values(), ...en.values()].map(({ title }) => title),
          ),
        )) &&
      [...lists].every(
        ([listed, { pt, en }]) =>
          en.size === pt.size && (!byPlace || pt.size === sizes.get(listed)),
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
        const listed = language === 'pt-BR' ? candidate.pt : candidate.en
        if (listed === undefined || !numbers.has(episode.number)) return []
        return (certain && sameYear(episode, listed)) ||
          sameName(episode, candidate)
          ? [[episode.number, listed] as const]
          : []
      }),
    )
  })

/** Where TMDB puts an Episódio. */
export interface TmdbPlace {
  readonly season: number
  readonly number: number
}

/** The IMDb's season and number of each regular episode TMDB lists of `show`, by TMDB's, as `TmdbPlace` keys
 * (`placeKey`): only the certain ones. `undefined` when TMDB gives no split. */
export const episodesByTmdbPlace = Effect.fnUntraced(function* (show: string) {
  const tmdb = yield* Tmdb
  const run = yield* wholeRun(show)
  const sizes = yield* tmdb.seasonSizes(show)
  if (sizes === undefined) return undefined
  const places = new Map<string, TmdbPlace>()
  if (sameSplit(sizesOf(run), sizes)) {
    for (const { season, number } of run)
      places.set(placeKey({ season, number }), { season, number })
    return places
  }
  for (const [season, episodes] of Map.groupBy(run, (e) => e.season)) {
    const numbers = new Set(episodes.map(({ number }) => number))
    const listed = yield* placed(show, run, sizes, season, numbers, 'pt-BR')
    for (const [number, { place }] of listed)
      places.set(placeKey(place), { season, number })
  }
  return places
})

export const placeKey = ({ season, number }: TmdbPlace) => `${season}:${number}`

/** What TMDB says of the episodes `numbers` of a season, by number. A show it splits as the IMDb costs the request of
 * the season and no other: the split comes with the page of the show, and is asked for only when it did not and the
 * season does not fit. */
export const seasonByPlace = (
  show: string,
  season: number,
  numbers: ReadonlySet<number>,
  language: Language = 'pt-BR',
): Effect.Effect<
  ReadonlyMap<number, EpisodeDetails>,
  EngineError | SqliteError,
  Sqlite | Tmdb | Run
> =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const run = yield* wholeRun(show)
    const own = sizesOf(run)
    const asIs = tmdb.season(show, season, language, own.get(season))
    const cached = yield* tmdb.cachedSeasonSizes(show)
    if (cached === undefined) {
      const list = yield* asIs
      if (fits(run, season, list)) return list
    }
    const sizes = cached ?? (yield* tmdb.seasonSizes(show))
    return sizes !== undefined && sameSplit(own, sizes)
      ? yield* asIs
      : yield* placed(show, run, sizes ?? new Map(), season, numbers, language)
  }).pipe(
    // TMDB's own place stays here.
    Effect.map(
      (list) =>
        new Map(
          [...list].map(([number, { place: _place, ...told }]) => [
            number,
            told,
          ]),
        ),
    ),
  )

/** How old TMDB's answer may be to speak for a season of this year. */
const RECENT_DAYS = 7

/** The last seasons of `show` that the IMDb lists before they air and TMDB does not have at all (#4920). It asks TMDB
 * nothing: with no answer kept, as when TMDB failed, there is none. A season that TMDB only numbers differently is
 * not one of them: its Episódios are in TMDB's total. Nor is one TMDB does not know that may have aired: of a past
 * year, of this year when the answer is old, or of a show that ended. */
export const unlistedSeasons = (show: string) =>
  Effect.flatMap(Sqlite, (sqlite) => sqlite.read((db) => unlistedIn(db, show)))

/** Has TMDB asked again which seasons it has, once a day at most, for
 * `unlistedSeasons` to read. */
export const refreshListedSeasons = (show: string) =>
  Effect.flatMap(Tmdb, (tmdb) => tmdb.refreshAirings(show))

/** `unlistedSeasons` over a connection already open. */
export const unlistedIn = Effect.fnUntraced(function* (
  db: Connection,
  show: string,
) {
  const kept = yield* (yield* Tmdb).keptShow(show)
  if (!kept || kept.ended) return []
  const { today } = yield* Run
  const run = yield* runIn(db, show)
  const start = run.findIndex(({ season }) => !kept.sizes.has(season))
  if (start < 0) return []
  const listed = run.slice(0, start)
  const unlisted = run.slice(start)
  if (total(kept.sizes) > listed.length) return []
  const thisYear = Number(today.slice(0, 4))
  const recent = addDays(kept.fetchedOn, RECENT_DAYS) >= today
  const toCome = unlisted.every(
    ({ season, year }) =>
      !kept.sizes.has(season) &&
      (year === null || year > thisYear || (year === thisYear && recent)),
  )
  return toCome ? [...new Set(unlisted.map(({ season }) => season))] : []
})
