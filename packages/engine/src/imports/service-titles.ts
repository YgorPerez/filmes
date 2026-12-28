import { Effect } from 'effect'
import type {
  LiveService,
  ServiceChange,
  ServiceRead,
  ServiceTitle,
} from '../sources/connected-service.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import type { Observation } from './service-agreement.ts'
import {
  without,
  type ListedWatch,
  type PlacedEntry,
  type ServiceEntry,
  type Unmatched,
  type Via,
} from './service-list.ts'

// From changes to titles

const textFields = ({ name, year, slug, anime }: ServiceTitle) => ({
  ...(anime && { anime }),
  ...(name !== undefined && { name }),
  ...(year !== undefined && { year }),
  ...(slug !== undefined && { slug }),
})

/** The base and number the service knows the title by: the first of its own. */
export const keyOf = (
  service: Pick<LiveService, 'numbers'>,
  title: ServiceTitle,
) => {
  const base = service.numbers.find((one) => title.ids[one] !== undefined)
  return base === undefined ? null : `${base}:${title.ids[base]}`
}

/** When she last watched it, as far as the service told. */
export const lastWatched = ({ at, last }: ListedWatch) => last ?? at

const timeOf = (at: string | null) => (at === null ? 0 : Date.parse(at))

// A list of every viewing may have the newest one first.
const watchedAfter = (
  previous: ListedWatch,
  watch: ListedWatch,
): ListedWatch => {
  const last = lastWatched(previous)
  return {
    ...without(previous, 'ratingOnly', 'last'),
    ...watch,
    ...(last !== null && timeOf(last) > timeOf(watch.at) && { last }),
  }
}

export const sameWatch = (a: ListedWatch, b: ListedWatch) =>
  a.season === b.season && a.number === b.number

// Trakt returns history and ratings in separate lists. Keep their dates
// independent, whichever one we encounter first.
const episodeAfter = (
  previous: ListedWatch | undefined,
  watch: ListedWatch,
  change: ServiceChange,
): ListedWatch | undefined => {
  switch (change.change) {
    case 'state':
    case 'unlisted':
      return previous
    case 'watched':
      return previous ? watchedAfter(previous, watch) : watch
    case 'unwatched':
      return previous?.rating === undefined
        ? undefined
        : { ...without(previous, 'last'), at: null, ratingOnly: true }
    case 'rated':
      return {
        ...(previous
          ? without(previous, 'ratedAt')
          : { ...watch, at: null, ratingOnly: true as const }),
        rating: change.rating,
        ...(change.at !== null && { ratedAt: change.at }),
      }
    case 'unrated':
      return previous && !previous.ratingOnly
        ? without(previous, 'rating', 'ratedAt')
        : undefined
  }
}

const NO_DATES = { started: null, progressed: null, finished: null }

/** The entry after a change. An Episódio has one watch. */
const after = (entry: ServiceEntry, change: ServiceChange): ServiceEntry => {
  const { title } = change
  if (
    change.change === 'watched' ||
    change.change === 'unwatched' ||
    (title.kind === 'episode' &&
      (change.change === 'rated' || change.change === 'unrated'))
  ) {
    if (change.change === 'unwatched' && title.number === undefined)
      return { ...entry, watched: [] }
    const watch: ListedWatch = {
      season: title.season ?? (title.anime ? 1 : null),
      number: title.number ?? null,
      at: 'at' in change ? change.at : null,
    }
    const previous = entry.watched.find((one) => sameWatch(one, watch))
    const watched = entry.watched.filter((one) => !sameWatch(one, watch))
    const next = episodeAfter(previous, watch, change)
    if (next) watched.push(next)
    return { ...entry, watched }
  }
  switch (change.change) {
    case 'rated':
      return {
        ...without(entry, 'ratedAt', 'exact'),
        rating: change.rating,
        ...(change.exact !== undefined && { exact: change.exact }),
        ...(change.at !== null && { ratedAt: change.at }),
      }
    case 'unrated':
      return without(entry, 'rating', 'exact', 'ratedAt')
    case 'state':
      return {
        ...without(entry, 'stateAt', 'dates'),
        state: change.state,
        ...(change.at !== null && { stateAt: change.at }),
        ...(change.dates && { dates: { ...NO_DATES, ...change.dates } }),
      }
    case 'unlisted':
      return without(entry, 'state', 'stateAt', 'dates')
  }
}

