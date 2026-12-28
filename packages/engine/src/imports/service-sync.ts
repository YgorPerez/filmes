import { Clock, Effect, Exit, Option } from 'effect'
import type { AnimeMapStore } from '../catalog/anime-map.ts'
import { DataStore, ENGINE_AUTHOR, type Author } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import {
  mergeImportedEpisodes,
  readHistory,
  saveHistory,
  type ImportedEpisode,
  type WatchedEpisode,
} from '../episodes/facts.ts'
import {
  readShowStates,
  writeShowStates,
  type ShowStateMark,
} from '../episodes/show-states.ts'
import { resolvePerson } from '../people/people.ts'
import { childAgeOn, finderSource, type Person } from '../people/Person.ts'
import {
  engineError,
  type EngineError,
  type Environment,
} from '../runtime/EngineError.ts'
import { ownSignIn, Run } from '../runtime/Run.ts'
import {
  ACCESS_REVOKED,
  LiveServices,
  type LiveService,
  type ServiceChange,
  type ServiceRead,
  type ServiceTitle,
  type SyncRecord,
} from '../sources/connected-service.ts'
import {
  SERVICE_IDS,
  SERVICE_NAMES,
  type ServiceId,
} from '../sources/service-ids.ts'
import {
  connectionFailure,
  failureKind,
  logServiceFailure,
  SourceFailure,
  type Transport,
} from '../sources/Source.ts'
import type { Tmdb } from '../sources/Tmdb.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { type Connection, Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import {
  agreements,
  forgetAgreement,
  isOurs,
  keep,
  LEASE_MS,
  watchedAgain,
} from './service-agreement.ts'
import { reloadPersonSimkl } from './backups.ts'
import {
  byTitle,
  dayOf,
  reloadListFacts,
  ownRatings,
  readServiceList,
  readUnmatched,
  showStanding,
  without,
  writeServiceList,
  writeUnmatched,
  type ListedWatch,
  type PlacedEntry,
  type ServiceEntry,
  type Unmatched,
  type Via,
} from './service-list.ts'
import { matchEntries, type Match } from './service-match.ts'
import { reloadPersonTrakt, requireImportTables } from './trakt.ts'

// Bringing what a Pessoa has on a connected service [service sync] (#4197, spec #4191), and taking it out when she disconnects.
// It only reads: nothing here goes to the service (#4194).
//
// A sync asks the service what changed, finds each title's place (`service-match.ts`) and writes, in one change: her list of
// the service and what has no place (`service-list.ts`), the Fatos made of it, her new Episódios with the service as their
// Fonte, and her Pausados and Larguei. The next read starts where this one did only after all of that is kept.
//
// What is hers in the Finder stands: a Nota she gave here is never changed by a read, nor a Pausado, and an Episódio she took
// out does not come back until the service says it again as new. Whose change wins is #4194's, by the dates the list keeps.
//
// It runs when she connects, opens the Finder or a Sessão, or asks; never by a timer, which Simkl's rules forbid.

/** Not sooner than this after the last one, unless she asks. */
export const SYNC_EVERY_MS = 15 * 60_000

// From changes to titles

const textFields = ({ name, year, slug, anime }: ServiceTitle) => ({
  ...(anime && { anime }),
  ...(name !== undefined && { name }),
  ...(year !== undefined && { year }),
  ...(slug !== undefined && { slug }),
})

