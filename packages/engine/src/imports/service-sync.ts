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
import type { EngineError, Environment } from '../runtime/EngineError.ts'
import { ownSignIn, Run } from '../runtime/Run.ts'
import { ServiceWake } from '../runtime/ServiceWake.ts'
import {
  ACCESS_REVOKED,
  LiveServices,
  type LiveService,
  type SyncRecord,
} from '../sources/connected-service.ts'
import { forgetSends } from './mal-record.ts'
import { type EntrySends, keepingSent, sendsOf } from './mal-send.ts'
import {
  SERVICE_IDS,
  SERVICE_NAMES,
  type ServiceId,
} from '../sources/service-ids.ts'
import { type Transport } from '../sources/Source.ts'
import {
  failureKind,
  logServiceFailure,
  SourceFailure,
} from '../sources/failure.ts'
import type { Tmdb } from '../sources/Tmdb.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { type Connection, Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import {
  agreements,
  isHeld,
  forgetAgreement,
  isOurs,
  dropHeld,
  isPutBack,
  keep,
  LEASE_MS,
  watchedAgain,
} from './service-agreement.ts'
import { reloadPersonSimkl } from './backups.ts'
import { hadOn, sentThere } from './service-had.ts'
import {
  dropMark,
  NOTHING,
  oneWrite,
  promised,
  saveWith,
  settleLeft,
  SYNC_EVERY_MS,
  syncDelay,
} from './service-lease.ts'
import {
  dropLimits,
  giveBack,
  limitsOf,
  readLimits,
  unrecorded,
  weigh,
  writeLimits,
} from './service-limits.ts'
import { forgetPlays } from './service-plays.ts'
import {
  byTitle,
  dayOf,
  reloadListFacts,
  finderRatings,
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
import { mappedOf } from './service-snapshot.ts'
import { keyOf, lastWatched, numbered, sameWatch } from './service-titles.ts'
import {
  dropUndo,
  knownThere,
  readRecord,
  settleStep,
  undoIsDue,
  undoOf,
} from './service-undo.ts'
import { reloadPersonTrakt, requireImportTables } from './trakt.ts'

// Bringing what a Pessoa has on a connected service [service sync] (#4197, spec #4191), and taking it out when she disconnects.
// It only reads: what goes to the service is `service-transfer.ts`'s (#4194).
//
// A sync asks the service what changed, finds each title's place (`service-match.ts`) and writes, in one change: her list of
// the service and what has no place (`service-list.ts`), the Fatos made of it, her new Episódios with the service as their
// Fonte, and her Pausados and Larguei. The next read starts where this one did only after all of that is kept.
//
// What is hers in the Finder stands: a Nota she gave here is never changed by a read, nor a Pausado, and an Episódio she took
// out does not come back until the service says it again as new. Whose change wins is #4194's, by the dates the list keeps.
//
// It runs when she connects, opens the Finder or a Sessão, or asks; never by a timer, which Simkl's rules forbid.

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
      isPutBack(score, service, scoreOf(watch)) ||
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
      ownsRating ||
      (line.rating === null &&
        watch?.rating !== undefined &&
        !isPutBack(score, service, scoreOf(watch)))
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

/** The Pausado or Larguei of a show that a file of hers of another service
 * gives. */
const haltedByFile = Effect.fnUntraced(function* (
  db: Connection,
  slug: string,
  service: ServiceId,
  title: string,
) {
  for (const id of SERVICE_IDS) {
    if (id === service) continue
    const list = yield* readServiceList(slug, id)
    const entries = byTitle(
      db,
      list.filter(({ via }) => via === 'file'),
    ).get(title)
    const standing = showStanding(entries ?? [])
    if (standing === null || standing.state === 'planned') continue
    const at =
      standing.at === null
        ? yield* Clock.currentTimeMillis
        : Date.parse(
            standing.at.length === 10
              ? standing.at + 'T12:00:00Z'
              : standing.at,
          )
    return {
      show: db.releases().shown(title),
      state: standing.state,
      date: dayOf(new Date(at).toISOString())!,
      at,
      source: id,
    } satisfies ShowStateMark
  }
  return null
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
  const ledger = yield* agreements(slug)
  const from = `${SERVICE_NAMES[service]} de `
  let next: readonly ShowStateMark[] = marks
  for (const title of new Set([...was.keys(), ...is.keys()])) {
    const then = showStanding(was.get(title) ?? [])
    const entries = is.get(title) ?? []
    const standing = showStanding(entries)
    const backup = service === 'simkl' && standing?.via === 'file'
    const unchanged = then?.state === standing?.state
    if (unchanged && (!backup || then?.at === standing?.at)) continue
    if (
      !backup &&
      isPutBack(ledger.get('state ' + shown(title)), service, {
        value: standing?.state ?? null,
        at: standing?.at ?? null,
      })
    )
      continue
    const mark = next.find((one) => same(one.show, title))
    if (mark !== undefined && mark.source !== service) continue
    // A different backup can date the same pause differently. Only
    // refresh an existing mark, never one she cleared in the Finder.
    if (unchanged && !mark) continue
    next = next.filter((one) => one !== mark)
    if (mark !== undefined && entries.length === 0) {
      // The title left with this service: a file of another may say the same.
      const other = yield* haltedByFile(db, slug, service, title)
      if (other) next = [...next, other]
      continue
    }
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
          ? without(entry, 'rating', 'ratedAt', 'state', 'stateAt', 'dates')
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
  {
    agreed,
    stay,
  }: {
    /** The agreement she had, when a disconnection already dropped it. */
    agreed?: Effect.Success<ReturnType<typeof agreements>> | undefined
    /** What stays of her list, when another account may be connected. */
    stay?: ((list: readonly PlacedEntry[]) => PlacedEntry[]) | undefined
  } = {},
) {
  const { slug } = person
  yield* requireImportTables(db)
  const { today } = yield* Run
  const touched = new Set([...gone, ...placing.map(({ entry }) => entry.key)])
  const stays = (entry: ServiceEntry) =>
    entry.via !== via || !touched.has(entry.key)
  const before = yield* readServiceList(slug, service)
  const list = [
    ...(stay?.(before) ?? before).filter(stays),
    ...placing.flatMap(placedOf),
  ]
  yield* writeServiceList(slug, service, list)
  const waited = yield* readUnmatched(slug)
  const dismissed = new Map(
    waited.flatMap((one) =>
      one.service === service && one.entry.via === via && one.dismissed
        ? [[one.entry.key, one.dismissed] as const]
        : [],
    ),
  )
  const waiting = [
    ...waited.filter((one) => one.service !== service || stays(one.entry)),
    ...placing
      .flatMap((one) => waitingOf(service, one))
      .map((one) => {
        const reason = dismissed.get(one.entry.key)
        return reason === undefined ? one : { ...one, dismissed: reason }
      }),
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
        const row = ledger.get('watched ' + shownEpisode(id))
        const back = now.get(id)
        // Only a file under the account's list still has what she removed,
        // or an undo of the Finder's put it back there.
        const known =
          via === 'account' &&
          (back
            ? isPutBack(row, service, {
                value: 'watched',
                at: lastWatched(back),
              })
            : row?.value === null)
        return known ? [] : [[id, any] as const]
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

/** Her list once another account may be connected: what the one before had
 * stays in the Finder, without what the one of `now` has too, and without what
 * she took out here before a read could tell. */
const staying = (
  db: Connection,
  list: readonly PlacedEntry[],
  now: readonly PlacedEntry[],
  agreed: Effect.Success<ReturnType<typeof agreements>>,
) => {
  const { shown } = db.releases()
  const episodes = episodesOf(now)
  const byKey = new Map(now.map((entry) => [entry.key, entry]))
  return list.flatMap((entry): PlacedEntry[] => {
    if (entry.via !== 'account') return [entry]
    const there = byKey.get(entry.key)
    const isOut = (field: 'watched' | 'rated' | 'state') =>
      entry.as === 'film' &&
      agreed.get(`${field} ${shown(entry.title)}`)?.value === null
    const left: PlacedEntry = {
      ...entry,
      via: 'file',
      stayed: true,
      watched:
        entry.as === 'film'
          ? isOut('watched') || there?.watched.length
            ? []
            : entry.watched
          : entry.watched.filter(
              ({ episodes: of = [] }) => !of.every((one) => episodes.has(one)),
            ),
    }
    const { rating: _rating, ratedAt: _ratedAt, ...unrated } = left
    const scored: PlacedEntry =
      isOut('rated') || there?.rating !== undefined ? unrated : left
    const { state: _state, stateAt: _stateAt, ...stateless } = scored
    const rest: PlacedEntry =
      isOut('state') || there?.state !== undefined ? stateless : scored
    // With nothing of its own beside the one of now, it says nothing.
    return there === undefined && entry.as === 'show'
      ? [rest]
      : rest.watched.length > 0 ||
          rest.rating !== undefined ||
          rest.state !== undefined
        ? [rest]
        : []
  })
}

// One sync

type SyncError = EngineError | SqliteError | GitError
type Around = DataStore | Run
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
        /** Too much of her list there is gone at once: it waits for her. */
        | 'stopped'
        /** The Finder is still taking out what it had sent. */
        | 'undoing'
    }
  /** The service takes no more requests of hers until then. */
  | { readonly status: 'waiting'; readonly until: number }

/** Which account it is, under a key of the app's; null when nobody can tell. */
const accountOf = Effect.fnUntraced(function* (
  { id, account, connection }: LiveService,
  slug: string,
  lease: string | undefined,
) {
  const { signed } = connection
  if (account === undefined || signed === undefined) return null
  const who = yield* account(slug, lease).pipe(
    // Down for a moment, it is asked again with the next read.
    Effect.catchIf(
      ({ transient }) => !transient,
      (failure) => Effect.as(logServiceFailure(id, 'read', failure), null),
    ),
  )
  if (who === ACCESS_REVOKED) return who
  return who?.id ? signed(who.id) : null
})

/** Reads the account and brings what changed, unless too much of her list
 * is gone at once: then it keeps only the question (`service-limits.ts`),
 * and the next read starts where this one did. */
export const readAndBring = Effect.fnUntraced(function* (
  service: LiveService & { readonly read: NonNullable<LiveService['read']> },
  person: Person,
  previous: SyncRecord,
  author: Author,
  lease: string | undefined,
  triedAt: number,
  /** Runs in the write of the read, just before and just after it changes
   * her data: until the first one, every change was hers. */
  around?: {
    readonly before: (db: Connection) => Effect.Effect<void, SyncError, Around>
    readonly after: (db: Connection) => Effect.Effect<void, SyncError, Around>
  },
) {
  const { id } = service
  const { slug } = person
  // Of a new connection, whether it is the account of the one before. An
  // expired grant ends a connection, and not what the Finder wrote there.
  const fresh = previous.syncedAt === null
  const saved = yield* readLimits(slug, id)
  // What was held back from the last one says nothing of this one.
  const kept = saved && fresh ? without(saved, 'withheld') : saved
  const read = yield* service.read(
    slug,
    previous.cursor,
    lease,
    yield* knownThere(slug, service),
  )
  if (read === null || read === ACCESS_REVOKED) return read
  const who = fresh ? yield* accountOf(service, slug, lease) : null
  if (who === ACCESS_REVOKED) return who
  const same = who !== null && kept?.account === who
  // Another account has lost nothing of what the one before had.
  const other =
    who !== null && kept?.account !== undefined && kept.account !== who
  const stayed = kept?.left || other
  // Reconnected in the middle of an undo.
  if (same && !(yield* settleStep(slug, { service, lease, previous })))
    return null
  // Her whole account is tens of thousands of things: between the steps the
  // rest of the server gets its turn.
  yield* Effect.yieldNow
  const { placed, waiting, left, had } = yield* hadOn(person, id, stayed)
  yield* Effect.yieldNow
  const placedRead = service.episodeIds ? yield* numbered(read) : read
  yield* Effect.yieldNow
  const sent = stayed ? undefined : yield* sentThere(person, service, read, had)
  yield* Effect.yieldNow
  const weighed = yield* weigh(
    service,
    person,
    placedRead,
    had,
    {
      ...limitsOf(
        other ? null : kept,
        same ? { syncedAt: triedAt } : previous,
        triedAt,
      ),
      ...(who !== null && { account: who }),
      // She may come back to that one within its hour.
      ...(kept?.lastPlay !== undefined && { lastPlay: kept.lastPlay }),
      ...(kept?.unrecordedAt !== undefined && {
        unrecordedAt: kept.unrecordedAt,
      }),
      ...(service.plays && unrecorded(saved, triedAt)),
    },
    sent,
  )
  yield* Effect.yieldNow
  if (weighed.stop) {
    const { stop } = weighed
    yield* Effect.logWarning(
      `connected service ${id}: stopped, ${stop.stop.titles} of ${stop.stop.of} titles gone at once`,
    )
    const saved = yield* saveWith(
      slug,
      { service, lease },
      { ...previous, triedAt, failure: null },
      oneWrite({ author, message: `stop ${id} ${slug}` }, () =>
        writeLimits(slug, id, stop),
      ),
    )
    return saved && ({ stopped: true } as const)
  }
  const { entries, gone, fresh: givenBack, limits } = weighed
  const came = new Set(entries.map(({ key }) => key))
  const again = [...left.keys()]
    .filter((key) => !came.has(key) && !gone.has(key))
    .flatMap((key) => had.get(key) ?? [])
  const asked = [...entries, ...again]
  const matches = yield* matchEntries(asked, author)
  // Losing a mapping is not losing a watch. Keep the previous good list
  // until the catalog can place it again, without advancing its cursor.
  if (
    asked.some(({ key }, i) => {
      const before = placed.get(key)
      const match = matches[i]!
      return (
        before &&
        match.kind === 'kept' &&
        (match.placed === null ||
          match.placed.title !== before.title ||
          match.left?.watched.some((watch) =>
            before.watched.some((old) => sameWatch(old, watch)),
          ))
      )
    })
  )
    return yield* new SourceFailure({
      reason: 'mapping changed',
      transient: false,
    })
  // One placed before that turns out to be adult is told no more, and that is
  // no removal of hers: what was known of it stays.
  const hidden = new Set(
    asked.flatMap(({ key }, i) =>
      matches[i]!.kind === 'adult' && placed.has(key) ? [key] : [],
    ),
  )
  const withheld = hidden.size
    ? placedRead.changes.flatMap(({ title }, i) =>
        hidden.has(keyOf(service, title) ?? '')
          ? [title, read.changes[i]!.title].flatMap(({ ids }) =>
              Object.entries(ids).map(([base, id]) => `${base}:${id}`),
            )
          : [],
      )
    : []
  const placing = asked.flatMap((entry, i): Placing[] => {
    const match = matches[i]!
    if (hidden.has(entry.key)) return []
    // Still with no place, and nothing new of it.
    const same =
      match.kind === 'kept' &&
      !came.has(entry.key) &&
      match.left?.watched.length ===
        left.get(entry.key)?.entry.watched.length &&
      (match.placed === null) === (placed.get(entry.key) === undefined)
    return same ? [] : [{ entry, match }]
  })
  const mapped = givenBack.length
    ? yield* mappedOf([...placed.values(), ...placing.flatMap(placedOf)])
    : new Map<string, never>()
  // No requests or identity lookups under the grant's write lock.
  const syncedAt = yield* Clock.currentTimeMillis
  const record = { cursor: read.cursor, syncedAt, failure: null, triedAt }
  const changed = placing.length > 0 || gone.size > 0 || givenBack.length > 0
  const nothingNew = {
    titles: placed.size,
    episodes: 0,
    unmatched: waiting.length,
  }
  const data =
    changed || JSON.stringify(saved) !== JSON.stringify(limits)
      ? oneWrite({ author, message: `sync ${id} ${slug}` }, (db) =>
          Effect.gen(function* () {
            yield* writeLimits(slug, id, limits)
            // A new connection: what went out by another is not its own.
            if (fresh && !same) {
              yield* dropUndo(slug, id)
              yield* dropHeld(slug, id)
            }
            if (other) yield* forgetAgreement(slug, id)
            // What stayed of the account before is of none by now.
            const agreed = yield* agreements(slug)
            const stay = stayed
              ? (list: readonly PlacedEntry[]) =>
                  staying(db, list, placing.flatMap(placedOf), agreed)
              : undefined
            if (stay && !changed)
              yield* writeServiceList(
                slug,
                id,
                stay(yield* readServiceList(slug, id)),
              )
            if (!changed) return nothingNew
            yield* around?.before(db) ?? Effect.void
            // As she is now: she goes on using the Finder while a long list
            // comes.
            const current = yield* resolvePerson(slug)
            const brought = yield* bringEntries(
              db,
              current,
              id,
              'account',
              placing,
              gone,
              { stay },
            )
            if (givenBack.length > 0)
              yield* giveBack(
                db,
                current,
                id,
                (yield* readServiceList(slug, id)).filter(
                  ({ via }) => via === 'account',
                ),
                givenBack,
                mapped,
              )
            yield* around?.after(db) ?? Effect.void
            return brought
          }),
        )
      : null
  const done = yield* saveWith(slug, { service, lease }, record, data)
  return done && { brought: done.value ?? nothingNew, placed, withheld }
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
          yield* settleLeft(slug, service, lease)
          // The account may have changed since the preliminary rate check.
          const before = lease ? yield* previous(lease) : initial
          if (!before) return { status: 'not_connected' }
          const refreshed = syncDelay(before, now, input.asked ?? false)
          if (refreshed) return refreshed
          if (input.incrementalOnly && !before.cursor)
            return { status: 'recent' }
          // Its own removals there are no edits of hers (`service-undo.ts`).
          const undo = yield* readRecord(slug, service.id)
          const isOver = undo !== null && now >= undo.until
          if (
            before.syncedAt !== null &&
            ((!isOver && undoIsDue(undo, now)) || undo?.step !== undefined)
          )
            return { status: 'undoing' }
          const failed = (failure: string, waitUntil: number | null = null) => {
            const record = {
              ...before,
              triedAt: now,
              failure,
              waitUntil,
            }
            return saveWith(slug, { service, lease }, record, null)
          }
          const done = yield* readAndBring(
            { ...service, read },
            person,
            before,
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
          if ('stopped' in done) return { status: 'stopped' }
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
  const read = new Set<string>()
  for (const { id, name } of services)
    for (const attendee of attendees) {
      const person = yield* Effect.option(resolvePerson(attendee))
      if (Option.isNone(person)) continue
      const { slug } = person.value
      read.add(slug)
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
      if (status === 'stopped')
        warnings.push(
          `Muitos títulos sumiram do ${name} de ${person.value.name} de uma vez. Nada foi apagado aqui, e a leitura espera a resposta na página do ${name}.`,
        )
      if (status === 'revoked')
        warnings.push(
          `O ${name} de ${person.value.name} recusou a conexão; conecte o ${name} de novo para voltar a ler a lista.`,
        )
    }
  // What came in goes on to her other services, after the Sessão opens.
  if (read.size > 0) (yield* ServiceWake)?.([...read], 'session')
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
  /** The Título, when that much is known: only its Episódios have no place. */
  readonly title: string | null
  /** Whether the connection brought it, or a file of the site. */
  readonly via: Via
  /** How many Episódios of it wait; 0 when it is the whole title. */
  readonly episodes: number
  /** She took it off the list (`dismissWaiting`). */
  readonly dismissed: boolean
}

export interface ServiceSummary {
  /** Whether a child's profile, which connects nothing. */
  readonly child: boolean
  /** Whether the Finder reads it, or only sends to it: the screen says so.
   * False too for one with no connection here, only its file. */
  readonly reads: boolean
  /** Titles of the connection in her data. */
  readonly titles: number
  /** Notas of the service that did not come in, for hers in the Finder. */
  readonly own: number
  readonly waiting: readonly WaitingTitle[]
  /** The sync of it stopped: `titles` of the `of` she had there are gone at
   * once, and it waits for her answer (`answerServiceStop`). */
  readonly stopped: {
    readonly id: string
    readonly at: number
    readonly titles: number
    readonly of: number
  } | null
  /** Episódios she took out here that the service still counts, since it can
   * only take out the last ones. */
  readonly counted: number
  /** What the Finder wrote there and she may still take back
   * (`undoServiceSends`). */
  readonly undo: {
    readonly until: number
    readonly changes: number
    /** Whether it sees what she changed there since: not where it only
     * writes, and the screen says so before she undoes. */
    readonly checks: boolean
    readonly running: boolean
    /** What the last undo left there. */
    readonly stayed: number
  } | null
  /** Of a service sent to entry by entry; null of the others. */
  readonly sends: EntrySends | null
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
  const stop = (yield* readLimits(person.slug, input.service))?.stop
  return {
    stopped: stop
      ? { id: stop.id, at: stop.at, titles: stop.titles, of: stop.of }
      : null,
    counted: service?.counts
      ? [...(yield* agreements(person.slug)).values()].filter(
          (row) =>
            row.kind === 'episode' &&
            row.field === 'watched' &&
            row.value === null &&
            row.observed[service.id] === 'watched' &&
            // One that waits to be sent may still leave.
            row.counted?.[service.id] &&
            // An undo put it back there, as she asked.
            !isHeld(row, service.id),
        ).length
      : 0,
    undo: yield* undoOf(person.slug, input.service),
    sends: service?.entries ? yield* sendsOf(person.slug) : null,
    child: yield* childNow(person),
    reads: service !== undefined && service.read !== null,
    titles: list.filter(({ via }) => via === 'account').length,
    own:
      list.length === 0
        ? 0
        : yield* (yield* Sqlite).read((db) =>
            Effect.map(
              finderRatings(db, person.slug),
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
      .map(({ entry, reason, title, dismissed }): WaitingTitle => {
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
          title,
          via,
          episodes: placed.has(`${via} ${key}`) ? entry.watched.length : 0,
          dismissed: dismissed === reason,
        }
      }),
  } satisfies ServiceSummary
})

/** Takes a title with no place off her screen, for as long as it waits for the
 * same reason. It still goes through every read. */
export const dismissWaiting = Effect.fnUntraced(function* (input: {
  readonly person: string
  readonly service: ServiceId
  readonly key: string
}) {
  yield* ownSignIn
  const { slug } = yield* resolvePerson(input.person)
  const { service, key } = input
  return yield* (yield* DataStore).transaction(
    { author: ENGINE_AUTHOR, message: `dismiss ${service} ${slug}` },
    () =>
      Effect.gen(function* () {
        const waiting = yield* readUnmatched(slug)
        const is = (one: Unmatched) =>
          one.service === service &&
          one.entry.key === key &&
          one.dismissed !== one.reason
        const dismissed = waiting.filter(is).length
        if (dismissed > 0)
          yield* writeUnmatched(
            slug,
            waiting.map((one) =>
              is(one) ? { ...one, dismissed: one.reason } : one,
            ),
          )
        return { dismissed }
      }),
  )
})

/** Takes out what came only from her connection to the service: its list, the Fatos made of it, the Episódios with it as their
 * Fonte and the Pausados it set. What a file, another service or she also has stays, and so does all of the Trakt's. The app drops the access before it
 * calls this, so a sync under way brings nothing after. */
export const forgetService = Effect.fnUntraced(function* (input: {
  readonly person: string
  readonly service: ServiceId
  readonly author?: Author
}) {
  yield* ownSignIn
  const person = yield* resolvePerson(input.person)
  const { service } = input
  const store = yield* DataStore
  return yield* store.transaction(
    {
      author: input.author ?? ENGINE_AUTHOR,
      message: `disconnect ${service} ${person.slug}`,
    },
    (db) =>
      Effect.gen(function* () {
        const agreed = yield* agreements(person.slug)
        yield* forgetAgreement(person.slug, service)
        yield* dropUndo(person.slug, service)
        if (service === 'myanimelist') yield* forgetSends(person.slug)
        yield* dropMark(person.slug, service)
        if (service === 'trakt') {
          const since = yield* Clock.currentTimeMillis
          const lastPlay = yield* forgetPlays(person.slug, service)
          const kept = yield* readLimits(person.slug, service)
          const { unrecordedAt } = { ...kept, ...unrecorded(kept, since) }
          yield* writeLimits(person.slug, service, {
            since,
            left: true,
            ...(lastPlay !== null && { lastPlay }),
            ...(unrecordedAt !== undefined && { unrecordedAt }),
          })
          return { titles: 0 }
        }
        yield* dropLimits(person.slug, service)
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
        if (gone.size > 0) {
          const marks = yield* readShowStates(person.slug)
          yield* keepingSent(
            db,
            person,
            bringEntries(db, person, service, 'account', [], gone, { agreed }),
          )
          // A state that leaves with the service is no removal of hers: it
          // stays wherever else it is. One that a file still says goes to no
          // account where she undid it.
          const left = new Set(
            (yield* readShowStates(person.slug)).map(({ show }) => show),
          )
          const ledger = yield* agreements(person.slug)
          for (const { show } of marks) {
            const place = 'state ' + db.releases().shown(show)
            const row = agreed.get(place)
            if (!left.has(show)) ledger.delete(place)
            else if (!ledger.has(place) && row?.held) {
              const { observed, dates = {}, held, sent, awaiting } = row
              ledger.set(place, {
                ...row,
                ...(sent && { sent: without(sent, service) }),
                ...(awaiting && { awaiting: without(awaiting, service) }),
                origin: 'finder',
                observed: without(observed, service),
                dates: without(dates, service),
                held: without(held, service),
              })
            }
          }
          if (marks.length > 0) yield* keep(person.slug, ledger)
        }
        return { titles: gone.size }
      }),
  )
})
