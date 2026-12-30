import { Effect, Schema } from 'effect'
import { Environment } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import { num, text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import {
  ANIME_SITES,
  AnimeMapStore,
  boundsOf,
  isFilm,
  isRegular,
  RANGED_SITES,
  type AnimeEntry,
  type AnimeMapReader,
  type AnimeRange,
  type AnimeSite,
  type KnownSeason,
  type RangedSite,
} from './anime-map.ts'
import {
  episodesByTmdbPlace,
  placeKey,
  type TmdbPlace,
} from './season-places.ts'

// Which Episódio is an episode of an entry of AniList, MyAnimeList, AniDB, Kitsu or Simkl, and back (#4184), over the
// map `anime-map.ts` keeps. The Finder's Episódios are the IMDb's; the map's ranges point at seasons of TMDB and
// TheTVDB, which may split the show in another way. So an episode is certain in one of these ways, in order:
//
// 1. `config/anime_ids.toml` says it.
// 2. The map points at the IMDb: a film, or a season of a show.
// 3. The entry is the whole show: the IMDb has a single season with as many episodes, from 1 on, and no other entry has
//    a part of it.
// 4. The season has as many episodes as the IMDb's of the same number, and so has each one before it, and no entry of
//    the Título is a season of another show there.
// 5. TMDB's list says which Episódio is in that place (`season-places.ts`), by its names and years.
//
// Anything else does not resolve, and the answer says why. Kitsu and Simkl have no ranges: they split an anime as
// AniList and MyAnimeList do, so theirs are the ones of the same entry there.

/** `config/anime_ids.toml`: our own matches, which win over both files. */
const AnimeIdsToml = Schema.Struct({
  entries: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        site: Schema.Literals(ANIME_SITES),
        id: Schema.Int,
        /** Without it, the entry is of no Título. */
        title: Schema.optionalKey(Schema.String),
        ranges: Schema.optionalKey(
          Schema.Array(
            Schema.Struct({
              first: Schema.Int,
              last: Schema.Int,
              season: Schema.Int,
              /** The Episódio of `first`. */
              episode: Schema.Int,
            }),
          ),
        ),
      }),
    ),
  ),
})
type Override = NonNullable<(typeof AnimeIdsToml.Type)['entries']>[number]

/** Why an outside entry, or an episode of it, does not resolve. */
export type AnimeUnresolved =
  /** No map was downloaded yet. */
  | 'no_map'
  /** The map has no such entry. */
  | 'unknown_entry'
  /** Nobody says which IMDb title it is, or our override says it is none. */
  | 'no_title'
  /** It may be of more than one title. */
  | 'several_titles'
  /** The title is not in the Catálogo. */
  | 'not_in_catalog'
  /** It is a special of the show, which the IMDb does not list as an episode. */
  | 'special'
  /** The map has no episode of this number. */
  | 'no_episode'
  /** The seasons outside and the IMDb's do not line up for certain. */
  | 'not_aligned'
  /** TMDB, which could tell, did not answer: another try may resolve. */
  | 'source_unavailable'

export interface OutsideEpisode {
  readonly site: AnimeSite
  readonly id: number
  /** As the site numbers it, from 1. Without it, only the title is asked. */
  readonly episode?: number
}

export interface AnimeEpisode extends TmdbPlace {
  /** The Episódio's tconst. */
  readonly id: string
}

export type ResolvedOutside =
  | {
      readonly status: 'resolved'
      /** The tconst. */
      readonly title: string
      readonly kind: 'film' | 'show'
      /** The Episódios; more than one when the site joins them. Empty in a film, or when only the title was asked. */
      readonly episodes: ReadonlyArray<AnimeEpisode>
    }
  | {
      readonly status: 'unresolved'
      readonly reason: AnimeUnresolved
      /** The tconst, when that much is known. */
      readonly title: string | null
    }

/** The numbers `first` to `last` of an outside entry, which are the Episódios `from` to `to` of a season, one by one
 * when both sides have as many. In a film the three are null. */
