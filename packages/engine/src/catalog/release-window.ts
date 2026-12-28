import { ON_DEMAND_CONCURRENCY } from '../sources/concurrency.ts'
import { Effect } from 'effect'
import { addDays } from '../compat/days.ts'
import { catalogFilms, type Candidate } from '../recommendation/candidates.ts'
import { BackgroundReads } from '../runtime/BackgroundReads.ts'
import { Environment } from '../runtime/EngineError.ts'
import { cachedRead, Run, sharedRead } from '../runtime/Run.ts'
import { field, jsonText, list } from '../sources/json.ts'
import {
  type WatchProvider,
  type WatchProviders,
} from '../sources/watch-providers.ts'
import { SourceCache } from '../sources/SourceCache.ts'
import {
  posterUrl,
  type ReleaseList,
  Tmdb,
  type Window,
} from '../sources/Tmdb.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { joinCatalog, type TitleToAdd } from './additions.ts'
import {
  askFollowedSeasons,
  followedSeasons,
  type NewSeason,
  newSeasons,
} from './new-seasons.ts'
import {
  isListedAnime,
  type ShowPremiere,
  showPremieres,
} from './show-premieres.ts'
import type { ReleaseKind } from './title-word.ts'
import { searchKey } from './title.ts'

// The window of the Lançamentos (#640, #4084): what TMDB lists around `Today`, before what is asked of it. Its three
// parts, the films, the shows and the new seasons (#4085), are read once a day for everyone, and each is kept whole in
// the sources' cache file, so a deploy does not lose it.
//
// The last two take hundreds of questions the first time, so no page waits for them: it answers from the last whole
// part there is, at most `KEPT_DAYS` old, or with no show, while one read goes on in the background
// (`BackgroundReads`). The films are the same, except that with none kept a page waits for them, as it always did. A
// part some source did not answer is never kept: the last whole one stays.

/** The window around `Today`, in days. */
export const RELEASES_BEFORE = 30
export const RELEASES_AFTER = 90

/** `Today`'s window, for films and shows alike. */
export const releaseWindow = (today: string): Window => ({
  from: addDays(today, -RELEASES_BEFORE),
  to: addDays(today, RELEASES_AFTER),
})

/** TMDB's movie genres, in Portuguese (TMDB's own pt-BR names). */
export const TMDB_GENRES: Readonly<Record<number, string>> = {
  28: 'Ação',
  12: 'Aventura',
  16: 'Animação',
  35: 'Comédia',
  80: 'Crime',
  99: 'Documentário',
  18: 'Drama',
  10751: 'Família',
  14: 'Fantasia',
  36: 'História',
  27: 'Terror',
  10402: 'Música',
  9648: 'Mistério',
  10749: 'Romance',
  878: 'Ficção científica',
  10770: 'Cinema TV',
  53: 'Thriller',
  10752: 'Guerra',
  37: 'Faroeste',
}

/** How many of the most popular releases get their Brazilian date. */
const RELEASES_BR_DATES = 60

const LISTS: ReadonlyArray<ReleaseList> = ['now_playing', 'upcoming']
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** A release as the lists give it, before what the viewer's data says. */
export interface Listed {
  readonly kind: ReleaseKind
  readonly season?: number
  readonly anime: boolean
  readonly tmdbId: number
  readonly title: string
  readonly originalTitle: string | null
  readonly popularity: number
  readonly date: string
  readonly poster: string | null
  readonly genres: ReadonlyArray<string>
  /** Where it opens: the cinemas for a film; for a show, the first service that
   * offers it in Brazil, or null when TMDB names none. */
  readonly where: 'cinema' | WatchProvider | null
}

/** The original title, when it is not the same words as `title` (#1971). */
const otherWords = (original: string, title: string) =>
  original === '' || searchKey(original) === searchKey(title) ? null : original

const genresOf = (film: unknown) =>
  list(field(film, 'genre_ids')).flatMap((id) => {
    const name = typeof id === 'number' ? TMDB_GENRES[id] : undefined
    return name === undefined ? [] : [name]
  })

