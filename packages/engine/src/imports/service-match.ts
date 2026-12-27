import { Effect } from 'effect'
import { joinTitles, titlesToJoin } from '../catalog/additions.ts'
import {
  outsideEntriesOf,
  resolveOutsideEntries,
  type OutsideRange,
  type ResolvedOutside,
} from '../catalog/anime-entries.ts'
import { ANIME_SITES } from '../catalog/anime-map.ts'
import { DataStore, type Author } from '../data/DataStore.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/concurrency.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import { num, numOrNull, text } from '../sqlite/row.ts'
import { Sqlite, type Connection } from '../sqlite/Sqlite.ts'
import type { ListedWatch, PlacedEntry, ServiceEntry } from './service-list.ts'
import { hasWikidata, inCatalog, resolveFilmIds } from './stored.ts'
import { byP4835 } from './history.ts'

// Which Título, and which Episódios, a title of a connected service or of an anime site's file is (#4197): an anime's entry by
// the anime id map (#4184), a film and a show by their own numbers. Never by a name, never a guess: what is not certain has no
// place, and says why.
//
// An adult title is found here and is not kept, not even its name. The Catálogo has none, so only one with no place can be, and
// no service tells: IMDb's list and TMDB say. When neither knows the title, it is kept as its number there, with no name.

type Place = Pick<PlacedEntry, 'title' | 'as' | 'watched' | 'partNumbers'>

/** Where a title went. */
export type Match =
  | { readonly kind: 'adult' }
  | {
      readonly kind: 'kept'
      /** Null when nothing of it has a place. */
      readonly placed: Place | null
      /** What has none: the watches left, or, with no `placed`, all of it. */
      readonly left: {
        readonly reason: string
        readonly title: string | null
        readonly watched: readonly ListedWatch[]
      } | null
      /** Whether its name may be kept with what is left. */
      readonly named: boolean
    }

const unplaced = (
  { watched }: ServiceEntry,
  reason: string,
  title: string | null = null,
) => ({ placed: null, left: { reason, title, watched } })

/** The watches with their Episódios, and the ones without. */
const sorted = (
  entry: ServiceEntry,
  title: string,
  find: (watch: ListedWatch) => {
    readonly episodes?: readonly string[] | undefined
    readonly reason: string
  },
) => {
  const placed: ListedWatch[] = []
  const left: ListedWatch[] = []
  let reason = ''
  for (const watch of entry.watched) {
    const found = find(watch)
    if (found.episodes !== undefined && found.episodes.length > 0)
      placed.push({ ...watch, episodes: found.episodes })
    else {
      left.push(watch)
      reason ||= found.reason
    }
  }
  return {
    placed: { title, as: 'show' as const, watched: placed },
    left: left.length === 0 ? null : { reason, title, watched: left },
  }
}

const read = <A, E, R>(use: (db: Connection) => Effect.Effect<A, E, R>) =>
  Effect.flatMap(Sqlite, (sqlite) => sqlite.read(use))

/** Her Episódios of the show by season and number; a place with two has none. */
const placesOf = (show: string) =>
  read((db) =>
    Effect.map(
      db.all(
        'SELECT id, temporada, numero FROM episodios WHERE serie_id = ?',
        show,
      ),
      (rows) => {
        const places = new Map<string, string[]>()
        for (const row of rows) {
          const key = `${numOrNull(row, 'temporada')}x${numOrNull(row, 'numero')}`
          places.set(key, [...(places.get(key) ?? []), text(row, 'id')])
        }
        return (season: number | null, number: number | null) => {
          const ids = places.get(`${season}x${number}`) ?? []
          return ids.length === 1 ? ids : undefined
        }
      },
    ),
  )

const isShow = (tconst: string) =>
  read((db) =>
    Effect.map(
      db.get("SELECT 1 FROM filmes WHERE id = ? AND kind = 'show'", tconst),
      (row) => row !== undefined,
    ),
  )

/** The show's tconst: its IMDb number, then what Wikidata and TMDB say of its TheTVDB's and TMDB's. */
const showOf = Effect.fnUntraced(function* ({
  imdb,
  tvdb,
  tmdb,
}: ServiceEntry['ids']) {
  if (imdb !== undefined) return imdb
  const sources = yield* Tmdb
  const byTvdb =
    tvdb === undefined
      ? null
      : ((yield* read((db) => byP4835(db, tvdb))) ??
        (yield* sources.showImdbId(tvdb)))
  if (byTvdb) return byTvdb
  const id = Number(tmdb)
  return Number.isSafeInteger(id) && id > 0
    ? ((yield* sources.tvImdbId(id)) ?? null)
    : null
})