export interface OutsideRange {
  readonly first: number
  readonly last: number
  readonly season: number | null
  readonly from: number | null
  readonly to: number | null
}

export interface OutsideSite {
  readonly site: AnimeSite
  readonly id: number
  /** Empty when no episode of it resolves. */
  readonly ranges: ReadonlyArray<OutsideRange>
}

/** An anime entry of a Título, on each site that has it. */
export interface OutsideEntry {
  /** TV, MOVIE, OVA, ONA, SPECIAL...; null when unknown. */
  readonly format: string | null
  readonly sites: ReadonlyArray<OutsideSite>
  /** Why some or all of its episodes are not in the ranges; null when all are. */
  readonly unresolved: AnimeUnresolved | null
}

// One number of a range

/** The numbers of the target `n` of the range is: `13-22` one by one, `1-6,8-13` over the hole, `1-3|4` four numbers
 * to each one, `1-102|-2` two of them to each number. */
const numbersIn = (range: AnimeRange, n: number): ReadonlyArray<number> => {
  const [segments = '', ratio] = range.to.split('|')
  const weight = ratio === undefined ? 1 : Number(ratio)
  if (!Number.isInteger(weight) || weight === 0) return []
  const offset = n - range.first
  const wanted =
    weight > 0
      ? [Math.floor(offset / weight)]
      : Array.from({ length: -weight }, (_, i) => offset * -weight + i)
  return wanted.flatMap((place) => {
    let before = 0
    for (const segment of segments.split(',')) {
      const bounds = boundsOf(segment)
      if (bounds === undefined) return []
      const [first, last] = bounds
      const size = last === null ? Infinity : last - first + 1
      if (place < before + size) return [first + place - before]
      before += size
    }
    return []
  })
}

const covers = ({ first, last }: AnimeRange, n: number) =>
  n >= first && (last === null || n <= last)

// A Título in the Catálogo

interface Title {
  readonly id: string
  readonly kind: 'film' | 'show'
  /** The regular Episódios, in order. */
  readonly run: ReadonlyArray<AnimeEpisode>
}

const readTitle = (id: string) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.gen(function* () {
        const [film] = yield* db.all('SELECT kind FROM filmes WHERE id = ?', id)
        if (film === undefined) return undefined
        const rows = yield* db.all(
          `SELECT min(id) AS id, temporada, numero FROM episodios
           WHERE serie_id = ? AND temporada > 0 AND numero > 0
           GROUP BY temporada, numero ORDER BY temporada, numero`,
          id,
        )
        return {
          id,
          kind: text(film, 'kind') === 'show' ? 'show' : 'film',
          run: rows.map((row) => ({
            id: text(row, 'id'),
            season: num(row, 'temporada'),
            number: num(row, 'numero'),
          })),
        } satisfies Title
      }),
    ),
  )

/** The numbers of a run of one season each, when they follow one another. */
const ownSeasons = (run: Title['run']) =>
  new Map(
    [...Map.groupBy(run, ({ season }) => season)].map(
      ([season, episodes]): [number, KnownSeason | undefined] => {
        const first = episodes[0]!.number
        const last = episodes.at(-1)!.number
        return [
          season,
          last - first + 1 === episodes.length ? { first, last } : undefined,
        ]
      },
    ),
  )

// Where an outside number is in a Título

/** What TMDB says of a show: its id there, and the IMDb's place of each of its episodes. */
interface TmdbPlaces {
  readonly id: string
  readonly places: ReadonlyMap<string, TmdbPlace>
}

interface Context {
  readonly title: Title
  /** Every entry of the Título. */
  readonly entries: ReadonlyArray<AnimeEntry>
  readonly overrides: ReadonlyArray<Override>
  /** The Título's own seasons. */
  readonly own: ReturnType<typeof ownSeasons>
  /** Its Episódio at a season and number. */
  readonly episodes: ReadonlyMap<string, AnimeEpisode>
  /** The seasons the map knows of a show of TMDB or TheTVDB. */
  readonly seasons: AnimeMapReader['seasons']
  readonly isOneShow: (provider: string) => boolean
  /** `unasked` until an episode needs it. */
  readonly tmdb: TmdbPlaces | 'unasked' | 'unavailable' | 'none'
}