const listed = (film: unknown): Listed | undefined => {
  const id = field(film, 'id')
  const date = jsonText(field(film, 'release_date'))
  const title = jsonText(field(film, 'title'))
  if (!Number.isSafeInteger(id) || !DATE.test(date) || title === '')
    return undefined
  const original = jsonText(field(film, 'original_title'))
  const popularity = Number(field(film, 'popularity'))
  return {
    kind: 'film',
    anime: isListedAnime(film),
    where: 'cinema',
    tmdbId: id as number,
    title,
    originalTitle: otherWords(original, title),
    popularity: Number.isFinite(popularity) ? popularity : 0,
    date,
    poster: posterUrl(field(film, 'poster_path')),
    genres: genresOf(film),
  }
}

/** The kinds of offer, the one a cover says first. */
const OFFER_ORDER = ['flatrate', 'free', 'ads', 'rent', 'buy'] as const

const firstService = (offers: WatchProviders | null): WatchProvider | null =>
  OFFER_ORDER.flatMap((kind) => offers?.[kind] ?? [])[0] ?? null

const listedShow = (show: ShowPremiere): Listed => ({
  kind: 'show',
  anime: show.anime,
  where: firstService(show.offers),
  tmdbId: show.tmdbId,
  title: show.title,
  originalTitle: otherWords(show.originalTitle, show.title),
  popularity: show.popularity,
  date: show.date,
  poster: show.poster,
  genres: show.genres,
})

const listedSeason = (season: NewSeason): Listed => ({
  ...listedShow(season),
  kind: 'season',
  season: season.season,
})

/** By popularity, the most popular first; then by date and TMDB id. */
export const byPopularity = (a: Listed, b: Listed) =>
  b.popularity - a.popularity ||
  a.date.localeCompare(b.date) ||
  a.tmdbId - b.tmdbId

export const byDate = (a: Listed, b: Listed) =>
  a.date.localeCompare(b.date) || a.tmdbId - b.tmdbId

export const within =
  ({ from, to }: Window) =>
  ({ date }: Listed) =>
    date >= from && date <= to

/** Both lists' films, each once, the most popular with their Brazilian
 * date (#1971). */
const listedFilms = Effect.gen(function* () {
  const tmdb = yield* Tmdb
  const byId = new Map<number, Listed>()
  for (const which of LISTS)
    for (const film of list(yield* tmdb.releases(which))) {
      const item = listed(film)
      if (item !== undefined && !byId.has(item.tmdbId))
        byId.set(item.tmdbId, item)
    }
  const popular = [...byId.values()]
    .sort(byPopularity)
    .slice(0, RELEASES_BR_DATES)
  const dated = yield* Effect.forEach(
    popular,
    (film) =>
      Effect.map(tmdb.releaseDateBr(film.tmdbId), (date) =>
        date === null ? film : { ...film, date },
      ),
    { concurrency: ON_DEMAND_CONCURRENCY },
  )
  for (const film of dated) byId.set(film.tmdbId, film)
  return [...byId.values()]
})

/** The tconst TMDB gives each listed film, by TMDB id; one without stays
 * out. */
const releaseTconsts = (films: ReadonlyArray<Listed>) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const found = yield* Effect.forEach(
      films,
      (film) =>
        Effect.map(
          tmdb.releaseImdbId(film.tmdbId),
          (tconst) => [film.tmdbId, tconst] as const,
        ),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    const out = new Map<number, string>()
    for (const [id, tconst] of found)
      if (tconst !== undefined) out.set(id, tconst)
    return out
  })

/** Each listed film with a tconst as a Título acrescentado to be, when the
 * Catálogo lacks it (#2459). */
const toAdd = (
  films: ReadonlyArray<Listed>,
  tconsts: ReadonlyMap<number, string>,
): TitleToAdd[] =>
  films.flatMap((film) => {
    const tconst = tconsts.get(film.tmdbId)
    return tconst === undefined
      ? []
      : [
          {
            tconst,
            kind: 'film',
            tmdbId: film.tmdbId,
            title: film.title,
            originalTitle: film.originalTitle ?? film.title,
            year: Number(film.date.slice(0, 4)),
            poster: film.poster,
          },
        ]
  })

/** A listed release with the Catálogo's title of it and a show's offers. */
export interface FoundRelease extends Listed {
  readonly inCatalog: Candidate | undefined
  readonly offers: WatchProviders | null
}

/** The Catálogo's title of each tconst; one the IMDb lists twice gives the
 * entry shown. */