const placeShow = Effect.fnUntraced(function* (entry: ServiceEntry) {
  const show = yield* showOf(entry.ids)
  if (show === null) return unplaced(entry, 'no_title')
  if (!(yield* isShow(show))) return unplaced(entry, 'not_in_catalog', show)
  const at = yield* placesOf(show)
  return sorted(entry, show, ({ season, number }) => ({
    episodes: at(season, number),
    reason: 'no_episode',
  }))
})

const placeFilm = Effect.fnUntraced(function* (entry: ServiceEntry) {
  const { imdb, tmdb } = entry.ids
  // An anime's TMDB number may be a show's.
  const film = { imdb: imdb ?? null, tmdb: entry.anime ? null : (tmdb ?? null) }
  const found = yield* read((db) =>
    Effect.flatMap(hasWikidata(db), (wikidata) =>
      resolveFilmIds(db, film, wikidata),
    ),
  )
  const title =
    found?.[0] ??
    imdb ??
    (film.tmdb === null ? null : yield* (yield* Tmdb).imdbId(film.tmdb)) ??
    null
  if (title === null) return unplaced(entry, 'no_title')
  if (!(yield* read((db) => inCatalog(db, title))) || (yield* isShow(title)))
    return unplaced(entry, 'not_in_catalog', title)
  return {
    placed: { title, as: 'film' as const, watched: entry.watched },
    left: null,
  }
})

/** The Episódios of the number `n` in the ranges the map has of an entry. */
const inRanges = (ranges: readonly OutsideRange[], n: number) =>
  ranges.flatMap(({ first, last, season, from, to }) => {
    if (n < first || n > last || season === null) return []
    const [start, end] =
      last - first === to! - from!
        ? [from! + n - first, from! + n - first]
        : [from!, to!]
    return Array.from({ length: end - start + 1 }, (_, i) => ({
      season,
      number: start + i,
    }))
  })

/** The entry by each number an anime site gives it, the service's own first. */
const askMap = Effect.fnUntraced(function* (
  ids: ServiceEntry['ids'],
  episode?: number,
) {
  let last: ResolvedOutside | undefined
  for (const site of ['simkl', ...ANIME_SITES] as const) {
    const id = Number(ids[site])
    if (!Number.isSafeInteger(id) || id <= 0) continue
    const [answer] = yield* resolveOutsideEntries([
      { site, id, ...(episode !== undefined && { episode }) },
    ])
    last = answer
    const unknown =
      answer?.status === 'unresolved' && answer.reason === 'unknown_entry'
    if (!unknown) return { answer: answer!, site, id }
  }
  return last === undefined ? null : { answer: last, site: null, id: 0 }
})

const placeAnime = Effect.fnUntraced(function* (entry: ServiceEntry) {
  // A film is the one episode of its entry, and may be one of a show here.
  const numbered: ServiceEntry =
    entry.kind === 'film'
      ? {
          ...entry,
          watched: entry.watched.map(({ at }) => ({
            season: 1,
            number: 1,
            at,
          })),
        }
      : entry
  const film = { ...entry, watched: entry.watched.slice(0, 1) }
  const found = yield* askMap(entry.ids, entry.kind === 'film' ? 1 : undefined)
  if (
    entry.kind === 'film' &&
    (found === null ||
      (found.answer.status === 'unresolved' && found.answer.title === null))
  ) {
    const byNumbers = yield* placeFilm(film)
    if (byNumbers.placed !== null || found === null) return byNumbers
  }
  if (found === null) return unplaced(entry, 'unknown_entry')
  const { answer, site, id } = found
  if (answer.status === 'unresolved') {
    if (answer.reason !== 'several_titles' || entry.kind === 'film')
      return unplaced(entry, answer.reason, answer.title)
    return yield* placeOneByOne(entry)
  }
  if (answer.kind === 'film')
    return {
      placed: {
        title: answer.title,
        as: 'film' as const,
        watched: film.watched,
      },
      left: null,
    }
  const parts = yield* outsideEntriesOf(answer.title)
  const part = parts.find(({ sites }) =>
    sites.some((of) => of.site === site && of.id === id),
  )
  const ranges =
    part?.sites.find((of) => of.site === site && of.id === id)?.ranges ?? []
  const at = yield* placesOf(answer.title)
  const result = sorted(numbered, answer.title, ({ season, number }) => {
    const places =
      season === 0 || number === null ? [] : inRanges(ranges, number)
    const ids = places.flatMap((place) => at(place.season, place.number) ?? [])
    return {
      episodes: ids.length === places.length ? ids : undefined,
      reason: season === 0 ? 'special' : (part?.unresolved ?? 'no_episode'),
    }
  })
  if (!part) return result
  const partNumbers = part.sites.map(({ site, id }) => site + ':' + id)
  return { ...result, placed: { ...result.placed, partNumbers } }
})

