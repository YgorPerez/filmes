import {
  outsideEntriesOf,
  type OutsideEntry,
} from '../catalog/anime-entries.ts'
import { isAnimeSql } from '../catalog/title-kind.ts'
import { Clock, Effect, Exit } from 'effect'
import type { GitError } from '../data/git.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { readHistory, saveHistory } from '../episodes/facts.ts'
import { readShowStates, writeShowStates } from '../episodes/show-states.ts'
import { seenId } from '../people/facts.ts'
import { savePersonAndSync } from '../people/actions.ts'
import {
  childAgeOn,
  finderSource,
  items,
  replaceItem,
  removeItem,
  type Person,
  type Seen,
} from '../people/Person.ts'
import { ownSignIn, Run } from '../runtime/Run.ts'
import { resolvePerson } from '../people/people.ts'
import {
  ACCESS_REVOKED,
  LiveServices,
  type LiveService,
  type SyncRecord,
  type ServiceChange,
  type ServiceTitle,
} from '../sources/connected-service.ts'
import { SERVICE_NAMES, type ServiceId } from '../sources/service-ids.ts'
import type { SqliteError, Connection } from '../sqlite/Sqlite.ts'
import { text, numOrNull } from '../sqlite/row.ts'
import {
  agreements,
  awaitingRead,
  coverage,
  compare,
  keep,
  key,
  LEASE_MS,
  observing,
  sending,
  settled,
  type Ledger,
  type Observation,
  type Snapshot,
} from './service-agreement.ts'
import {
  type PlacedEntry,
  byTitle,
  dayOf,
  latest,
  readServiceList,
  showFacts,
  showStanding,
} from './service-list.ts'
import {
  failureKind,
  logServiceFailure,
  type SourceFailure,
} from '../sources/Source.ts'
import {
  SYNC_EVERY_MS,
  lastWatched,
  syncDelay,
  promised,
  NOTHING,
  readAndBring,
  reloadFacts,
} from './service-sync.ts'

type PriorScore = { service: ServiceId; rating: number }

// A service has one watch and one rating per title. Earlier diary
// entries are independent, and the newest watch can be unrated.
function currentSeen(db: Connection, seen: readonly Seen[]) {
  const { shown } = db.releases()
  const watched = new Map<string, Seen>()
  const rated = new Map<string, Seen>()
  for (const line of seen) {
    if (line.private || line.pairwise) continue
    const id = shown(line.target)
    const watch = watched.get(id)
    if (!watch || (line.watched ?? '') >= (watch.watched ?? ''))
      watched.set(id, line)
    if (line.rating === null) continue
    const score = rated.get(id)
    const date = line.edited ?? line.date
    const previous = score?.edited ?? score?.date
    if (
      !previous ||
      date > previous ||
      (date === previous && (line.watched ?? '') >= (score?.watched ?? ''))
    )
      rated.set(id, line)
  }
  return { watched, rated }
}