type Located =
  | { readonly episodes: ReadonlyArray<AnimeEpisode> }
  | { readonly reason: AnimeUnresolved | 'ask_tmdb' }

const NOT_ALIGNED: Located = { reason: 'not_aligned' }

const overrideOf = (
  overrides: ReadonlyArray<Override>,
  { ids }: Pick<AnimeEntry, 'ids'>,
) => overrides.find(({ site, id }) => ids[site] === id)

/** The site whose numbers these are: its own, or the entry's first ranged one. */
const numberedBy = (entry: AnimeEntry, site: AnimeSite) => {
  const ranged = RANGED_SITES.filter((at) => entry.ranges[at] !== undefined)
  return ranged.find((at) => at === site) ?? ranged[0]
}

/** How many episodes the entry has on the site, when the ranges to the other two say it. */
const lengthOf = (entry: AnimeEntry, site: RangedSite) => {
  const spans = entry.ranges[site]!.filter(({ provider }) =>
    (RANGED_SITES as ReadonlyArray<string>).includes(provider),
  ).toSorted((a, b) => a.first - b.first)
  let length = 0
  for (const { first, last } of spans) {
    if (last === null || first > length + 1) return undefined
    length = Math.max(length, last)
  }
  return length === 0 ? undefined : length
}

/** Whether no other entry has a part of the show's run: for a season of it, the others are its specials and films. */
const isAlone = ({ entries }: Context, entry: AnimeEntry) =>
  entries.every(
    (other) =>
      other.entry === entry.entry ||
      isFilm(other) ||
      (isRegular(entry) && !isRegular(other)),
  )

const at = ({ episodes }: Context, place: TmdbPlace) =>
  episodes.get(placeKey(place))

/** Whether the Título's entries are seasons of one show of TMDB or TheTVDB: a spin-off the IMDb's id is shared with has
 * seasons of its own, which may have as many episodes. */
const isOneShow = (entries: ReadonlyArray<AnimeEntry>, provider: string) =>
  new Set(
    entries
      .filter((entry) => !isFilm(entry))
      .flatMap(({ ranges }) => Object.values(ranges).flat())
      .filter((range) => range.provider === provider && (range.season ?? 0) > 0)
      .map(({ id }) => id),
  ).size === 1

/** `compute`, worked out once for each key. */
const once = <K extends ReadonlyArray<string>, A>(
  compute: (...key: K) => A,
) => {
  const known = new Map<string, { readonly value: A }>()
  return (...key: K) => {
    const at = key.join(':')
    const found = known.get(at) ?? { value: compute(...key) }
    known.set(at, found)
    return found.value
  }
}

/** What each number of a Título is located by, worked out once for all of
 * them: per number, the shows of one account held the server for 20 s (#5546).
 * It lasts for one read of the map. */
const contextOf = (
  title: Title,
  entries: ReadonlyArray<AnimeEntry>,
  map: AnimeMapReader,
  overrides: ReadonlyArray<Override>,
  tmdb: Context['tmdb'],
): Context => ({
  title,
  entries,
  overrides,
  tmdb,
  own: ownSeasons(title.run),
  episodes: new Map(
    title.run.map((episode) => [placeKey(episode), episode] as const),
  ),
  seasons: once(map.seasons),
  isOneShow: once((provider: string) => isOneShow(entries, provider)),
})