const releasesInCatalog = (tconsts: ReadonlyArray<string>) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.gen(function* () {
        const { shown } = db.releases()
        const titles = yield* catalogFilms(db, tconsts.map(shown))
        return (tconst: string | undefined) =>
          tconst === undefined ? undefined : titles.get(shown(tconst))
      }),
    ),
  )

/** A title of the window as it is kept: with its tconst and a show's offers. */
interface WindowTitle extends Listed {
  readonly tconst: string | null
  readonly offers: WatchProviders | null
}

const readFilms = Effect.gen(function* () {
  const films = (yield* listedFilms).filter(
    within(releaseWindow((yield* Run).today)),
  )
  const tconsts = yield* releaseTconsts(films)
  yield* joinCatalog(toAdd(films, tconsts))
  return films.map((film): WindowTitle => ({
    ...film,
    tconst: tconsts.get(film.tmdbId) ?? null,
    offers: null,
  }))
})

const readShows = Effect.gen(function* () {
  const shows = yield* showPremieres(releaseWindow((yield* Run).today))
  return shows.map((show): WindowTitle => ({
    ...listedShow(show),
    tconst: show.tconst,
    offers: show.offers,
  }))
})

const readSeasons = Effect.gen(function* () {
  const seasons = yield* newSeasons(releaseWindow((yield* Run).today))
  return seasons.map((season): WindowTitle => ({
    ...listedSeason(season),
    tconst: season.tconst,
    offers: season.offers,
  }))
})

/** The parts, by their key in the cache file: a change to what a title of the
 * window has takes a new number, so none is read in an older shape. */
const FILMS = { key: 'filmes-1', read: readFilms }
const SHOWS = { key: 'series-1', read: readShows }
const SEASONS = { key: 'temporadas-1', read: readSeasons }
type PartName = typeof FILMS | typeof SHOWS | typeof SEASONS

const FOLDER = 'lancamentos'
/** How long a part may stand in for a new one: with TMDB out for longer, the
 * list says so. */
const KEPT_DAYS = 14

/** Reads a part from TMDB in a `Run` of its own, and keeps it when it is
 * whole. */
const readPart = ({ key, read }: PartName) =>
  Effect.gen(function* () {
    const run = yield* Run
    const titles = yield* read
    const complete = (yield* run.missed) === 0
    if (complete)
      yield* (yield* SourceCache).write(
        FOLDER,
        key,
        titles,
        run.today,
        KEPT_DAYS,
      )
    const [warnings, failure] = [yield* run.warnings, yield* run.failure]
    return { value: { titles, warnings, failure }, complete }
  }).pipe(
    // Its own: a layer is otherwise built once and shared with the caller.
    Effect.provide(Run.layer, { local: true }),
    Effect.catch((error) =>
      Effect.as(Effect.logWarning(`Lançamentos: ${key} was not read`, error), {
        value: { titles: [], warnings: [], failure: 'internal' },
        complete: false,
      }),
    ),
  )

interface Part {
  readonly titles: ReadonlyArray<WindowTitle>
  /** The day it was read; null with none kept yet. */
  readonly day: string | null
  /** TMDB left something out: what follows from it is not kept either. */
  readonly partial?: true
}

const keptPart = ({ key }: PartName) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const kept = yield* (yield* SourceCache).read(FOLDER, key, today)
    return (
      kept && {
        titles: kept.body as ReadonlyArray<WindowTitle>,
        day: kept.fetchedOn,
      }
    )
  })

/** Waits for a part to be read, and says in the caller's `Run` what TMDB did
 * not answer. */
const waitForPart = (part: PartName) =>
  Effect.gen(function* () {
    const run = yield* Run
    const read = yield* (yield* BackgroundReads).wait(part.key, readPart(part))
    if (read?.complete)
      return { titles: read.value.titles, day: run.today } satisfies Part
    const said = yield* run.warnings
    for (const warning of read?.value.warnings ?? [])
      if (!said.includes(warning)) yield* run.warn(warning)
    yield* run.disableSource(
      'tmdb-releases',
      read === undefined ? 'internal' : read.value.failure,
    )
    return {
      titles: read?.value.titles ?? [],
      day: null,
      partial: true,
    } satisfies Part
  })

/** The last whole part, read again in the background when it is not today's.
 * With none, `waits` says whether to wait for it or to go on without. */