const local = Effect.fnUntraced(function* (
  db: Connection,
  person: Person,
  ownOnly = false,
  overrides?: Map<string, PriorScore>,
) {
  const { shown, shownEpisode } = db.releases()
  const result: Snapshot = new Map()
  const add = (item: Observation) => result.set(key(item), item)
  const ratedAt = (source: string, target: string, day: string | null) => {
    const at =
      source === finderSource ? person.playbackRatings?.get(target) : undefined
    return at === undefined ? day : new Date(at).toISOString()
  }
  const seen = yield* items(person, 'seen')
  const current = currentSeen(db, seen)
  const ids = [
    ...seen.map((line) => shown(line.target)),
    ...person.watchlist.map((line) => shown(line.film)),
  ]
  const rows = yield* db.all(
    'SELECT id,kind FROM filmes WHERE id IN (SELECT value FROM json_each(?))',
    JSON.stringify(ids),
  )
  const kinds = new Map(
    rows.map((row) => [
      text(row, 'id'),
      text(row, 'kind') === 'show' ? ('show' as const) : ('film' as const),
    ]),
  )
  for (const line of seen) {
    const id = shown(line.target)
    const kind = kinds.get(id)
    if (!kind || line.private || line.pairwise) continue
    if (kind === 'film' && current.watched.get(id) === line)
      add({
        id,
        kind,
        field: 'watched',
        value: 'watched',
        at: line.watched ?? null,
      })
    if (line.rating !== null && current.rated.get(id) === line)
      add({
        id,
        kind,
        field: 'rated',
        value: Math.round(line.rating * 2),
        at: ratedAt(
          line.source,
          line.target + ':' + line.watched,
          line.edited ?? line.date,
        ),
      })
  }
  for (const line of person.watchlist) {
    const id = shown(line.film)
    const kind = kinds.get(id)
    if (kind) add({ id, kind, field: 'state', value: 'planned', at: line.date })
  }
  for (const line of yield* readHistory(person.slug)) {
    const remoteWatch = Object.values(SERVICE_NAMES).some((name) =>
      line.source.startsWith(name + ' de '),
    )
    const id = shownEpisode(line.episode)
    if (line.replacedRating) overrides?.set('rated ' + id, line.replacedRating)
    const at = line.undated ? null : line.date
    if (!line.ratingOnly && (!ownOnly || !remoteWatch))
      add({ id, kind: 'episode', field: 'watched', value: 'watched', at })
    if (
      line.rating !== null &&
      (!ownOnly || !line.ratingService || line.ratingService === 'finder')
    )
      add({
        id,
        kind: 'episode',
        field: 'rated',
        value: Math.round(line.rating),
        at: ratedAt(
          line.source,
          line.episode,
          line.ratedOn ?? (remoteWatch ? null : at),
        ),
      })
  }
  for (const mark of yield* readShowStates(person.slug))
    if (!ownOnly || !mark.source)
      add({
        id: shown(mark.show),
        kind: 'show',
        field: 'state',
        value: mark.state,
        at: new Date(mark.at).toISOString(),
      })
  return result
})

function episodeFacts(
  entry: PlacedEntry,
  shownEpisode: (episode: string) => string,
  add: (item: Observation) => void,
) {
  for (const watch of entry.watched) {
    const { episodes, rating, ratedAt, ratingOnly } = watch
    for (const episode of episodes ?? []) {
      if (rating !== undefined)
        add({
          id: shownEpisode(episode),
          kind: 'episode',
          field: 'rated',
          value: rating,
          at: ratedAt ?? null,
        })
      if (ratingOnly) continue
      add({
        id: shownEpisode(episode),
        kind: 'episode',
        field: 'watched',
        value: 'watched',
        at: lastWatched(watch),
      })
    }
  }
}

const snapshot = Effect.fnUntraced(function* (
  db: Connection,
  slug: string,
  service: ServiceId,
  mapped: Map<string, readonly OutsideEntry[]>,
) {
  const { shownEpisode } = db.releases()
  const result: Snapshot = new Map()
  const add = (item: Observation) => result.set(key(item), item)
  const accounts = (yield* readServiceList(slug, service)).filter(
    (entry) => entry.via === 'account',
  )
  for (const [id, group] of byTitle(db, accounts)) {
    // The title-level result is what the Finder itself displays. Sites that
    // split a show receive each entry under its own mapped number below.
    const parts = group.toSorted((a, b) => a.key.localeCompare(b.key))
    const split =
      (mapped.get(id)?.length ?? 0) > 1 &&
      parts.some((entry) => entry.as === 'show' && entry.anime)
    if (split) {
      const rated = parts.filter((entry) => entry.rating !== undefined)
      const score = showFacts(id, parts, false).find(
        (fact) => fact.table === 'notas',
      )?.rating
      if (score !== undefined)
        add({
          id,
          kind: 'show',
          field: 'rated',
          value: Math.round(score * 2),
          at: latest(rated.map((entry) => entry.ratedAt ?? entry.stateAt)),
        })
      const standing = showStanding(parts)
      const watching = parts.filter((entry) => entry.state === 'watching')
      const completed = parts.filter((entry) => entry.state === 'completed')
      if (standing)
        add({
          id,
          kind: 'show',
          field: 'state',
          value: standing.state,
          at: standing.at,
        })
      else if (watching.length || completed.length)
        add({
          id,
          kind: 'show',
          field: 'state',
          value: watching.length ? 'watching' : 'completed',
          at: latest(
            (watching.length ? watching : completed).map(
              (entry) => entry.stateAt,
            ),
          ),
        })
    }
    for (const entry of parts) {
      const kind = entry.as
      const outside = mapped
        .get(id)
        ?.filter((candidate) =>
          candidate.sites.some(
            (site) => site.site + ':' + site.id === entry.key,
          ),
        )
      const part =
        split && outside?.length === 1 ? partKey(outside[0]!) : undefined
      if ((!split || part) && entry.rating !== undefined)
        add({
          id,
          kind,
          field: 'rated',
          ...(part && { part }),
          value: entry.rating,
          at: entry.ratedAt ?? null,
        })
      if ((!split || part) && entry.state !== undefined)
        add({
          id,
          kind,
          field: 'state',
          ...(part && { part }),
          value: entry.state,
          at: entry.stateAt ?? null,
        })
      if (kind === 'film')
        for (const watch of entry.watched)
          add({
            id,
            kind,
            field: 'watched',
            value: 'watched',
            at: lastWatched(watch),
          })
      episodeFacts(entry, shownEpisode, add)
    }
  }
  return result
})