/** The Episódio of a number of an outside season, when every season up to it has as many episodes as the IMDb's. */
const sameSplit = (
  context: Context,
  { provider, id, season }: AnimeRange,
  number: number,
) => {
  if (!context.isOneShow(provider)) return undefined
  const outside = context.seasons(provider, id)
  const { own } = context
  let before = 0
  for (let n = 1; n <= season!; n++) {
    const theirs = outside.get(n)
    const ours = own.get(n)
    if (
      theirs === undefined ||
      ours === undefined ||
      theirs.last - theirs.first !== ours.last - ours.first ||
      // A season that starts later may lack its first episodes in the map.
      (theirs.first !== 1 && theirs.first !== before + 1)
    )
      return undefined
    before = theirs.last
    if (n === season)
      return at(context, {
        season: n,
        number: ours.first + number - theirs.first,
      })
  }
  return undefined
}

const every = (
  episodes: ReadonlyArray<AnimeEpisode | undefined>,
): Located | undefined =>
  episodes.length > 0 && episodes.every((episode) => episode !== undefined)
    ? { episodes }
    : undefined

const byTmdb = (
  context: Context,
  range: AnimeRange,
  numbers: ReadonlyArray<number>,
): Located => {
  const { tmdb } = context
  if (tmdb === 'unasked') return { reason: 'ask_tmdb' }
  if (tmdb === 'unavailable') return { reason: 'source_unavailable' }
  if (tmdb === 'none' || tmdb.id !== range.id) return NOT_ALIGNED
  return (
    every(
      numbers.map((number) => {
        const place = tmdb.places.get(
          placeKey({ season: range.season!, number }),
        )
        return place && at(context, place)
      }),
    ) ?? NOT_ALIGNED
  )
}

/** The number by the seasons of TMDB, TheTVDB and the IMDb. */
const bySeasons = (
  context: Context,
  ranges: ReadonlyArray<AnimeRange>,
  n: number,
): Located => {
  const shows = ranges.filter((r) => r.season !== null && covers(r, n))
  if (shows.length === 0) return { reason: 'no_episode' }
  const regular = shows.filter(({ season }) => season! > 0)
  if (regular.length === 0) return { reason: 'special' }
  const imdb = regular.find(
    (r) => r.provider === 'imdb_show' && r.id === context.title.id,
  )
  if (imdb !== undefined)
    return (
      every(
        numbersIn(imdb, n).map((number) =>
          at(context, { season: imdb.season!, number }),
        ),
      ) ?? NOT_ALIGNED
    )
  const found = regular.flatMap((range) => {
    const located = every(
      numbersIn(range, n).map((number) => sameSplit(context, range, number)),
    )
    return located !== undefined && 'episodes' in located
      ? [located.episodes]
      : []
  })
  const answers = new Set(
    found.map((episodes) => episodes.map(({ id }) => id).join()),
  )
  if (answers.size === 1) return { episodes: found[0]! }
  const tmdb = regular.find(({ provider }) => provider === 'tmdb_show')
  return answers.size > 1 || tmdb === undefined
    ? NOT_ALIGNED
    : byTmdb(context, tmdb, numbersIn(tmdb, n))
}

/** The number as the other sites count it, where they say more: AniDB's ranges to TMDB often stop at its first season. */
const bySiblings = (
  context: Context,
  entry: AnimeEntry,
  site: RangedSite,
  n: number,
) =>
  RANGED_SITES.filter((other) => other !== site).flatMap((other) =>
    (entry.ranges[site] ?? [])
      .filter(
        (range) =>
          range.provider === other &&
          range.id === String(entry.ids[other]) &&
          covers(range, n),
      )
      .flatMap((range) => {
        const numbers = numbersIn(range, n)
        return numbers.length === 1 && entry.ranges[other] !== undefined
          ? [bySeasons(context, entry.ranges[other], numbers[0]!)]
          : []
      }),
  )

const inShow = (
  context: Context,
  entry: AnimeEntry,
  site: AnimeSite,
  n: number,
): Located => {
  const by = numberedBy(entry, site)
  if (by === undefined) return { reason: 'no_episode' }
  const { run } = context.title
  const length = lengthOf(entry, by)
  const [season, ...others] = context.own
  if (
    length === run.length &&
    others.length === 0 &&
    season?.[1]?.first === 1 &&
    isAlone(context, entry)
  )
    return every([run[n - 1]]) ?? { reason: 'no_episode' }
  const own = bySeasons(context, entry.ranges[by]!, n)
  if ('episodes' in own) return own
  const siblings = bySiblings(context, entry, by, n)
  return (
    siblings.find((located) => 'episodes' in located) ??
    [own, ...siblings].find(
      (located) => 'reason' in located && located.reason === 'ask_tmdb',
    ) ??
    own
  )
}