/** The base and number the service knows the title by: the first of its own. */
const keyOf = (service: Pick<LiveService, 'numbers'>, title: ServiceTitle) => {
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

const sameWatch = (a: ListedWatch, b: ListedWatch) =>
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
        ...without(entry, 'ratedAt'),
        rating: change.rating,
        ...(change.at !== null && { ratedAt: change.at }),
      }
    case 'unrated':
      return without(entry, 'rating', 'ratedAt')
    case 'state':
      return {
        ...without(entry, 'stateAt'),
        state: change.state,
        ...(change.at !== null && { stateAt: change.at }),
      }
    case 'unlisted':
      return without(entry, 'state', 'stateAt')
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
      ...(start?.ratedAt !== undefined && { ratedAt: start.ratedAt }),
      ...(start?.state !== undefined && { state: start.state }),
      ...(start?.stateAt !== undefined && { stateAt: start.stateAt }),
      since: had.get(key)?.since ?? today,
      ...textFields(change.title),
    }
    entries.set(key, after(entry, change))
  }
  const there =
    read.listed === undefined
      ? null
      : new Set(read.listed.map((id) => `${service.numbers[0]}:${id}`))
  const gone = new Set(
    [...had.keys()].filter(
      (key) =>
        ((read.whole || complete.has(key)) && !entries.has(key)) ||
        (there !== null && !there.has(key) && !entries.has(key)),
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
const numbered = Effect.fnUntraced(function* (read: ServiceRead) {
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

// Into her data

// Use the same part and account precedence as ratings and show states.
// Keep the underlying files for rollback and disconnection.
const activeEntries = (
  db: Connection,
  service: ServiceId,
  list: readonly PlacedEntry[],
) => (service === 'simkl' ? [...byTitle(db, list).values()].flat() : list)

/** The Episódios of her entries, each with its watch. */
const episodesOf = (entries: Iterable<PlacedEntry>) =>
  new Map(
    [...entries].flatMap((entry) =>
      entry.watched.flatMap((watch) =>
        (watch.episodes ?? []).map((id) => [id, watch] as const),
      ),
    ),
  )

const labelled = Effect.fnUntraced(function* (
  db: Connection,
  watches: ReadonlyMap<string, ListedWatch>,
  service: ServiceId,
  today: string,
) {
  const rows = yield* db.all(
    `SELECT e.id, e.serie_id, e.temporada, e.numero, e.titulo, f.titulo AS serie
       FROM episodios e JOIN filmes f ON f.id = e.serie_id
      WHERE e.id IN (SELECT value FROM json_each(?))
      ORDER BY e.serie_id, e.temporada, e.numero`,
    JSON.stringify([...watches.keys()]),
  )
  return rows.map((row): ImportedEpisode => {
    const id = text(row, 'id')
    const { at, rating, ratingOnly } = watches.get(id)!
    const season = numOrNull(row, 'temporada')
    const number = numOrNull(row, 'numero')
    const title = text(row, 'titulo')
    return {
      show: text(row, 'serie_id'),
      showLabel: text(row, 'serie'),
      episode: id,
      episodeLabel:
        season === null || number === null
          ? title
          : `T${season}E${number} ${title}`,
      date: dayOf(at) ?? today,
      undated: at === null,
      rating: rating ?? null,
      ...(rating !== undefined && { ratingService: service }),
      ...(ratingOnly && { ratingOnly }),
      ...(at !== null && at.length > 10 && { at: Date.parse(at) }),
    }
  })
})

const scoreOf = (watch: ListedWatch | undefined) => ({
  value: watch?.rating ?? null,
  at: watch?.ratedAt ?? null,
})

// Correct the two fields independently: a service rating on a Finder watch
// still belongs to the service, and a later Finder rating survives its removal.
const reconcileEpisodes = Effect.fnUntraced(function* (
  db: Connection,
  person: Person,
  service: ServiceId,
  had: ReadonlyMap<string, ListedWatch>,
  has: ReadonlyMap<string, ListedWatch>,
  today: string,
  via: Via,
) {
  const changed = new Map(
    [...had].filter(([id, previous]) => {
      const watch = has.get(id)
      return (
        !watch ||
        watch.at !== previous.at ||
        watch.rating !== previous.rating ||
        watch.ratedAt !== previous.ratedAt ||
        watch.ratingOnly !== previous.ratingOnly
      )
    }),
  )
  const added = new Set<string>()
  for (const [id, watch] of has)
    if (!had.has(id) && watch.rating !== undefined) added.add(id)
  if (!changed.size && !added.size) return
  const others = new Map<string, ServiceId>()
  for (const id of SERVICE_IDS) {
    if (id === service) continue
    for (const [episode, watch] of episodesOf(
      activeEntries(db, id, yield* readServiceList(person.slug, id)),
    ))
      if (!watch.ratingOnly && !others.has(episode)) others.set(episode, id)
  }
  const history = yield* readHistory(person.slug)
  const ledger = yield* agreements(person.slug)
  const from = `${SERVICE_NAMES[service]} de `
  const unsent = new Set<string>()
  const lines = history.flatMap((line): readonly WatchedEpisode[] => {
    const id = db.releases().shownEpisode(line.episode)
    const key =
      changed.has(line.episode) || added.has(line.episode) ? line.episode : id
    const previous = changed.get(key)
    const watch = has.get(key)
    if (!previous && !added.has(key)) return [line]
    // A read confirming our own write is not a new score underneath
    // the temporary mark. Only independent edits change what undo restores.
    const score = ledger.get('rated ' + id)
    const echo =
      (score?.awaiting?.[service] !== undefined &&
        score.observed[service] === (watch?.rating ?? null)) ||
      isOurs(score, service, scoreOf(watch))
    let saved = line
    if (!echo) {
      // The last account observation, not the undo record, tells us
      // which score was removed. A Finder-origin score has no replaced
      // rating, and a failed send already recorded the new Finder value.
      if (
        previous?.rating !== undefined &&
        watch?.rating === undefined &&
        score?.observed[service] === previous.rating &&
        line.rating !== null &&
        line.rating !== previous.rating &&
        (!line.ratingService || line.ratingService === 'finder') &&
        (score.observed.finder !== line.rating ||
          (score.origin === 'finder' && score.value === line.rating))
      )
        unsent.add(key)
      // Once changed or removed, a score can never be the observation
      // replaced by the mark again, even if the same number returns.
      if (
        line.replacedRating?.service === service &&
        (previous?.rating !== watch?.rating ||
          previous?.ratedAt !== watch?.ratedAt)
      )
        saved = without(saved, 'replacedRating')
      if (
        line.beforeRatingService === service &&
        previous?.rating !== watch?.rating
      )
        saved = { ...saved, beforeWatch: watch?.rating ?? null }
    }
    if (!previous) return [saved]
    // Older files kept only the watch source. Infer ownership only when
    // the source and the last imported value still agree.
    const ownsRating =
      line.ratingService === service ||
      (line.ratingService === undefined &&
        line.source.startsWith(from) &&
        line.rating === previous.rating)
    const updateRating =
      ownsRating || (line.rating === null && watch?.rating !== undefined)
    const rating = updateRating ? (watch?.rating ?? null) : line.rating
    const updated =
      rating === line.rating
        ? saved
        : {
            ...saved,
            rating,
            ratingService: rating === null ? undefined : service,
          }
    if (line.ratingOnly && rating === null && (!watch || watch.ratingOnly))
      return []
    const restored =
      line.ratingOnly && previous.ratingOnly && watch && !watch.ratingOnly
    if (!restored && !line.source.startsWith(from)) return [updated]
    const other = others.get(key)
    if (!watch || watch.ratingOnly) {
      if (other)
        return [
          { ...updated, source: `${SERVICE_NAMES[other]} de ${person.name}` },
        ]
      if (rating === null) return []
      return [
        {
          ...updated,
          source: updateRating ? line.source : finderSource,
          undated: true,
          ratingOnly: true,
        },
      ]
    }
    if (
      other ||
      (previous.at === watch.at && previous.ratingOnly === watch.ratingOnly)
    )
      return [updated]
    return [
      {
        ...updated,
        source: from + person.name,
        date: dayOf(watch.at) ?? today,
        undated: watch.at === null,
        ratingOnly: false,
      },
    ]
  })
  // Individual reads can see an edit and its reversal between two
  // combined runs. Reconsider a returning score even if its value is
  // identical to the last agreement. A predicted write is just an echo.
  if (via === 'account' && ledger.size) {
    let dirty = false
    for (const key of [...changed.keys(), ...added]) {
      const previous = changed.get(key)
      const watch = has.get(key)
      if (
        previous?.rating === watch?.rating &&
        previous?.ratedAt === watch?.ratedAt
      )
        continue
      const place = 'rated ' + db.releases().shownEpisode(key)
      const row = ledger.get(place)
      // The next combined run settles a write whose answer was lost.
      if (!row || isOurs(row, service, scoreOf(watch))) continue
      const awaiting = { ...row.awaiting }
      const observed = { ...row.observed }
      if (awaiting[service] !== undefined) delete awaiting[service]
      else if (unsent.has(key)) observed[service] = null
      else if (
        watch?.rating !== undefined &&
        observed[service] === watch.rating
      )
        delete observed[service]
      else continue
      ledger.set(place, { ...row, observed, awaiting })
      dirty = true
    }
    if (dirty) yield* keep(person.slug, ledger)
  }
  if (
    lines.some((line, i) => line !== history[i]) ||
    lines.length < history.length
  )
    yield* saveHistory(db, person.slug, lines)
})

/** Her Pausados and Larguei as the service says, where it said something new. One she set in the Finder stays, and so does
 * a show she went on with after it. */
const applyStates = Effect.fnUntraced(function* (
  db: Connection,
  slug: string,
  service: ServiceId,
  before: readonly PlacedEntry[],
  now: readonly PlacedEntry[],
) {
  const { shown, same } = db.releases()
  const was = byTitle(db, before)
  const is = byTitle(db, now)
  const marks = yield* readShowStates(slug)
  const history = yield* readHistory(slug)
  const from = `${SERVICE_NAMES[service]} de `
  let next: readonly ShowStateMark[] = marks
  for (const title of new Set([...was.keys(), ...is.keys()])) {
    const then = showStanding(was.get(title) ?? [])
    const entries = is.get(title) ?? []
    const standing = showStanding(entries)
    const backup = service === 'simkl' && standing?.via === 'file'
    const unchanged = then?.state === standing?.state
    if (unchanged && (!backup || then?.at === standing?.at)) continue
    const mark = next.find((one) => same(one.show, title))
    if (mark !== undefined && mark.source !== service) continue
    // A different backup can date the same pause differently. Only
    // refresh an existing mark, never one she cleared in the Finder.
    if (unchanged && !mark) continue
    next = next.filter((one) => one !== mark)
    if (standing === null || standing.state === 'planned') continue
    if (!entries.some((entry) => entry.as === 'show')) continue
    // Only a live list change is known to have happened since the last
    // read. A restored backup still describes its original day.
    const at =
      (!backup && was.has(title)) || standing.at === null
        ? yield* Clock.currentTimeMillis
        : Date.parse(
            standing.at.length === 10
              ? standing.at + 'T12:00:00Z'
              : standing.at,
          )
    const date = dayOf(new Date(at).toISOString())!
    const wentOn = history.some(
      (line) =>
        same(line.show, title) &&
        !line.undated &&
        !line.source.startsWith(from) &&
        line.date > date,
    )
    if (wentOn) continue
    next = [
      ...next,
      { show: shown(title), state: standing.state, date, at, source: service },
    ]
  }
  if (next !== marks) yield* writeShowStates(slug, next)
})

/** The Fatos of the service, from its files and its list. */
export const reloadFacts = Effect.fnUntraced(function* (
  db: Connection,
  person: Person,
  service: ServiceId,
) {
  if (service === 'simkl') return yield* reloadPersonSimkl(db, person, 'simkl')
  if (service === 'trakt') return yield* reloadPersonTrakt(db, person)
  return yield* reloadListFacts(db, person, service)
})

export interface Placing {
  readonly entry: ServiceEntry
  readonly match: Match
}

const waitingOf = (
  service: ServiceId,
  { entry, match }: Placing,
): readonly Unmatched[] => {
  if (match.kind === 'adult' || match.left === null) return []
  const { reason, title, watched } = match.left
  return [
    {
      service,
      reason,
      title,
      entry: {
        ...(match.placed !== null
          ? without(entry, 'rating', 'ratedAt', 'state', 'stateAt')
          : match.named
            ? entry
            : without(entry, 'name', 'slug')),
        watched,
      },
    },
  ]
}

const placedOf = ({ entry, match }: Placing): readonly PlacedEntry[] =>
  match.kind === 'adult' || match.placed === null
    ? []
    : [{ ...entry, ...match.placed }]

/** How many came, went or wait, by one change of her list. */
export interface ServiceBrought {
  /** Titles with a place in her list now. */
  readonly titles: number
  /** Episódios that came into her history. */
  readonly episodes: number
  /** Titles, or Episódios of one, with no place. */
  readonly unmatched: number
}

/** Puts titles of the service into her data, and takes `gone` out. It runs inside the caller's transaction, and it is the way
 * in for a file of the site too (`via: 'file'`). */
export const bringEntries = Effect.fnUntraced(function* (
  db: Connection,
  person: Person,
  service: ServiceId,
  via: Via,
  placing: readonly Placing[],
  gone: ReadonlySet<string> = new Set(),
  /** The agreement she had, when a disconnection already dropped it. */
  agreed?: Effect.Success<ReturnType<typeof agreements>>,
) {
  const { slug } = person
  yield* requireImportTables(db)
  const { today } = yield* Run
  const touched = new Set([...gone, ...placing.map(({ entry }) => entry.key)])
  const stays = (entry: ServiceEntry) =>
    entry.via !== via || !touched.has(entry.key)
  const before = yield* readServiceList(slug, service)
  const list = [...before.filter(stays), ...placing.flatMap(placedOf)]
  yield* writeServiceList(slug, service, list)
  const waiting = [
    ...(yield* readUnmatched(slug)).filter(
      (one) => one.service !== service || stays(one.entry),
    ),
    ...placing.flatMap((one) => waitingOf(service, one)),
  ]
  yield* writeUnmatched(slug, waiting)
  // Saving and removing a Simkl file reload the films and series together.
  if (via !== 'file' || service !== 'simkl')
    yield* reloadFacts(db, person, service)

  const had = episodesOf(activeEntries(db, service, before))
  const has = episodesOf(activeEntries(db, service, list))
  const watchedBefore = yield* readHistory(slug)
  yield* reconcileEpisodes(db, person, service, had, has, today, via)
  // Only what is new: one she took out of the Finder stays out, until she
  // watches it again there.
  const ledger = agreed ?? (yield* agreements(slug))
  const { shownEpisode } = db.releases()
  // A file of the same service may have another date for the episode.
  const ofAccount = (entries: readonly PlacedEntry[]) =>
    episodesOf(entries.filter((entry) => entry.via === 'account'))
  const [then, now] = [ofAccount(before), ofAccount(list)]
  if (via === 'account' && !agreed) {
    // The account came without an episode that only a file had. The Finder
    // stops showing it, but she removed it nowhere: the agreement stands, and
    // the next combined run sends it to the account.
    // A Nota alone, on a line or in a list, is no watch.
    const inFiles = episodesOf(list.filter((entry) => entry.via === 'file'))
    const watchedIn = (entries: ReadonlyMap<string, ListedWatch>, id: string) =>
      entries.has(id) && !entries.get(id)!.ratingOnly
    const watchedOf = (lines: readonly WatchedEpisode[]) =>
      lines.filter((line) => !line.ratingOnly).map((line) => line.episode)
    const left = new Set(watchedOf(yield* readHistory(slug)))
    let dirty = false
    for (const episode of watchedOf(watchedBefore)) {
      if (
        left.has(episode) ||
        watchedIn(then, episode) ||
        !watchedIn(inFiles, episode)
      )
        continue
      const place = 'watched ' + shownEpisode(episode)
      const row = ledger.get(place)
      if (row?.value !== 'watched') continue
      ledger.set(place, { ...row, observed: { ...row.observed, finder: null } })
      dirty = true
    }
    if (dirty) yield* keep(slug, ledger)
  }
  const fresh = new Map(
    [...has].flatMap(([id, any]) => {
      if (!had.has(id)) {
        // Only a file under the account's list still has what she removed.
        const removed =
          via === 'account' &&
          !now.has(id) &&
          ledger.get('watched ' + shownEpisode(id))?.value === null
        return removed ? [] : [[id, any] as const]
      }
      const [previous, watch] = [then.get(id), now.get(id)]
      if (!watch) return []
      const at = lastWatched(watch)
      const row = ledger.get('watched ' + shownEpisode(id))
      return via === 'account' &&
        watchedAgain(row, service, previous ? lastWatched(previous) : null, at)
        ? [[id, { ...watch, at }] as const]
        : []
    }),
  )
  const merged = yield* mergeImportedEpisodes(
    db,
    slug,
    `${SERVICE_NAMES[service]} de ${person.name}`,
    yield* labelled(db, fresh, service, today),
  )
  yield* applyStates(db, slug, service, before, list)
  return {
    titles: list.length,
    episodes: merged.added,
    unmatched: waiting.filter((one) => one.service === service).length,
  } satisfies ServiceBrought
})

// One sync

type SyncError = EngineError | SqliteError | GitError
type SyncServices =
  | AnimeMapStore
  | DataStore
  | Environment
  | Run
  | Sqlite
  | Tmdb
  | Transport

export interface SyncServiceInput {
  readonly person: string
  readonly service: ServiceId
  /** A short session read may only continue an existing sync. */
  readonly incrementalOnly?: boolean
  /** She asked for it now, not the Finder on its own. */
  readonly asked?: boolean
  readonly author?: Author
}

export type ServiceSync =
  | ({ readonly status: 'synced' } & ServiceBrought)
  | {
      readonly status:
        /** The service is off, or the Finder never reads it. */
        | 'off'
        /** A child's profile connects nothing. */
        | 'child'
        | 'not_connected'
        /** The service took the access back: she has to connect again. */
        | 'revoked'
        /** Read less than 15 minutes ago. */
        | 'recent'
        /** Another one is running. */
        | 'running'
        | 'failed'
    }
  /** The service takes no more requests of hers until then. */
  | { readonly status: 'waiting'; readonly until: number }

// Check again under the lease: another run may have finished or hit
// a rate limit since the preliminary check.
export function syncDelay(record: SyncRecord, now: number, asked: boolean) {
  if (record.waitUntil && record.waitUntil > now)
    return { status: 'waiting', until: record.waitUntil } as const
  if (!asked && now - (record.triedAt ?? 0) < SYNC_EVERY_MS)
    return { status: 'recent' } as const
  return null
}

export const promised = <A>(ask: (() => Promise<A>) | undefined, without: A) =>
  ask === undefined
    ? Effect.succeed(without)
    : Effect.tryPromise({
        try: ask,
        catch: (error) =>
          new SourceFailure({
            reason: connectionFailure(error),
            transient: false,
          }),
      })

export const NOTHING: SyncRecord = {
  cursor: null,
  syncedAt: null,
  failure: null,
}

export const readAndBring = Effect.fnUntraced(function* (
  service: LiveService & { readonly read: NonNullable<LiveService['read']> },
  person: Person,
  cursor: string | null,
  author: Author,
  lease: string | undefined,
  triedAt: number,
) {
  const { id, connection } = service
  const read = yield* service.read(person.slug, cursor, lease)
  if (read === null || read === ACCESS_REVOKED) return read
  const { today } = yield* Run
  const placed = new Map(
    (yield* readServiceList(person.slug, id))
      .filter(({ via }) => via === 'account')
      .map((entry) => [entry.key, entry]),
  )
  // A file's wait here too, and get another try.
  const waiting = (yield* readUnmatched(person.slug)).filter(
    (one) => one.service === id,
  )
  const left = new Map(
    waiting
      .filter(({ entry }) => entry.via === 'account')
      .map((one) => [one.entry.key, one]),
  )
  const had = new Map(
    [...new Set([...placed.keys(), ...left.keys()])].map((key) => [
      key,
      whole(placed.get(key), left.get(key))!,
    ]),
  )
  const { entries, gone } = titlesOf(
    service,
    service.episodeIds ? yield* numbered(read) : read,
    had,
    today,
  )
  const came = new Set(entries.map(({ key }) => key))
  const again = [...left.keys()]
    .filter((key) => !came.has(key) && !gone.has(key))
    .map((key) => had.get(key)!)
  const asked = [...entries, ...again]
  const matches = yield* matchEntries(asked, author)
  // Losing a mapping is not losing a watch. Keep the previous good list
  // until the catalog can place it again, without advancing its cursor.
  if (
    asked.some(({ key }, i) => {
      const previous = placed.get(key)
      const match = matches[i]!
      return (
        previous &&
        match.kind === 'kept' &&
        (match.placed === null ||
          match.placed.title !== previous.title ||
          match.left?.watched.some((watch) =>
            previous.watched.some((old) => sameWatch(old, watch)),
          ))
      )
    })
  )
    return yield* new SourceFailure({
      reason: 'mapping changed',
      transient: false,
    })
  const placing = asked.flatMap((entry, i): Placing[] => {
    const match = matches[i]!
    // Still with no place, and nothing new of it.
    const same =
      match.kind === 'kept' &&
      !came.has(entry.key) &&
      match.left?.watched.length ===
        left.get(entry.key)?.entry.watched.length &&
      (match.placed === null) === (placed.get(entry.key) === undefined)
    return same ? [] : [{ entry, match }]
  })
  const store = yield* DataStore
  // No requests or identity lookups under the grant's write lock.
  const syncedAt = yield* Clock.currentTimeMillis
  const record = { cursor: read.cursor, syncedAt, failure: null, triedAt }
  const apply =
    placing.length || gone.size
      ? store.transaction(
          { author, message: `sync ${id} ${person.slug}` },
          (db) => bringEntries(db, person, id, 'account', placing, gone),
        )
      : Effect.succeed({
          titles: placed.size,
          episodes: 0,
          unmatched: waiting.length,
        })
  if (lease && connection.stageSync) {
    const brought = yield* Effect.acquireUseRelease(
      promised(() => connection.stageSync!(person.slug, lease, record), null),
      (finish) => (finish ? apply : Effect.succeed(null)),
      (finish, exit) => Effect.sync(() => finish?.(Exit.isSuccess(exit))),
    )
    return brought && { brought, placed }
  }
  const brought = yield* apply
  yield* promised(
    connection.keepSync && (() => connection.keepSync!(person.slug, record)),
    undefined,
  )
  return { brought, placed }
})

const childNow = (person: Person) =>
  Effect.map(Run, ({ today }) => childAgeOn(person.birthYear, today) !== null)

/** Brings what changed on the service since the last time. A failure is an answer, kept in her sync record, and never of the
 * page that asked. */
export const syncService = Effect.fnUntraced(function* (
  input: SyncServiceInput,
): Effect.fn.Return<ServiceSync, SyncError, SyncServices> {
  const service = (yield* LiveServices).find(({ id }) => id === input.service)
  const read = service?.read
  if (service === undefined || !read) return { status: 'off' }
  const person = yield* resolvePerson(input.person)
  const { slug } = person
  if (yield* childNow(person)) return { status: 'child' }
  const { connection } = service
  const broken = (failure: SourceFailure) =>
    Effect.as(logServiceFailure(service.id, 'read', failure), {
      status: 'failed',
    } as const)
  return yield* Effect.gen(function* (): Effect.fn.Return<
    ServiceSync,
    SyncError | SourceFailure,
    SyncServices
  > {
    if (
      !(yield* promised(
        connection.connected && (() => connection.connected!(slug)),
        true,
      ))
    )
      return { status: 'not_connected' }
    const previous = (lease?: string) =>
      promised(
        connection.lastSync && (() => connection.lastSync!(slug, lease)),
        null,
      )
    const initial = (yield* previous()) ?? NOTHING
    const now = yield* Clock.currentTimeMillis
    const delay = syncDelay(initial, now, input.asked ?? false)
    if (delay) return delay
    if (input.incrementalOnly && !initial.cursor) return { status: 'recent' }
    return yield* Effect.acquireUseRelease(
      promised(
        connection.startSync &&
          (() =>
            connection.startSync!(
              slug,
              LEASE_MS,
              input.asked ? undefined : now - SYNC_EVERY_MS,
            )),
        undefined,
      ),
      (lease) =>
        Effect.gen(function* (): Effect.fn.Return<
          ServiceSync,
          SyncError | SourceFailure,
          SyncServices
        > {
          if (lease === null) return { status: 'running' }
          // The account may have changed since the preliminary rate check.
          const before = lease ? yield* previous(lease) : initial
          if (!before) return { status: 'not_connected' }
          const refreshed = syncDelay(before, now, input.asked ?? false)
          if (refreshed) return refreshed
          if (input.incrementalOnly && !before.cursor)
            return { status: 'recent' }
          const failed = (failure: string, waitUntil: number | null = null) => {
            const record = {
              ...before,
              triedAt: now,
              failure,
              waitUntil,
            }
            if (lease && connection.stageSync)
              return Effect.map(
                promised(
                  () => connection.stageSync!(slug, lease, record),
                  null,
                ),
                (finish) => finish?.(true),
              )
            return promised(
              connection.keepSync && (() => connection.keepSync!(slug, record)),
              undefined,
            )
          }
          const done = yield* readAndBring(
            { ...service, read },
            person,
            before.cursor,
            input.author ?? ENGINE_AUTHOR,
            lease,
            now,
          ).pipe(
            Effect.timeoutOrElse({
              duration: LEASE_MS - 30_000,
              orElse: () =>
                Effect.fail(
                  new SourceFailure({ reason: 'timed out', transient: true }),
                ),
            }),
            Effect.onExit((exit) => {
              if (Exit.isSuccess(exit)) return Effect.void
              const error = Exit.findErrorOption(exit)
              if (
                Option.isSome(error) &&
                error.value._tag === 'SourceFailure'
              ) {
                const failure = failureKind(error.value)
                const { retryAfter } = error.value
                return retryAfter === undefined
                  ? failed(failure)
                  : Effect.flatMap(Clock.currentTimeMillis, (receivedAt) =>
                      failed(failure, receivedAt + retryAfter * 1000),
                    )
              }
              return failed(
                Option.isSome(error) ? error.value._tag : 'interrupted',
              )
            }),
          )
          if (done === null) return { status: 'not_connected' }
          if (done === ACCESS_REVOKED) return { status: 'revoked' }
          return { status: 'synced', ...done.brought }
        }),
      (lease) =>
        lease && connection.endSync
          ? promised(() => connection.endSync!(slug, lease), undefined)
          : Effect.void,
    )
  }).pipe(Effect.catchTag('SourceFailure', broken))
})

/** Before a new Sessão, the services of each Presente who connected one, as `syncAttendeesTrakt` does with the Trakt: a
 * failure is a warning. */
export const syncAttendeesServices = Effect.fnUntraced(function* (
  attendees: readonly string[],
  author: Author,
): Effect.fn.Return<string[], never, SyncServices> {
  const warnings: string[] = []
  const services = (yield* LiveServices).filter(
    ({ id, read }) => id !== 'trakt' && read !== null,
  )
  for (const { id, name } of services)
    for (const attendee of attendees) {
      const person = yield* Effect.option(resolvePerson(attendee))
      if (Option.isNone(person)) continue
      const { slug } = person.value
      const status = yield* syncService({
        person: slug,
        service: id,
        incrementalOnly: true,
        author,
      }).pipe(
        Effect.map((done) => done.status),
        // Only an incremental read fits in the session budget.
        Effect.timeoutOrElse({
          duration: '20 seconds',
          orElse: () => Effect.succeed('failed' as const),
        }),
        Effect.catch((error) =>
          Effect.as(
            Effect.logWarning(
              `connected service ${id}: sync failed: ${error._tag}`,
            ),
            'failed' as const,
          ),
        ),
      )
      if (status === 'failed')
        warnings.push(
          `Não deu para atualizar o ${name} de ${person.value.name}; a Sessão usa o que já estava.`,
        )
      if (status === 'revoked')
        warnings.push(
          `O ${name} de ${person.value.name} recusou a conexão; conecte o ${name} de novo para voltar a ler a lista.`,
        )
    }
  return warnings
})

// What she sees of it

/** A title of hers with no place, as her page shows it. */
export interface WaitingTitle {
  readonly key: string
  readonly kind: 'film' | 'show'
  /** Null when nobody could say it is no adult title. */
  readonly name: string | null
  readonly year: number | null
  /** Its number on the service, for one with no name. */
  readonly number: string
  /** Its page there. */
  readonly page: string | null
  readonly reason: string
  /** How many Episódios of it wait; 0 when it is the whole title. */
  readonly episodes: number
}

export interface ServiceSummary {
  /** Whether a child's profile, which connects nothing. */
  readonly child: boolean
  /** Titles of the connection in her data. */
  readonly titles: number
  /** Notas of the service that did not come in, for hers in the Finder. */
  readonly own: number
  readonly waiting: readonly WaitingTitle[]
}

/** What a service brought her and what waits for a place. */
export const serviceSummary = Effect.fnUntraced(function* (input: {
  readonly person: string
  readonly service: ServiceId
}) {
  yield* ownSignIn
  const person = yield* resolvePerson(input.person)
  const service = (yield* LiveServices).find(({ id }) => id === input.service)
  const list = yield* readServiceList(person.slug, input.service)
  const placed = new Set(list.map(({ via, key }) => `${via} ${key}`))
  return {
    child: yield* childNow(person),
    titles: list.filter(({ via }) => via === 'account').length,
    own:
      list.length === 0
        ? 0
        : yield* (yield* Sqlite).read((db) =>
            Effect.map(
              ownRatings(db, person.slug),
              (own) =>
                list.filter(
                  (entry) =>
                    entry.rating !== undefined &&
                    own.has(db.releases().shown(entry.title)),
                ).length,
            ),
          ),
    waiting: (yield* readUnmatched(person.slug))
      .filter((one) => one.service === input.service)
      .map(({ entry, reason }): WaitingTitle => {
        const { key, kind, ids, via, name, year, slug, anime } = entry
        return {
          key,
          kind,
          name: name ?? null,
          year: year ?? null,
          number: key.slice(key.indexOf(':') + 1),
          page:
            service?.page?.({
              kind,
              ids,
              ...(anime && { anime }),
              ...(slug !== undefined && { slug }),
            }) ?? null,
          reason,
          episodes: placed.has(`${via} ${key}`) ? entry.watched.length : 0,
        }
      }),
  } satisfies ServiceSummary
})

/** Takes out what came only from her connection to the service: its list, the Fatos made of it, the Episódios with it as their
 * Fonte and the Pausados it set. What a file, another service or she also has stays. The app drops the access before it
 * calls this, so a sync under way brings nothing after. */
export const forgetService = Effect.fnUntraced(function* (input: {
  readonly person: string
  readonly service: ServiceId
  readonly author?: Author
}) {
  yield* ownSignIn
  const person = yield* resolvePerson(input.person)
  const { service } = input
  if (service === 'trakt')
    return yield* engineError(
      'invalid_usage',
      'o que veio do Trakt fica com ela',
    )
  const store = yield* DataStore
  return yield* store.transaction(
    {
      author: input.author ?? ENGINE_AUTHOR,
      message: `disconnect ${service} ${person.slug}`,
    },
    (db) =>
      Effect.gen(function* () {
        const mine = ({ via }: ServiceEntry) => via === 'account'
        const gone = new Set(
          [
            ...(yield* readServiceList(person.slug, service)),
            ...(yield* readUnmatched(person.slug))
              .filter((one) => one.service === service)
              .map(({ entry }) => entry),
          ]
            .filter(mine)
            .map(({ key }) => key),
        )
        const agreed = yield* agreements(person.slug)
        yield* forgetAgreement(person.slug, service)
        if (gone.size > 0)
          yield* bringEntries(db, person, service, 'account', [], gone, agreed)
        return { titles: gone.size }
      }),
  )
})