// An entry has different numbers on different sites. The same map row
// supplies both its stable identity for comparison and the recipient ID.
const partKey = (entry: OutsideEntry) =>
  entry.sites.map((site) => site.site + ':' + site.id).toSorted()[0]

// One lookup per show. Never turn a partial or one-to-many match into
// a watch of a whole outside episode.
const target = Effect.fnUntraced(function* (
  service: LiveService,
  row: Observation,
  places: Map<string, ServiceTitle>,
  mapped: Map<string, readonly OutsideEntry[]>,
  anime: Set<string>,
) {
  const { kind, id } = row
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

const positions = Effect.fnUntraced(function* (db: Connection, ledger: Ledger) {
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
  return { places: result, anime }
})

function changeOf(
  { field, value, at }: Observation,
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
    return { change: 'rated', title, rating: value, at }
  return value === 'watched'
    ? { change: 'watched', title, at }
    : { change: 'state', title, state: value, at }
}

// A rating changes the fact ID. Use the unrated form to keep the same
// diary target across removal and rerating, even after a reload.
const diaryTarget = (slug: string, line: Seen) =>
  seenId(slug, { ...line, rating: null }) + ':' + (line.watched ?? '')

// An offline service may still have the old value in its last read. Once
// a removal wins it must not keep the episode in the Finder until that service answers.
const applyLocal = Effect.fnUntraced(function* (
  db: Connection,
  person: Person,
  ledger: Ledger,
  removed: ReadonlySet<string>,
) {
  const { shown, shownEpisode } = db.releases()
  const history = yield* readHistory(person.slug)
  const next = history.flatMap((line) => {
    const id = shownEpisode(line.episode)
    const watch = ledger.get('watched ' + id)
    const score = ledger.get('rated ' + id)
    const rated = score?.value
    const rating =
      typeof rated === 'number' || rated === null ? rated : line.rating
    const ratingService =
      rating === line.rating ? line.ratingService : score?.origin
    // A watch and a rating share a history line, but are removed independently.
    if (watch?.value === null || (line.ratingOnly && watch === undefined)) {
      if (rating === null) return []
      if (!line.ratingOnly)
        return [
          { ...line, rating, ratingService, undated: true, ratingOnly: true },
        ]
    }
    // The rating may belong to the Finder even when the restored watch came from elsewhere.
    if (
      line.undated &&
      watch?.value === 'watched' &&
      watch.origin !== 'finder' &&
      (line.ratingOnly || watch.at)
    )
      return [
        {
          ...line,
          rating,
          ratingService,
          date: dayOf(watch.at) ?? line.date,
          undated: watch.at === null,
          ratingOnly: false,
        },
      ]
    return line.rating === rating
      ? [line]
      : [{ ...line, rating, ratingService }]
  })
  if (
    next.length !== history.length ||
    next.some((line, i) => line !== history[i])
  )
    yield* saveHistory(db, person.slug, next)
  let updated = person
  const watchlist = updated.watchlist.filter((line) => {
    const state = ledger.get('state ' + shown(line.film))
    return !state || state.value === 'planned'
  })
  if (watchlist.length !== updated.watchlist.length)
    updated = { ...updated, watchlist }
  const seen = yield* items(person, 'seen')
  const current = currentSeen(db, seen)
  for (const line of seen) {
    if (line.private || line.pairwise) continue
    const id = shown(line.target)
    const rating = ledger.get('rated ' + id)
    if (
      current.watched.get(id) === line &&
      !removed.has('watched ' + id) &&
      ledger.get('watched ' + id)?.value === null &&
      !line.text &&
      !line.entry &&
      !line.rating
    ) {
      updated = yield* removeItem(updated, 'seen', line)
    } else if (
      rating &&
      rating.origin !== 'finder' &&
      (rating.diaryTarget
        ? rating.diaryTarget === diaryTarget(person.slug, line)
        : current.rated.get(id) === line) &&
      (rating.value !== null || !removed.has('rated ' + id))
    ) {
      const value = typeof rating.value === 'number' ? rating.value / 2 : null
      if (value === null)
        ledger.set('rated ' + id, {
          ...rating,
          diaryTarget: diaryTarget(person.slug, line),
        })
      if (line.rating !== value)
        updated = yield* replaceItem(updated, 'seen', line, {
          ...line,
          rating: value,
        })
    }
  }
  if (updated !== person) yield* savePersonAndSync(db, updated)
  return updated
})

const applyStates = Effect.fnUntraced(function* (slug: string, ledger: Ledger) {
  const previous = yield* readShowStates(slug)
  const marks = new Map(previous.map((mark) => [mark.show, mark]))
  for (const {
    id,
    kind,
    field,
    value,
    instant,
    origin,
    part,
  } of ledger.values()) {
    if (part) continue
    if (kind !== 'show' || field !== 'state' || origin === 'finder') continue
    if (value === 'paused' || value === 'left')
      marks.set(id, {
        show: id,
        state: value,
        date: dayOf(new Date(instant).toISOString())!,
        at: instant,
        source: origin,
      })
    else marks.delete(id)
  }
  const next = [...marks.values()]
  if (JSON.stringify(previous) !== JSON.stringify(next))
    yield* writeShowStates(slug, next)
})

interface Account {
  readonly service: LiveService
  readonly lease: string | undefined
  readonly previous: SyncRecord
}
const claim = Effect.fnUntraced(function* (
  slug: string,
  service: LiveService,
  now: number,
  asked: boolean,
) {
  const { connected, lastSync, startSync, endSync } = service.connection
  if (!(yield* promised(connected && (() => connected(slug)), true)))
    return null
  const previous =
    (yield* promised(lastSync && (() => lastSync(slug)), null)) ?? NOTHING
  if (syncDelay(previous, now, asked)) return null
  const lease = yield* Effect.acquireRelease(
    promised(
      startSync &&
        (() =>
          startSync(slug, LEASE_MS, asked ? undefined : now - SYNC_EVERY_MS)),
      undefined,
    ),
    (token) =>
      token && endSync
        ? promised(() => endSync(slug, token), undefined).pipe(
            Effect.catch((failure) =>
              logServiceFailure(service.id, 'send', failure),
            ),
          )
        : Effect.void,
  )
  if (lease === null) return 'busy' as const
  const current =
    lease && lastSync
      ? yield* promised(() => lastSync(slug, lease), null)
      : previous
  if (!current || syncDelay(current, now, asked)) return null
  return { service, lease, previous: current }
})

const saveResult = Effect.fnUntraced(function* (
  slug: string,
  { service, lease }: Account,
  record: SyncRecord,
  apply: Effect.Effect<void, EngineError | GitError | SqliteError, DataStore>,
) {
  const { stageSync, keepSync } = service.connection
  if (lease && stageSync)
    return yield* Effect.acquireUseRelease(
      promised(() => stageSync(slug, lease, record), null),
      (finish) => (finish ? Effect.as(apply, true) : Effect.succeed(false)),
      (finish, exit) => Effect.sync(() => finish?.(Exit.isSuccess(exit))),
    )
  yield* apply
  yield* promised(keepSync && (() => keepSync(slug, record)), undefined)
  return true
})

const failed = Effect.fnUntraced(function* (
  slug: string,
  account: Account,
  doing: 'send' | 'read',
  failure: SourceFailure,
) {
  const { service, previous } = account
  yield* logServiceFailure(service.id, doing, failure)
  const triedAt = yield* Clock.currentTimeMillis
  const waitUntil = failure.retryAfter
    ? triedAt + failure.retryAfter * 1000
    : null
  yield* saveResult(
    slug,
    account,
    { ...previous, triedAt, waitUntil, failure: failureKind(failure) },
    Effect.void,
  )
  return null
})

interface SyncServicesInput {
  readonly person: string
  readonly asked?: boolean
}

const transfer = Effect.fnUntraced(function* (input: SyncServicesInput) {
  yield* ownSignIn
  const person = yield* resolvePerson(input.person)
  const { slug } = person
  if (childAgeOn(person.birthYear, (yield* Run).today) !== null) return
  const store = yield* DataStore
  const commit = { author: ENGINE_AUTHOR, message: 'sync services ' + slug }
  const accounts: Account[] = []
  const now = yield* Clock.currentTimeMillis
  for (const service of yield* LiveServices) {
    const held = yield* claim(slug, service, now, input.asked ?? false).pipe(
      Effect.catch((failure) =>
        Effect.as(logServiceFailure(service.id, 'read', failure), null),
      ),
    )
    if (held === 'busy') return
    if (held) accounts.push(held)
  }
  if (accounts.length === 0) return
  const overrides = new Map<string, PriorScore>()
  // Capture Finder observations together with the agreement they describe.
  const [before, ownBefore, baseline] = yield* store.transaction(commit, (db) =>
    Effect.gen(function* () {
      const initial = yield* resolvePerson(slug)
      return [
        yield* local(db, initial, false, overrides),
        yield* local(db, initial, true),
        yield* agreements(slug),
      ] as const
    }),
  )
  const prior: [ServiceId, PlacedEntry][] = []
  const ready: Account[] = []
  const covered = new Map<ServiceId, ReturnType<typeof coverage>>()
  for (const account of accounts) {
    const { service, lease, previous } = account
    const { read } = service
    if (!read) {
      ready.push(account)
      continue
    }
    const done = yield* readAndBring(
      {
        ...service,
        read: (...args) =>
          read(...args).pipe(
            Effect.tap((result) =>
              Effect.sync(() => {
                if (result && result !== ACCESS_REVOKED)
                  covered.set(service.id, coverage(service, result))
              }),
            ),
          ),
      },
      person,
      previous.cursor,
      commit.author,
      lease,
      now,
    ).pipe(
      Effect.catchTag('SourceFailure', (failure) =>
        failed(slug, account, 'read', failure),
      ),
    )
    if (done === null || done === ACCESS_REVOKED) continue
    const { lastSync } = service.connection
    const record = yield* promised(
      lastSync && (() => lastSync(slug, lease)),
      null,
    ).pipe(
      Effect.catch((failure) =>
        Effect.as(logServiceFailure(service.id, 'read', failure), null),
      ),
    )
    if (record || !lastSync) {
      ready.push({ ...account, previous: record ?? previous })
      for (const entry of done.placed.values()) prior.push([service.id, entry])
    }
  }
  if (!ready.length) return
  // A reconnection revokes the old lease. Never reconcile a stale snapshot
  // into the replacement grant, or export it to another account.
  const stillHeld = Effect.fnUntraced(function* () {
    for (const { service, lease } of ready) {
      const { lastSync } = service.connection
      if (
        lease &&
        lastSync &&
        !(yield* promised(() => lastSync(slug, lease), null))
      )
        return false
    }
    return true
  })
  if (!(yield* stillHeld())) return
  const mapped = new Map<string, readonly OutsideEntry[]>()
  for (const { service } of ready) {
    if (!service.read) continue
    for (const entry of yield* readServiceList(slug, service.id)) {
      if (
        entry.via === 'account' &&
        entry.anime &&
        entry.as === 'show' &&
        !mapped.has(entry.title)
      )
        mapped.set(entry.title, yield* outsideEntriesOf(entry.title))
    }
  }
  const planned = yield* store.transaction(commit, (db) =>
    Effect.gen(function* () {
      const current = yield* resolvePerson(slug)
      if (childAgeOn(current.birthYear, (yield* Run).today) !== null)
        return null
      const ledger = yield* agreements(slug)
      // A different account may have reconciled during the network read.
      // An older local snapshot would turn its additions into deletions
      // (or resurrect removals). Refresh only those changed observations.
      let refreshed: Snapshot | undefined
      for (const [place, row] of ledger) {
        if (baseline.get(place)?.observed.finder === row.observed.finder)
          continue
        refreshed ??= yield* local(db, current)
        const item = refreshed.get(place)
        if (item) before.set(place, item)
        else before.delete(place)
        ownBefore.delete(place)
      }
      // An individual read can populate history before the first agreement.
      // The previous account list identifies mirrors, even if this read removed
      // them. A Finder edit or a file from the same service is independent.
      const { shownEpisode } = db.releases()
      const skipMirror = (item: Observation) => {
        const place = key(item)
        if (
          !ledger.has(place) &&
          !ownBefore.has(place) &&
          before.get(place)?.value === item.value
        )
          before.delete(place)
      }
      const snapshots = new Map<ServiceId, Snapshot>()
      for (const { service } of ready)
        if (service.read)
          snapshots.set(
            service.id,
            yield* snapshot(db, slug, service.id, mapped),
          )
      // Only an unchanged account score is already known to the Finder
      // mark that replaced it. Its absence on the first combined read is
      // not a deletion of the unsent mark. Compare new scores by date.
      const known = new Map<string, PriorScore>()
      for (const [service, entry] of prior)
        episodeFacts(entry, shownEpisode, (item) => {
          skipMirror(item)
          const place = key(item)
          const saved = overrides.get(place)
          const latestScore = snapshots.get(service)?.get(place)
          if (
            saved?.service === service &&
            saved.rating === item.value &&
            ownBefore.has(place) &&
            !ledger.has(place) &&
            latestScore?.value === item.value &&
            latestScore.at === item.at
          )
            known.set(place, saved)
        })
      const removed = new Set<string>()
      for (const [place, row] of ledger)
        if (row.value === null) removed.add(place)
      compare(ledger, 'finder', new Map(before), now)
      for (const [place, { service, rating }] of known) {
        const row = ledger.get(place)
        if (row)
          ledger.set(place, {
            ...row,
            observed: { ...row.observed, [service]: rating },
          })
      }
      // Re-read her edits under the data write lock. A service may have
      // answered after she rated or finished another title.
      const during = yield* local(db, current, true)
      const latest = new Map(before)
      for (const [place, item] of during) latest.set(place, item)
      for (const place of ownBefore.keys())
        if (!during.has(place)) latest.delete(place)
      compare(ledger, 'finder', latest, yield* Clock.currentTimeMillis, {
        duringRead: true,
      })
      for (const [id, entries] of snapshots)
        compare(ledger, id, entries, now, { covered: covered.get(id) })
      const updated = yield* applyLocal(db, current, ledger, removed)
      yield* applyStates(slug, ledger)
      const after = yield* local(db, updated)
      for (const [place, row] of ledger)
        ledger.set(place, {
          ...row,
          observed: {
            ...row.observed,
            finder: after.get(place)?.value ?? null,
          },
        })
      yield* keep(slug, ledger)
      for (const { service } of ready)
        if (service.read) yield* reloadFacts(db, updated, service.id)
      return { ledger, ...(yield* positions(db, ledger)) }
    }),
  )
  if (!planned) return
  const { ledger, places, anime } = planned
  for (const account of ready) {
    const { service, lease, previous } = account
    const { id } = service
    const first = !service.read && previous.syncedAt === null
    const changes = new Map<ServiceChange, string>()
    for (const [place, row] of ledger) {
      if (!service.read && (first || !row.pending)) continue
      // An unsettled attempt may have replaced the last value read.
      if (!row.sent?.[id] && (row.observed[id] ?? null) === row.value) continue
      const title = yield* target(service, row, places, mapped, anime)
      if (title) changes.set(changeOf(row, title), place)
    }
    if (!(yield* stillHeld())) return
    const known = new Map(
      (service.read && changes.size ? yield* readServiceList(slug, id) : [])
        .filter((entry) => entry.via === 'account' && !entry.anime)
        .map((entry) => [entry.title, entry.ids]),
    )
    const idsOf = (title: ServiceTitle) => known.get(title.ids.imdb ?? '') ?? {}
    // The answer can be lost after the service took the write. Keep what goes
    // out first, or a later read would take our own change for hers.
    if (changes.size) {
      const time = yield* Clock.currentTimeMillis
      const held = yield* saveResult(
        slug,
        account,
        previous,
        store.transaction(commit, () =>
          Effect.gen(function* () {
            const saved = yield* agreements(slug)
            for (const [change, place] of changes) {
              const current = saved.get(place)
              const row = ledger.get(place)
              if (current && row)
                saved.set(
                  place,
                  sending(
                    current,
                    id,
                    row,
                    time,
                    change.title,
                    idsOf(change.title),
                  ),
                )
            }
            yield* keep(slug, saved)
          }),
        ),
      )
      if (!held) return
    }
    const done = changes.size
      ? yield* service
          .write(slug, [...changes.keys()], lease)
          .pipe(
            Effect.catchTag('SourceFailure', (failure) =>
              failed(slug, account, 'send', failure),
            ),
          )
      : { leftOut: [] }
    if (done === null || done === ACCESS_REVOKED) continue
    const skipped = new Set<ServiceChange>(done.leftOut)
    const confirmed = new Map<string, ServiceTitle>()
    const refused = new Set<string>()
    for (const [change, place] of changes)
      if (skipped.has(change)) refused.add(place)
      else confirmed.set(place, change.title)
    yield* saveResult(
      slug,
      account,
      { ...previous, syncedAt: now, triedAt: now, failure: null },
      store.transaction(commit, () =>
        Effect.gen(function* () {
          const saved = yield* agreements(slug)
          for (const [place, row] of ledger) {
            const found = saved.get(place)
            if (!found) continue
            const title = confirmed.get(place)
            const current =
              title || refused.has(place) ? settled(found, id) : found
            const unchanged =
              current.instant === row.instant &&
              current.origin === row.origin &&
              current.value === row.value
            // Another run can hold a different account's lease. Only merge
            // this account's confirmation into the latest agreement. It says
            // what this account took, even when a newer value won meanwhile.
            if (!title) {
              saved.set(
                place,
                first && unchanged ? { ...current, pending: false } : current,
              )
              continue
            }
            saved.set(place, {
              ...current,
              ...(service.read
                ? {
                    awaiting: awaitingRead(current, id, title, idsOf(title)),
                  }
                : unchanged && { pending: false }),
              ...observing(current, id, row),
            })
          }
          yield* keep(slug, saved)
        }),
      ),
    )
  }
})

/** Reconcile under the app's leases, then send only the Finder's result.
 * Kept separate from the app's read-only triggers until the deletion guard
 * and first-send undo (#4232) can run around the same batches. */
export const syncServices = (input: SyncServicesInput) =>
  transfer(input).pipe(
    Effect.scoped,
    Effect.timeoutOrElse({
      duration: LEASE_MS - 30_000,
      orElse: () => Effect.logWarning('service sync timed out'),
    }),
  )