/** A film is one episode, or the ones the map joins in it. */
const inFilm = (
  { title }: Context,
  entry: AnimeEntry,
  site: AnimeSite,
  n: number,
): Located => {
  const by = numberedBy(entry, site)
  const films = Object.values(entry.ranges)
    .flat()
    .some(({ provider }) => provider === 'imdb_movie')
  if (films && by !== undefined)
    return entry.ranges[by]!.some(
      (range) =>
        range.provider === 'imdb_movie' &&
        range.id === title.id &&
        covers(range, n),
    )
      ? { episodes: [] }
      : { reason: 'no_episode' }
  const length = by === undefined ? undefined : lengthOf(entry, by)
  if (length !== 1 && !(length === undefined && isFilm(entry)))
    return NOT_ALIGNED
  return n === 1 ? { episodes: [] } : { reason: 'no_episode' }
}

const byOverride = (
  context: Context,
  ranges: NonNullable<Override['ranges']>,
  n: number,
): Located => {
  const range = ranges.find(({ first, last }) => n >= first && n <= last)
  if (range === undefined) return { reason: 'no_episode' }
  return (
    every([
      at(context, {
        season: range.season,
        number: range.episode + n - range.first,
      }),
    ]) ?? NOT_ALIGNED
  )
}

/** Where the number `n` of the entry on `site` is in the Título. */
const locate = (
  context: Context,
  entry: AnimeEntry,
  site: AnimeSite,
  n: number,
): Located => {
  const override = overrideOf(context.overrides, entry)
  if (override?.ranges !== undefined)
    return byOverride(context, override.ranges, n)
  if (context.title.kind === 'show') return inShow(context, entry, site, n)
  // An override with no ranges makes the entry the film, whatever the map says.
  if (override !== undefined)
    return n === 1 ? { episodes: [] } : { reason: 'no_episode' }
  return inFilm(context, entry, site, n)
}

// The questions

const readOverrides = Effect.flatMap(Environment, ({ readConfig }) =>
  Effect.map(
    readConfig('anime_ids', AnimeIdsToml),
    ({ entries = [] }) => entries,
  ),
)

/** The tconsts of the entry: our override's, or the map's. */
const titlesOf = (overrides: ReadonlyArray<Override>, entry: AnimeEntry) => {
  const override = overrideOf(overrides, entry)
  if (override === undefined) return entry.titles
  return override.title === undefined ? [] : [override.title]
}

/** An override of an entry the map lacks stands alone. */
const overridden = (
  overrides: ReadonlyArray<Override>,
  site: AnimeSite,
  id: number,
): AnimeEntry | undefined => {
  const n = overrides.findIndex((o) => o.site === site && o.id === id)
  return n < 0
    ? undefined
    : {
        entry: -1 - n,
        format: null,
        ids: { [site]: id },
        titles: [],
        ranges: {},
      }
}

const entriesOf = (
  map: AnimeMapReader,
  overrides: ReadonlyArray<Override>,
  title: string,
) => {
  const found = [
    ...map.entriesOf(title),
    ...overrides.flatMap(
      ({ site, id }) =>
        map.entry(site, id) ?? overridden(overrides, site, id) ?? [],
    ),
  ].filter((entry) => titlesOf(overrides, entry).includes(title))
  return [...new Map(found.map((entry) => [entry.entry, entry])).values()]
}

export const animeTitlesOf = Effect.fnUntraced(function* (
  site: AnimeSite,
  ids: readonly number[],
) {
  const overrides = yield* readOverrides
  return yield* (yield* AnimeMapStore).read((map) => {
    const titles = new Map<number, string>()
    for (const id of ids) {
      const entry = map.entry(site, id) ?? overridden(overrides, site, id)
      if (!entry) continue
      const matches = titlesOf(overrides, entry)
      if (matches.length === 1) titles.set(id, matches[0]!)
    }
    return titles
  })
})