/** What she had of a title, placed or not, as one entry again. */
export const whole = (
  placed: PlacedEntry | undefined,
  left: Unmatched | undefined,
): ServiceEntry | undefined => {
  if (placed === undefined) return left?.entry
  const entry = without(placed, 'title', 'as')
  return {
    ...entry,
    watched: [
      ...entry.watched.map((watch) => without(watch, 'episodes')),
      ...(left?.entry.watched ?? []),
    ],
  }
}

const isEmpty = ({ watched, rating, state }: ServiceEntry) =>
  watched.length === 0 && rating === undefined && state === undefined

/** A read as what to do with her list: the titles that came or changed, and the ones that left. */
export const titlesOf = (
  service: Pick<LiveService, 'numbers'>,
  read: ServiceRead,
  had: ReadonlyMap<string, ServiceEntry>,
  today: string,
  via: Via = 'account',
) => {
  const complete = new Set(
    (read.complete ?? []).map((title) => keyOf(service, title)),
  )
  const entries = new Map<string, ServiceEntry>()
  for (const change of read.changes) {
    const key = keyOf(service, change.title)
    if (key === null) continue
    const fresh = complete.has(key) || (read.whole && !read.complete)
    const start = entries.get(key) ?? (fresh ? undefined : had.get(key))
    const entry: ServiceEntry = {
      key,
      via,
      kind: change.title.kind === 'film' ? 'film' : 'show',
      ids: Object.fromEntries(Object.entries(change.title.ids)),
      watched: start?.watched ?? [],
      ...(start?.rating !== undefined && { rating: start.rating }),
      ...(start?.exact !== undefined && { exact: start.exact }),
      ...(start?.ratedAt !== undefined && { ratedAt: start.ratedAt }),
      ...(start?.state !== undefined && { state: start.state }),
      ...(start?.stateAt !== undefined && { stateAt: start.stateAt }),
      ...(start?.dates !== undefined && { dates: start.dates }),
      since: had.get(key)?.since ?? today,
      ...textFields(change.title),
    }
    entries.set(key, after(entry, change))
  }
  const there =
    read.listed === undefined
      ? null
      : new Set(read.listed.map((id) => `${service.numbers[0]}:${id}`))
  const withheld = new Set(read.withheld)
  const gone = new Set(
    [...had.keys()].filter(
      (key) =>
        !withheld.has(key) &&
        !entries.has(key) &&
        (read.whole ||
          complete.has(key) ||
          (there !== null && !there.has(key))),
    ),
  )
  for (const [key, entry] of entries)
    if (isEmpty(entry)) {
      entries.delete(key)
      gone.add(key)
    }
  return { entries: [...entries.values()], gone }
}

// Trakt names an episode by its own IMDb number. Resolve it in the
// catalog before grouping its watches and ratings by show.
export const numbered = Effect.fnUntraced(function* (read: ServiceRead) {
  const own = read.changes.flatMap(({ title }) =>
    title.kind === 'episode' && title.number === undefined && title.ids.imdb
      ? [title.ids.imdb]
      : [],
  )
  const rows = yield* (yield* Sqlite).read((db) =>
    db.all(
      'SELECT id,serie_id,temporada,numero FROM episodios WHERE id IN (SELECT value FROM json_each(?))',
      JSON.stringify(own),
    ),
  )
  const positions = new Map(rows.map((row) => [text(row, 'id'), row]))
  const changes = read.changes.flatMap((change): ServiceChange[] => {
    const { title } = change
    if (title.kind !== 'episode') return [change]
    if (title.number !== undefined) return [change]
    const row = positions.get(title.ids.imdb ?? '')
    if (!row) return [change]
    const season = numOrNull(row, 'temporada')
    const number = numOrNull(row, 'numero')
    if (season === null || number === null) return [change]
    return [
      {
        ...change,
        title: {
          kind: 'episode',
          ids: { imdb: text(row, 'serie_id') },
          season,
          number,
        },
      },
    ]
  })
  return { ...read, changes }
})

/** A value of the agreement as the service takes it. */
export function changeOf(
  {
    field,
    value,
    at,
    exact,
  }: Pick<Observation, 'field' | 'value' | 'at'> & {
    readonly exact?: number | undefined
  },
  title: ServiceTitle,
): ServiceChange {
  if (value === null)
    return {
      change:
        field === 'rated'
          ? 'unrated'
          : field === 'state'
            ? 'unlisted'
            : 'unwatched',
      title,
    }
  if (typeof value === 'number')
    return {
      change: 'rated',
      title,
      rating: value,
      at,
      ...(exact !== undefined && { exact }),
    }
  return value === 'watched'
    ? { change: 'watched', title, at }
    : { change: 'state', title, state: value, at }
}