/** An entry of more than one Título, when all it has watched is in the same. */
const placeOneByOne = Effect.fnUntraced(function* (entry: ServiceEntry) {
  const found = yield* Effect.forEach(entry.watched, ({ season, number }) =>
    season === 0 || number === null
      ? Effect.succeed(null)
      : askMap(entry.ids, number),
  )
  const titles = new Set(
    found.flatMap((one) =>
      one?.answer.status === 'resolved' && one.answer.kind === 'show'
        ? [one.answer.title]
        : [],
    ),
  )
  const [title] = titles
  if (title === undefined || titles.size > 1)
    return unplaced(entry, 'several_titles')
  return sorted(entry, title, (watch) => {
    const answer = found[entry.watched.indexOf(watch)]?.answer
    return answer?.status === 'resolved'
      ? { episodes: answer.episodes.map((e) => e.id), reason: 'several_titles' }
      : { reason: answer?.reason ?? 'special' }
  })
})

const isListedAdult = (tconsts: readonly string[]) =>
  read((db) =>
    Effect.map(
      db.get(
        `SELECT count(*) AS n FROM adultos
          WHERE filme_id IN (SELECT value FROM json_each(?))`,
        JSON.stringify(tconsts),
      ),
      (row) => row !== undefined && num(row, 'n') > 0,
    ),
  )

const matchOne = Effect.fnUntraced(function* (entry: ServiceEntry) {
  const { imdb, tvdb, tmdb } = entry.ids
  const listed = yield* isListedAdult(imdb === undefined ? [] : [imdb])
  if (listed) return { kind: 'adult' } satisfies Match
  const place = yield* entry.anime
    ? placeAnime(entry)
    : entry.kind === 'film'
      ? placeFilm(entry)
      : placeShow(entry)
  if (
    place.placed !== null &&
    entry.anime &&
    (yield* isListedAdult([place.placed.title]))
  )
    return { kind: 'adult' } satisfies Match
  if (place.placed !== null)
    return { kind: 'kept', ...place, named: true } satisfies Match
  const { title } = place.left
  if (title !== null && (yield* isListedAdult([title])))
    return { kind: 'adult' } satisfies Match
  const adult = yield* (yield* Tmdb).adult({
    kind: entry.kind,
    imdb: imdb ?? title ?? undefined,
    tvdb,
    tmdb: entry.anime && entry.kind === 'film' ? undefined : tmdb,
  })
  return adult === true
    ? ({ kind: 'adult' } satisfies Match)
    : ({ kind: 'kept', ...place, named: adult === false } satisfies Match)
})

const matchAll = (entries: readonly ServiceEntry[]) =>
  Effect.forEach(
    entries,
    (entry) => Effect.map(matchOne(entry), (match): Match => match),
    { concurrency: ON_DEMAND_CONCURRENCY },
  )

/** The place of each title, in the order given. One the Catálogo lacks joins it, as what an import names does (#4185); a show
 * waits for its Episódios until the next rebuild. */
export const matchEntries = Effect.fnUntraced(function* (
  entries: readonly ServiceEntry[],
  author: Author,
) {
  const matches = yield* matchAll(entries)
  const lacks = matches.flatMap((match) =>
    match.kind === 'kept' &&
    match.left?.reason === 'not_in_catalog' &&
    match.left.title !== null
      ? [match.left.title]
      : [],
  )
  const joining = yield* titlesToJoin(lacks)
  if (joining.length === 0) return matches
  const store = yield* DataStore
  yield* store.transaction(
    { author, message: 'catalog add from a connected service' },
    (db) => joinTitles(db, joining),
  )
  const joined = new Set(joining.map(({ tconst }) => tconst))
  const again = (match: Match) =>
    match.kind === 'kept' && joined.has(match.left?.title ?? '')
  const second = yield* matchAll(entries.filter((_, i) => again(matches[i]!)))
  let next = 0
  return matches.map((match) => (again(match) ? second[next++]! : match))
})