/** Only unambiguous entries, without aligning episodes or calling TMDB. */
export const animeIdsOf = Effect.fnUntraced(function* (
  title: string,
  site: AnimeSite,
) {
  const overrides = yield* readOverrides
  const store = yield* AnimeMapStore
  return (
    (yield* store.read((map) =>
      entriesOf(map, overrides, title).flatMap((entry) => {
        const id = entry.ids[site]
        return id !== undefined && titlesOf(overrides, entry).length === 1
          ? [id]
          : []
      }),
    )) ?? []
  )
})

/** What TMDB says of the show, once an episode needs it. */
const askTmdb = Effect.fnUntraced(
  function* (show: string) {
    const tmdb = yield* Tmdb
    const id = yield* tmdb.tvId(show)
    const places =
      id === undefined ? undefined : yield* episodesByTmdbPlace(show)
    if (id !== undefined && places !== undefined) return { id, places }
    return (yield* (yield* Run).failure) === undefined ? 'none' : 'unavailable'
  },
  Effect.catchTag('EngineError', (error) =>
    Effect.as(
      Effect.logWarning('Anime episode lookup: TMDB', error.code),
      'unavailable' as const,
    ),
  ),
)

interface Asked {
  readonly entry: AnimeEntry
  readonly site: AnimeSite
  readonly episode: number
}

/** Where each number asked is in the Título, which TMDB is asked about only when one needs it. */
const locateAll = Effect.fnUntraced(function* (
  title: Title,
  overrides: ReadonlyArray<Override>,
  asked: (entries: ReadonlyArray<AnimeEntry>) => ReadonlyArray<Asked>,
) {
  const store = yield* AnimeMapStore
  const locateWith = (tmdb: Context['tmdb']) =>
    Effect.map(
      store.read((map) => {
        const entries = entriesOf(map, overrides, title.id)
        const context = contextOf(title, entries, map, overrides, tmdb)
        return asked(entries).map((one) => ({
          ...one,
          located: locate(context, one.entry, one.site, one.episode),
        }))
      }),
      (located) => located ?? [],
    )
  const located = yield* locateWith('unasked')
  const needsTmdb = located.some(
    ({ located: one }) => 'reason' in one && one.reason === 'ask_tmdb',
  )
  return needsTmdb ? yield* locateWith(yield* askTmdb(title.id)) : located
})

const unresolved = (
  reason: AnimeUnresolved,
  title: string | null = null,
): ResolvedOutside => ({ status: 'unresolved', reason, title })

const resolved = (
  { id, kind }: Title,
  episodes: ReadonlyArray<AnimeEpisode> = [],
): ResolvedOutside => ({ status: 'resolved', title: id, kind, episodes })

// The calendar can span thousands of airings. Read each show once and
// never start a TMDB season refresh trying to locate an upcoming episode.
export const calendarEpisodes = Effect.fnUntraced(function* (
  rows: readonly { id: number; number: number }[],
) {
  const answers = new Map<string, ResolvedOutside>()
  if (!rows.length) return answers
  const store = yield* AnimeMapStore
  const overrides = yield* readOverrides
  const ids = [...new Set(rows.map((row) => row.id))]
  const titles = yield* animeTitlesOf('simkl', ids)
  if (!titles) return answers
  for (const [show, group] of Map.groupBy(rows, (row) => titles.get(row.id))) {
    if (!show) continue
    const title = yield* readTitle(show)
    if (title?.kind !== 'show') continue
    yield* store.read((map) => {
      const entries = entriesOf(map, overrides, show)
      const context = contextOf(title, entries, map, overrides, 'none')
      for (const { id, number } of group) {
        const entry =
          map.entry('simkl', id) ?? overridden(overrides, 'simkl', id)
        if (!entry) continue
        const found = locate(context, entry, 'simkl', number)
        answers.set(
          id + ':' + number,
          'episodes' in found
            ? resolved(title, found.episodes)
            : unresolved(
                found.reason === 'ask_tmdb' ? 'not_aligned' : found.reason,
                show,
              ),
        )
      }
      return true
    })
  }
  return answers
})