const partOf = (part: PartName, { waits }: { readonly waits: boolean }) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const kept = yield* keptPart(part)
    if (kept?.day === today) return kept
    if (kept === undefined && waits) return yield* waitForPart(part)
    const { sourceKeys } = yield* Environment
    if (sourceKeys['FILMES_TMDB_CHAVE'] !== undefined)
      yield* (yield* BackgroundReads).start(part.key, readPart(part))
    const none: Part = { titles: [], day: null }
    return kept ?? none
  })

/** Reads the parts that are not today's, and waits: the daily read. False when
 * one is not whole. */
export const refreshWindow = Effect.gen(function* () {
  const { today } = yield* Run
  let whole = true
  for (const part of [FILMS, SHOWS, SEASONS])
    if ((yield* keptPart(part))?.day !== today)
      whole = (yield* waitForPart(part)).day !== null && whole
  return whole
})

/** The titles of the window with the Catálogo's of each. */
const placed = (titles: ReadonlyArray<WindowTitle>) =>
  Effect.gen(function* () {
    const listed = titles.filter(within(releaseWindow((yield* Run).today)))
    const titleOf = yield* releasesInCatalog(
      listed.flatMap(({ tconst }) => tconst ?? []),
    )
    // TMDB may have one work as a film and as a show: the film stays. A show
    // that premieres is there once, without a later season (#4085).
    const taken = new Set<string>()
    return listed.flatMap(({ tconst, ...release }): FoundRelease[] => {
      const inCatalog = titleOf(tconst ?? undefined)
      // A season opens its show's page: with none, there is nothing to open.
      if (release.kind === 'season' && inCatalog?.kind !== 'show') return []
      if (inCatalog !== undefined) {
        if (taken.has(inCatalog.id)) return []
        taken.add(inCatalog.id)
      }
      return [{ ...release, inCatalog }]
    })
  })

/** The whole window, one for every order, filter and viewer (#4084). `read`
 * names it, for what is kept of it; null when TMDB left something out, and then
 * nothing is. */
export const foundReleases = Effect.gen(function* () {
  // First, so the shows are read while a page waits for the films.
  const shows = yield* partOf(SHOWS, { waits: false })
  const seasons = yield* partOf(SEASONS, { waits: false })
  const films = yield* partOf(FILMS, { waits: true })
  const titles = placed([...films.titles, ...shows.titles, ...seasons.titles])
  if ('partial' in films) return { found: yield* titles, read: null }
  const read = [films.day, shows.day, seasons.day]
  const found = yield* sharedRead('releases-window', read, titles, {
    scope: { catalog: true },
    perViewer: false,
    clone: false,
  })
  return { found, read }
})

/** The new seasons of the shows `viewer` follows (#4085), kept for her alone
 * and never beside the window, which everyone reads. Those TMDB was not asked
 * about yet are asked in the background, and are there in a later read. */
const foundForHer = (viewer: string) =>
  cachedRead(
    'followed-seasons',
    viewer,
    { perViewer: true, scope: { catalog: true, people: [viewer] } },
    Effect.gen(function* () {
      const run = yield* Run
      const window = releaseWindow(run.today)
      const { seasons, missing } = yield* followedSeasons(viewer, window)
      if (missing.length > 0) {
        yield* run.disableSource('tmdb-followed-seasons-left')
        const { sourceKeys } = yield* Environment
        if (sourceKeys['FILMES_TMDB_CHAVE'] !== undefined)
          yield* (yield* BackgroundReads).start(
            `followed-seasons:${viewer}`,
            askFollowedSeasons(missing, window),
          )
      }
      if (seasons.length === 0) return []
      const titleOf = yield* releasesInCatalog(
        seasons.flatMap(({ tconst }) => tconst ?? []),
      )
      return seasons.flatMap((season): FoundRelease[] => {
        const inCatalog = titleOf(season.tconst ?? undefined)
        return inCatalog === undefined
          ? []
          : [{ ...listedSeason(season), inCatalog, offers: season.offers }]
      })
    }),
  )

/** Her own seasons that `found`, the window, does not have. */
export const onlyHers = (found: ReadonlyArray<FoundRelease>, viewer: string) =>
  Effect.gen(function* () {
    const there = new Set(found.map(({ inCatalog }) => inCatalog?.id))
    return (yield* foundForHer(viewer)).filter(
      ({ inCatalog }) => !there.has(inCatalog?.id),
    )
  })