/** The entry's title that has the episode: a film the map names before a show it is also a part of. */
const pick = (answers: ReadonlyArray<ResolvedOutside>): ResolvedOutside => {
  if (answers.length === 1) return answers[0]!
  const found = answers.filter(({ status }) => status === 'resolved')
  const films = found.filter((one) => 'kind' in one && one.kind === 'film')
  const [first, ...rest] = films.length > 0 ? films : found
  return first !== undefined && rest.length === 0
    ? first
    : unresolved('several_titles')
}

const resolveOne = Effect.fnUntraced(function* (
  { site, id, episode }: OutsideEpisode,
  overrides: ReadonlyArray<Override>,
) {
  const store = yield* AnimeMapStore
  const known = yield* store.read((map) => ({ entry: map.entry(site, id) }))
  const entry = known?.entry ?? overridden(overrides, site, id)
  if (entry === undefined)
    return unresolved(known === undefined ? 'no_map' : 'unknown_entry')
  const titles = titlesOf(overrides, entry)
  if (titles.length === 0) return unresolved('no_title')
  const answers = yield* Effect.forEach(
    titles,
    Effect.fnUntraced(function* (tconst) {
      const title = yield* readTitle(tconst)
      if (title === undefined) return unresolved('not_in_catalog', tconst)
      if (episode === undefined) return resolved(title)
      const [answer] = yield* locateAll(title, overrides, () => [
        { entry, site, episode },
      ])
      // The map was there a moment ago.
      const located = answer?.located ?? NOT_ALIGNED
      return 'episodes' in located
        ? resolved(title, located.episodes)
        : unresolved(
            located.reason === 'ask_tmdb' ? 'not_aligned' : located.reason,
            tconst,
          )
    }),
  )
  // Without an episode, one of several titles is a guess.
  return episode === undefined && answers.length > 1
    ? unresolved('several_titles')
    : pick(answers)
})

/** The Título, and the Episódio, of each entry of an anime site, in the order asked. What is not certain comes as
 * `unresolved`, with the reason. */
export const resolveOutsideEntries = Effect.fnUntraced(function* (
  asked: ReadonlyArray<OutsideEpisode>,
) {
  const overrides = yield* readOverrides
  return yield* Effect.forEach(asked, (one) => resolveOne(one, overrides))
})

/** The numbers the map has of the entry on the site; an open range goes on for as long as the show. */
const numbersOf = (
  title: Title,
  overrides: ReadonlyArray<Override>,
  entry: AnimeEntry,
  site: AnimeSite,
) => {
  const override = overrideOf(overrides, entry)
  if (override?.ranges !== undefined)
    return override.ranges.flatMap(({ first, last }) =>
      Array.from({ length: last - first + 1 }, (_, n) => first + n),
    )
  const by = numberedBy(entry, site)
  if (by === undefined || (override !== undefined && title.kind === 'film'))
    return title.kind === 'film' ? [1] : []
  const film = title.kind === 'film'
  const spans = entry.ranges[by]!.filter((range) =>
    range.provider === 'imdb_movie' ? film && range.id === title.id : !film,
  )
  const numbers = spans.flatMap(({ first, last }) => {
    const end = last ?? Math.max(first, title.run.length)
    return Array.from({ length: end - first + 1 }, (_, n) => first + n)
  })
  if (film && numbers.length === 0) return [1]
  return [...new Set(numbers)].toSorted((a, b) => a - b)
}

/** The numbers and their Episódios in as few ranges as they go. */
const inRanges = (
  numbers: ReadonlyArray<{
    readonly episode: number
    readonly episodes: ReadonlyArray<AnimeEpisode>
  }>,
) => {
  const ranges: OutsideRange[] = []
  for (const { episode, episodes } of numbers) {
    const season = episodes[0]?.season ?? null
    const from = episodes[0]?.number ?? null
    const to = episodes.at(-1)?.number ?? null
    const open = ranges.at(-1)
    const follows = open?.last === episode - 1 && open.season === season
    const same = follows && open.from === from && open.to === to
    const next =
      follows &&
      from !== null &&
      from === to &&
      open.to === from - 1 &&
      open.last - open.first === open.to - open.from!
    if (same || next) ranges[ranges.length - 1] = { ...open, last: episode, to }
    else ranges.push({ first: episode, last: episode, season, from, to })
  }
  return ranges
}

/** Every entry of the anime sites that is of a Título, with the numbers of each one that are its Episódios. Empty for
 * what is no anime, or before the first map. */
export const outsideEntriesOf = Effect.fnUntraced(function* (tconst: string) {
  const title = yield* readTitle(tconst)
  if (title === undefined) return []
  const overrides = yield* readOverrides
  const store = yield* AnimeMapStore
  const entries =
    (yield* store.read((map) => entriesOf(map, overrides, tconst))) ?? []
  const located = yield* locateAll(title, overrides, (known) =>
    known.flatMap((entry) =>
      ANIME_SITES.filter((site) => entry.ids[site] !== undefined).flatMap(
        (site) =>
          numbersOf(title, overrides, entry, site).map((episode) => ({
            entry,
            site,
            episode,
          })),
      ),
    ),
  )
  return entries.map((entry): OutsideEntry => {
    const own = located.filter((one) => one.entry.entry === entry.entry)
    const failed = own.flatMap(({ located: one }) =>
      'reason' in one && one.reason !== 'ask_tmdb' ? [one.reason] : [],
    )
    return {
      format: entry.format,
      sites: ANIME_SITES.flatMap((site) => {
        const id = entry.ids[site]
        if (id === undefined) return []
        const found = own.flatMap(({ site: at, episode, located: one }) =>
          at === site && 'episodes' in one
            ? [{ episode, episodes: one.episodes }]
            : [],
        )
        return [{ site, id, ranges: inRanges(found) }]
      }),
      unresolved: own.length === 0 ? 'no_episode' : (failed[0] ?? null),
    }
  })
})

/** Which of the Títulos have an entry on an anime site, without finding where
 * its episodes are. */
export const haveOutsideEntries = Effect.fnUntraced(function* (
  tconsts: ReadonlyArray<string>,
) {
  const overrides = yield* readOverrides
  const store = yield* AnimeMapStore
  return (
    (yield* store.read((map) =>
      tconsts.filter((id) => entriesOf(map, overrides, id).length > 0),
    )) ?? []
  )
})

/** The outside entries of a film, or of one Episódio of a show, with the number each site gives it: `ranges` has only
 * that one, or the few that are parts of it. Empty when none is certain. */
export const outsideOfEpisode = Effect.fnUntraced(function* (
  tconst: string,
  episode?: TmdbPlace,
) {
  const entries = yield* outsideEntriesOf(tconst)
  const holds = ({ season, from, to }: OutsideRange) =>
    episode === undefined
      ? season === null
      : season === episode.season &&
        from! <= episode.number &&
        to! >= episode.number
  /** The part of a range that is the Episódio alone. */
  const only = (range: OutsideRange): OutsideRange => {
    const { first, last, from, to } = range
    if (episode === undefined || last - first !== to! - from!) return range
    const number = first + episode.number - from!
    return {
      first: number,
      last: number,
      season: episode.season,
      from: episode.number,
      to: episode.number,
    }
  }
  return entries.flatMap((entry) => {
    const sites = entry.sites.flatMap((site) => {
      const ranges = site.ranges.filter(holds).map(only)
      return ranges.length === 0 ? [] : [{ ...site, ranges }]
    })
    return sites.length === 0 ? [] : [{ format: entry.format, sites }]
  })
})
