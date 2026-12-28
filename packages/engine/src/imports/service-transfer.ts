import {
  outsideEntriesOf,
  type OutsideEntry,
} from '../catalog/anime-entries.ts'
import { isAnimeSql } from '../catalog/title-kind.ts'
import { Clock, Effect } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { isProvisional } from '../episodes/added.ts'
import { readHistory, saveHistory } from '../episodes/facts.ts'
import { readShowStates, writeShowStates } from '../episodes/show-states.ts'
import { seenId } from '../people/facts.ts'
import { savePersonAndSync } from '../people/actions.ts'
import {
  childAgeOn,
  items,
  replaceItem,
  removeItem,
  type Person,
  type Seen,
} from '../people/Person.ts'
import { ownSignIn, Run } from '../runtime/Run.ts'
import { ServiceWake } from '../runtime/ServiceWake.ts'
import { resolvePerson } from '../people/people.ts'
import {
  ACCESS_REVOKED,
  LiveServices,
  type LiveService,
  type ServiceChange,
  type ServiceRead,
  type ServiceTitle,
} from '../sources/connected-service.ts'
import type { ServiceId } from '../sources/service-ids.ts'
import { type Connection, Sqlite } from '../sqlite/Sqlite.ts'
import { text, numOrNull } from '../sqlite/row.ts'
import {
  agreements,
  awaitingRead,
  coverage,
  compare,
  isHeld,
  isOurs,
  keep,
  key,
  LEASE_MS,
  observing,
  putAgain,
  sending,
  settled,
  stillThere,
  type Agreement,
  type Ledger,
  type Observation,
  type Snapshot,
} from './service-agreement.ts'
import {
  type PlacedEntry,
  type ServiceEntry,
  dayOf,
  readServiceList,
  readUnmatched,
  without,
} from './service-list.ts'
import { logServiceFailure } from '../sources/Source.ts'
import { hasLeft } from './mal-record.ts'
import { sendEntries } from './mal-send.ts'
import {
  claim,
  failed,
  oneWrite,
  promised,
  saveResult,
  type Account,
} from './service-lease.ts'
import { pick } from './service-facts.ts'
import { hadOn } from './service-had.ts'
import { isWithheld } from './service-near.ts'
import {
  digest,
  keepWithheld,
  limitsOf,
  readLimits,
  writeLimits,
  type Limits,
  type Withheld,
} from './service-limits.ts'
import {
  holdsPlays,
  isKnown,
  isSent,
  reading,
  knowing,
  knownAs,
  playedLately,
  playing,
  playsOf,
  writeTo,
  type Plays,
} from './service-plays.ts'
import {
  currentSeen,
  episodeFacts,
  local,
  mappedOf,
  partKey,
  snapshot,
  type PriorScore,
  outOfCatalog,
} from './service-snapshot.ts'
import {
  asIs,
  fitted,
  givenAgain,
  has,
  tells,
  isNew,
  isWide,
  leftThere,
  moved,
  onlyThat,
  shares,
  toldAll,
  toldBy,
  touches,
  type Due,
  type Going,
  type Left,
  type Names,
  type Taken,
} from './service-entry.ts'
import { readAndBring, reloadFacts } from './service-sync.ts'
import { numbered } from './service-titles.ts'
import {
  closeSends,
  continueUndo,
  dropUndo,
  knownThere,
  notePlays,
  noteSends,
  playsThere,
  readUndo,
  settleStep,
  undoIsDue,
  type Sending,
} from './service-undo.ts'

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
  // No service knows an id of ours.
  if (kind === 'episode' && service.episodeIds && isProvisional(id)) return null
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
  const undated = [...ledger.values()].flatMap(({ field, value, at, id }) =>
    field === 'watched' && value === 'watched' && at === null ? [id] : [],
  )
  /** The year each one watched on no day came out. */
  const released = new Map<string, number>()
  if (undated.length > 0)
    for (const row of yield* db.all(
      `SELECT id, ano FROM filmes WHERE id IN (SELECT value FROM json_each(?1))
       UNION ALL SELECT id, ano FROM episodios WHERE id IN (SELECT value FROM json_each(?1))`,
      JSON.stringify(undated),
    )) {
      const year = numOrNull(row, 'ano')
      if (year !== null) released.set(text(row, 'id'), year)
    }
  return { places: result, anime, released }
})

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

interface SyncServicesInput {
  readonly person: string
  /** She asked for it now, not the Finder on its own. */
  readonly asked?: boolean
  /** Something of hers was written here: goes on at once, but only when a
   * service has not been told of it yet. */
  readonly changed?: boolean
}

/** Whether what she has in the Finder is not what the services agreed on. */
const isDue = Effect.fnUntraced(function* (person: Person) {
  const ledger = yield* agreements(person.slug)
  const here = yield* (yield* Sqlite).read((db) => local(db, person))
  for (const [place, { value }] of here)
    if (ledger.get(place)?.observed.finder !== value) return true
  for (const [place, { observed }] of ledger)
    if (observed.finder != null && !here.has(place)) return true
  return false
})

/** What each service had, to say so of a send before it goes. */
interface Known {
  readonly limits: Limits
  /** What she keeps and the account lacks, by its place. */
  readonly lacking: ReadonlyMap<string, readonly string[]>
  /** What her file of a service that is never read says. */
  readonly file: Snapshot
  readonly has: (title: ServiceTitle, holder: string) => boolean
  readonly inPart: ReadonlySet<string>
  /** Whether it has, or may have, watches the agreement does not know. */
  readonly more: (title: ServiceTitle, holder: string) => boolean
  /** Whether it has some for sure. */
  readonly sure: (title: ServiceTitle, holder: string) => boolean
  /** The numbers of each entry of her list there placed on a title. */
  readonly named: ReadonlyMap<string, readonly ServiceTitle['ids'][]>
}

const knownOf = Effect.fnUntraced(function* (
  db: Connection,
  slug: string,
  { id, read, numbers }: LiveService,
  limits: Limits,
  mapped: ReadonlyMap<string, readonly OutsideEntry[]>,
) {
  const via = read ? 'account' : 'file'
  const list = (yield* readServiceList(slug, id)).filter(
    (entry) => entry.via === via,
  )
  const waiting = (yield* readUnmatched(slug)).filter(
    (one) => one.service === id && one.entry.via === via,
  )
  const facts = new Map<string, string[]>()
  const all = snapshot(db, list, mapped, { facts })
  const kept = new Set(limits.lacking)
  const base = numbers[0]!
  const { shown } = db.releases()
  const titles = new Set([
    ...list.map(({ title }) => shown(title)),
    ...waiting.flatMap(({ title }) => (title ? [shown(title)] : [])),
  ])
  const keys = new Set(
    [...list, ...waiting.map(({ entry }) => entry)].flatMap(({ key, ids }) => [
      key,
      ...(ids[base] ? [`${base}:${ids[base]}`] : []),
    ]),
  )
  const partial = new Set(limits.partial)
  const inPart = new Set(
    list.flatMap(({ key, title }) => (partial.has(key) ? [shown(title)] : [])),
  )
  const waits = waiting.filter(({ entry }) => entry.watched.length > 0)
  const waitingKeys = new Set(
    waits.flatMap(({ entry: { key, ids } }) => [key, `${base}:${ids[base]}`]),
  )
  const unplaced = new Set(
    waits.flatMap(({ title }) => (title ? [shown(title)] : [])),
  )
  const sure = (title: ServiceTitle, holder: string) =>
    waitingKeys.has(`${base}:${title.ids[base]}`) ||
    (!title.anime && unplaced.has(holder))
  return {
    limits,
    lacking: new Map(
      [...facts].flatMap(([place, from]) => {
        const own = from.filter((fact) => kept.has(fact))
        return own.length > 0 ? [[place, own] as const] : []
      }),
    ),
    file: read ? new Map() : all,
    has: (title, holder) =>
      keys.has(`${base}:${title.ids[base]}`) ||
      (!title.anime && titles.has(holder)),
    inPart,
    more: (title, holder) =>
      sure(title, holder) ||
      partial.has(`${base}:${title.ids[base]}`) ||
      (!title.anime && inPart.has(holder)),
    sure,
    named: new Map(
      [...Map.groupBy(list, ({ title }) => shown(title))].map(
        ([title, entries]) => [title, entries.map(({ ids }) => ids)],
      ),
    ),
  } satisfies Known
})

/** What she put there again, and when the Finder saw it. */
interface Again {
  readonly told: Pick<Observation, 'value' | 'at'>
  readonly at: number
}

/** What goes to a service where a title is one entry: each one whole, and
 * nothing that takes more than is meant to leave, by what the service told in
 * this run (`service-entry.ts`). */
const entriesGoing = Effect.fnUntraced(function* (
  person: Person,
  { service, lease }: Account,
  due: readonly Due[],
  is: Known,
  read: ServiceRead | null,
  /** Where that read started. */
  since: string | null,
  {
    ledger,
    places,
    mapped,
    anime,
  }: {
    ledger: Ledger
    places: Map<string, ServiceTitle>
    mapped: Map<string, readonly OutsideEntry[]>
    anime: Set<string>
  },
) {
  const { slug } = person
  const { id } = service
  const base = service.numbers[0]!
  const holderOf = (row: Observation) => places.get(row.id)?.ids.imdb ?? row.id
  const entryOf = ({ row, title }: Due) =>
    JSON.stringify([holderOf(row), title.ids])
  const holders = new Set(due.map(({ row }) => holderOf(row)))
  const rows: Due[] = []
  // What the Finder has and no place there answers to.
  const loose = new Set<string>()
  for (const [place, row] of ledger) {
    const holder = holderOf(row)
    if (!holders.has(holder)) continue
    const title = yield* target(service, row, places, mapped, anime)
    if (title) rows.push({ place, row, title })
    else if (row.value !== null) loose.add(`${row.field} ${holder}`)
  }
  const byEntry = Map.groupBy(rows, entryOf)
  const takenOf = ({ row, title }: Due): Taken => ({
    field: row.field,
    title,
    seen: { value: row.observed[id] ?? null, at: row.dates?.[id] },
  })
  const taken = due
    .filter(({ row }) => row.value === null || row.field === 'state')
    .map(takenOf)
  // What was kept back stays so while nothing of it moved there: her whole list
  // would say the same again. It saves that question, and no removal goes by it.
  const at = read?.cursor ? digest(read.cursor) : null
  const before = is.limits.withheld
  const known = new Map(Object.entries(before?.left ?? {}))
  const remembered = (what: string, names: Names) =>
    at !== null &&
    (before?.at === at ||
      // Or the changes since then, all of them, say nothing of the title. One
      // it did not tell of may be told by the next whole list.
      (since !== null &&
        known.get(what) &&
        before?.at === digest(since) &&
        !touches(read!, names, base)))
      ? known.get(what)
      : undefined
  // A list of changes says nothing of most titles, and what goes for good goes
  // only by what is there now. Her whole list is asked once.
  let now = read
  let asked = read?.whole ?? service.read === null
  /** What she put there again since that read, though it is to leave. */
  let again = new Map<string, Again>()
  const askAll = Effect.fnUntraced(function* () {
    asked = true
    const whole = yield* service.read!(
      slug,
      null,
      lease,
      yield* knownThere(slug, service),
    ).pipe(
      Effect.catchTag('SourceFailure', (failure) =>
        Effect.as(logServiceFailure(id, 'read', failure), null),
      ),
    )
    now = whole === ACCESS_REVOKED ? null : whole
  })
  let had: readonly ServiceEntry[] | undefined
  const noteAgain = Effect.fnUntraced(function* (
    own: readonly Due[],
    names: Names,
  ) {
    // With nothing moved there, a difference is only of how it is told.
    if (!now || !read || now === read || now.cursor === read.cursor) return
    if (own.every(({ row }) => row.value !== null)) return
    // What nobody could place was there too.
    had ??= [
      ...(yield* readServiceList(slug, id)),
      ...(yield* readUnmatched(slug))
        .filter((one) => one.service === id)
        .map(({ entry }) => entry),
    ].filter(({ via }) => via === 'account')
    const time = yield* Clock.currentTimeMillis
    for (const { place, row, title } of own) {
      // No read has told yet of what the Finder wrote: this may be it.
      if (row.value !== null || row.awaiting?.[id]) continue
      const { field } = row
      const change = givenAgain(
        { field, title },
        now,
        names,
        had,
        base,
        row.instant,
      )
      if (change && !isOurs(row, id, toldBy(change)) && !tells(read, change))
        again.set(place, { told: toldBy(change), at: time })
    }
  })
  /** What the service has of a title besides what leaves, by this run's read,
   * or as it was remembered (`kept`), which proves nothing. */
  const leftOf = Effect.fnUntraced(function* (names: Names) {
    const what = digest(
      JSON.stringify([
        names.map(({ ids }) => ids),
        taken.filter((one) => names.some((name) => shares(one.title, name))),
      ]),
    )
    if (!asked && !(now && names.every((name) => toldAll(now!, name)))) {
      const left = remembered(what, names)
      if (left !== undefined) return { what, left, kept: true }
      yield* askAll()
    }
    return { what, left: leftThere(now, names, taken), kept: false }
  })
  /** What goes, by what the service told until now. `proofs` are the cursors
   * of the reads that let a removal of a whole title go, or a film be listed:
   * out of `completed`, it would lose its watch. */
  const decided = Effect.fnUntraced(function* () {
    const going: Going[] = []
    const whole = new Set<Going>()
    const proofs = new Set<string | null>()
    const withheld: Record<string, Left | null> = {}
    // After a read that failed, what the one before showed still holds.
    if (now) again = new Map()
    for (const [entry, own] of Map.groupBy(due, entryOf)) {
      const [{ row, title }] = own as [Due]
      const holder = holderOf(row)
      const all = byEntry.get(entry)!
      const listed = is.has(title, holder)
      // What she undid there, and does not have here.
      const stays = (field: Observation['field']) =>
        loose.has(`${field} ${holder}`) ||
        all.some(
          (one) =>
            one.row.field === field &&
            one.row.value === null &&
            one.row.observed[id] != null &&
            !own.some(({ place }) => place === one.place),
        )
      const plan = (has?: Left) => {
        const sure = has?.watched || is.sure(title, holder) || stays('watched')
        return fitted(id, {
          counts: service.counts,
          due: own,
          rows: all,
          more: sure || is.more(title, holder),
          sure,
          noted: has?.rated || stays('rated'),
          listed,
          // The parts of a split show have a state each.
          unstated:
            (mapped.get(holder)?.length ?? 0) > 1
              ? undefined
              : { id: holder, kind: title.kind === 'film' ? 'film' : 'show' },
        })
      }
      // It may have the title by other numbers than the ones it goes with.
      const names = [
        title,
        ...(title.anime ? [] : (is.named.get(holder) ?? [])).map((ids) => ({
          ...title,
          ids,
        })),
      ]
      // A film the service never had has no watch to lose, unless she has just
      // put it there.
      const there =
        listed ||
        all.some((one) => one.row.observed[id] ?? one.row.sent?.[id]) ||
        (now && has(now, names))
      const wide = ({ change }: Going) =>
        isWide(change) && (there || change.change !== 'state')
      const goes = plan()
      if (!goes.some(wide)) {
        for (const one of goes)
          if (service.read && isWide(one.change)) {
            whole.add(one)
            proofs.add((now ?? read)?.cursor ?? null)
          }
        going.push(...goes)
        yield* noteAgain(own, names)
        continue
      }
      const { what, left, kept } = yield* leftOf(names)
      yield* noteAgain(own, names)
      if (!kept && left && !Object.values(left).some((is) => is)) {
        proofs.add(now!.cursor)
        for (const one of goes) {
          if (!wide(one)) {
            going.push(one)
            continue
          }
          const change = onlyThat(one.change, now!, names, base)
          const out = { ...one, change }
          going.push(out)
          whole.add(out)
        }
        continue
      }
      // A read that failed says nothing, and is made again.
      if (kept || now !== null) withheld[what] = left
      const news = kept ? null : now
      going.push(
        ...(left ? plan(left) : goes).filter(
          (one) =>
            !wide(one) &&
            // Nor does one that would clear what she has just put there.
            !(
              news &&
              one.told.value === null &&
              isNew(takenOf(one), news, names)
            ),
        ),
      )
    }
    return { going, whole, proofs, withheld }
  })
  /** Whether nothing moved there since the reads the removals go by; null
   * when it does not say. */
  const isStill = Effect.fnUntraced(function* (proofs: Set<string | null>) {
    if (!service.cursor || proofs.size === 0) return true
    const current = yield* service
      .cursor(slug, lease)
      .pipe(
        Effect.catch((failure) =>
          Effect.as(logServiceFailure(id, 'read', failure), null),
        ),
      )
    return current === null || current === ACCESS_REVOKED
      ? null
      : [...proofs].every((cursor) => cursor === current.cursor)
  })
  let result = yield* decided()
  let still = yield* isStill(result.proofs)
  if (still === false) {
    // She changed something there meanwhile: it is all looked at once more.
    yield* askAll()
    result = yield* decided()
    still = yield* isStill(result.proofs)
  }
  const { going, whole, withheld } = result
  const stays = new Set(
    going.flatMap(({ place, change }) => (again.has(place) ? [change] : [])),
  )
  const lacking = new Set(is.limits.lacking)
  const entries = service.counts
    ? (yield* hadOn(person, id)).had
    : new Map<string, ServiceEntry>()
  /** With the entry that the write goes by, where the service only counts. */
  const based = (one: Going): Going => {
    if (!service.counts) return one
    const { row, title, change } = one
    const has = entries.get(`${base}:${title.ids[base]}`)
    // Without what the Finder keeps for her, which is not there.
    const own = has && pick(has, (fact) => !lacking.has(fact))
    const wrote = row.wrote?.[id]
    return {
      ...one,
      change: {
        ...change,
        agreed: own
          ? {
              seen: Math.max(
                0,
                ...own.watched.flatMap(({ number, ratingOnly }) =>
                  ratingOnly ? [] : [number ?? 1],
                ),
              ),
              rating: own.rating ?? null,
              exact: own.exact,
              state: own.state ?? null,
            }
          : null,
        ...(change.change === 'unwatched' && wrote !== undefined && { wrote }),
      },
    }
  }
  return {
    again,
    going: going
      .filter(
        (one) =>
          !stays.has(one.change) &&
          (still || !whole.has(one)) &&
          // What the first read withheld is not due.
          !(now && now !== read && isWithheld(now, one.title)),
      )
      .map(based),
    withheld:
      at !== null && Object.keys(withheld).length > 0
        ? { at, left: withheld }
        : null,
  } satisfies {
    again: ReadonlyMap<string, Again>
    going: readonly Going[]
    withheld: Withheld | null
  }
})

const transfer = Effect.fnUntraced(function* (input: SyncServicesInput) {
  yield* ownSignIn
  const nothing = { busy: false }
  // Some time goes by from a change to its sync: she may be gone by now.
  const person = yield* resolvePerson(input.person).pipe(
    Effect.catchIf(
      ({ code }) => code === 'unknown_person',
      () => Effect.succeed(null),
    ),
  )
  if (person === null) return nothing
  const { slug } = person
  if (childAgeOn(person.birthYear, (yield* Run).today) !== null) return nothing
  const services = yield* LiveServices
  if (input.changed) {
    let some = false
    for (const { id, connection } of services)
      some ||= yield* promised(
        connection.connected && (() => connection.connected!(slug)),
        true,
      ).pipe(
        Effect.catch((failure) =>
          Effect.as(logServiceFailure(id, 'send', failure), false),
        ),
      )
    if (!some || !((yield* isDue(person)) || (yield* hasLeft(slug))))
      return nothing
  }
  const store = yield* DataStore
  const commit = { author: ENGINE_AUTHOR, message: 'sync services ' + slug }
  const accounts: Account[] = []
  const now = yield* Clock.currentTimeMillis
  const asked = input.asked || input.changed || false
  for (const service of services) {
    const held = yield* claim(slug, service, now, asked).pipe(
      Effect.catchTag('SourceFailure', (failure) =>
        Effect.as(logServiceFailure(service.id, 'read', failure), null),
      ),
    )
    if (held === 'busy') return { busy: true }
    if (!held) continue
    // An undo cut short goes on before anything else is read or sent there.
    // Of a new connection, the read says first whether it is the same account.
    const undoing =
      held.previous.syncedAt !== null &&
      undoIsDue(yield* readUndo(slug, service.id), now)
    if (
      undoing &&
      !(yield* continueUndo(person, held).pipe(
        Effect.catchTag('SourceFailure', (failure) =>
          Effect.as(logServiceFailure(service.id, 'send', failure), {
            over: false,
          }),
        ),
      )).over
    )
      continue
    // While an undo waits for its next try, the rest goes on. What the last try
    // did there all the same is no edit of hers. Of a new connection, the read
    // sees to it (`readAndBring`).
    const isTold =
      held.previous.syncedAt === null ||
      (yield* settleStep(slug, held).pipe(
        Effect.catchTag('SourceFailure', (failure) =>
          failed(slug, held, 'read', failure),
        ),
      ))
    if (isTold) accounts.push(held)
  }
  if (accounts.length === 0) return nothing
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
  // What a service brought is no less hers to take out while the reads wait.
  // Between two writes of theirs, every change is hers.
  const unmarked = new Set<string>()
  let last: ReadonlySet<string> = new Set(before.keys())
  const placesNow = Effect.fnUntraced(function* (db: Connection) {
    return new Set((yield* local(db, yield* resolvePerson(slug))).keys())
  })
  const noteHers = Effect.fnUntraced(function* (db: Connection) {
    const now = yield* placesNow(db)
    for (const place of last) if (!now.has(place)) unmarked.add(place)
    for (const place of now) if (!last.has(place)) unmarked.delete(place)
    last = now
  })
  const around = {
    before: noteHers,
    after: Effect.fnUntraced(function* (db: Connection) {
      last = yield* placesNow(db)
    }),
  }
  const prior: [ServiceId, PlacedEntry][] = []
  const ready: Account[] = []
  /** What each service told in this run. */
  const told = new Map<ServiceId, ServiceRead>()
  /** Of the withheld, the ones the service told and the Finder does not show:
   * what she had taken out here still goes. */
  const hiddenHere = new Map<ServiceId, Pick<ServiceRead, 'withheld'>>()
  const started = new Map<ServiceId, string | null>()
  for (const account of accounts) {
    const { service, lease, previous } = account
    const { read } = service
    started.set(service.id, previous.cursor)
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
                  told.set(service.id, result)
              }),
            ),
          ),
      },
      person,
      previous,
      commit.author,
      lease,
      now,
      around,
    ).pipe(
      Effect.catchTag('SourceFailure', (failure) =>
        failed(slug, account, 'read', failure),
      ),
    )
    // A stopped service takes no part in the run: what it lost reaches no
    // other one, and nothing goes there.
    if (done === null || done === ACCESS_REVOKED || 'stopped' in done) continue
    const said = told.get(service.id)
    if (said && done.withheld.length > 0) {
      told.set(service.id, {
        ...said,
        withheld: [...(said.withheld ?? []), ...done.withheld],
      })
      hiddenHere.set(service.id, { withheld: done.withheld })
    }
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
  if (!ready.length) return nothing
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
  if (!(yield* stillHeld())) return nothing
  const mapped = new Map<string, readonly OutsideEntry[]>()
  for (const { service } of ready)
    yield* mappedOf(
      (yield* readServiceList(slug, service.id)).filter(
        ({ via }) => via === (service.read ? 'account' : 'file'),
      ),
      mapped,
    )
  // Only her whole history says what is not in it.
  const histories = new Map<ServiceId, ServiceRead>()
  for (const { service } of ready) {
    const read = service.plays && told.get(service.id)
    if (read && read.whole) histories.set(service.id, yield* numbered(read))
  }
  const planned = yield* store.transaction(commit, (db) =>
    Effect.gen(function* () {
      const current = yield* resolvePerson(slug)
      if (childAgeOn(current.birthYear, (yield* Run).today) !== null)
        return null
      const ledger = yield* agreements(slug)
      yield* noteHers(db)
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
          !unmarked.has(place) &&
          !ledger.has(place) &&
          !ownBefore.has(place) &&
          before.get(place)?.value === item.value
        )
          before.delete(place)
      }
      const snapshots = new Map<ServiceId, Snapshot>()
      const playsOn = new Map<ServiceId, Plays>()
      const limits = new Map<ServiceId, Limits>()
      for (const { service, previous } of ready) {
        const { id } = service
        const now = yield* Clock.currentTimeMillis
        const own = limitsOf(yield* readLimits(slug, id), previous, now)
        limits.set(id, own)
        if (!service.read) {
          // A new connection: what went out by another one is not its own.
          if (previous.syncedAt === null) yield* dropUndo(slug, id)
          yield* writeLimits(slug, id, own)
          continue
        }
        const list = yield* readServiceList(slug, id)
        yield* Effect.yieldNow
        snapshots.set(
          id,
          snapshot(
            db,
            list.filter(({ via }) => via === 'account'),
            mapped,
            { lacking: new Set(own.lacking) },
          ),
        )
      }
      // Only an unchanged account score is already known to the Finder
      // mark that replaced it. Its absence on the first combined read is
      // not a deletion of the unsent mark. Compare new scores by date.
      const unsent = new Map<string, PriorScore>()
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
            unsent.set(place, saved)
        })
      const removed = new Set<string>()
      for (const [place, row] of ledger)
        if (row.value === null) removed.add(place)
      // One that left the Catálogo, as one that IMDb has as adult by now, is
      // not shown. She did not take it out.
      const kept = yield* outOfCatalog(db, ledger)
      const still = (row: Agreement) => kept.has(row.id)
      compare(ledger, 'finder', new Map(before), now, { still })
      for (const [place, { service, rating }] of unsent) {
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
      for (const place of unmarked) latest.delete(place)
      compare(ledger, 'finder', latest, yield* Clock.currentTimeMillis, {
        duringRead: true,
        still,
      })
      const { shown } = db.releases()
      const watchedHere = new Set([
        ...[...latest.values()].flatMap(({ kind, field, id }) =>
          field === 'watched' && kind === 'film' ? [id] : [],
        ),
        ...(yield* readHistory(slug)).flatMap(({ show, ratingOnly }) =>
          ratingOnly ? [] : [shown(show)],
        ),
      ])
      for (const { service } of ready) {
        const { id } = service
        const entries = snapshots.get(id)
        const read = told.get(id)
        if (!entries) continue
        yield* Effect.yieldNow
        const there = read && stillThere(service, read)
        // By the agreement: her list there is kept in an earlier write, and a
        // run may end between the two.
        const listedBefore = new Set(
          [...ledger.values()].flatMap((row) =>
            row.observed[id] != null ? [row.id] : [],
          ),
        )
        const own = histories.get(id)
        const plays =
          own &&
          playsOf(
            db,
            service,
            read!,
            own,
            (yield* readServiceList(slug, id)).filter(
              ({ via }) => via === 'account',
            ),
          )
        if (plays) playsOn.set(id, plays)
        const gone = new Map(
          [...(plays ? ledger : [])].filter(
            ([, row]) =>
              row.value === null &&
              (row.plays?.[id] ?? row.others?.[id]) !== undefined,
          ),
        )
        const goneAt = (yield* positions(db, gone)).places
        compare(ledger, id, entries, now, {
          covered: read && coverage(service, read),
          staleMs: service.staleMs,
          places: service.states,
          kept: read?.kept,
          entryDates: service.entryDates,
          listed: (row) => listedBefore.has(row.id),
          known: (row) =>
            plays !== undefined &&
            isKnown(row, id, plays.of(key(row), goneAt.get(row.id))),
          sent: (row) =>
            plays !== undefined &&
            row.kind === 'film' &&
            isSent(row, plays.of(key(row), undefined)),
          // Trakt takes a title off the watchlist as its watch gets there. One
          // she keeps here with both did not leave by her hand.
          still: (row) =>
            (there?.(row) ?? false) ||
            (service.plays === true &&
              row.field === 'state' &&
              row.value === 'planned' &&
              row.observed.finder === 'planned' &&
              watchedHere.has(row.id)),
        })
        // A count dates only its last episode. That one of the others was not
        // there tells, once it is, that she put it there since. One the service
        // hides may have been there all along.
        if (service.counts || service.takeBack) {
          const lacks = new Map(
            [...ledger].filter(
              ([place, row]) =>
                row.field === 'watched' &&
                row.observed[id] === undefined &&
                !row.sent?.[id] &&
                row.awaiting?.[id] === undefined &&
                !entries.has(place) &&
                !there?.(row),
            ),
          )
          const at = read?.withheld?.length ? yield* positions(db, lacks) : null
          for (const [place, row] of lacks) {
            const title =
              at && (yield* target(service, row, at.places, mapped, at.anime))
            if (title && isWithheld(read!, title)) continue
            ledger.set(place, {
              ...row,
              observed: { ...row.observed, [id]: null },
            })
          }
        }
      }
      yield* Effect.yieldNow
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
      const at = yield* positions(db, ledger)
      for (const [id, there] of playsOn) {
        yield* Effect.yieldNow
        for (const [place, row] of ledger)
          if (row.field === 'watched') {
            const found = there.of(place, at.places.get(row.id))
            ledger.set(place, reading(row, id, found))
          }
        yield* notePlays(slug, id, told.get(id)!)
      }
      yield* keep(slug, ledger)
      for (const { service } of ready)
        if (service.read) yield* reloadFacts(db, updated, service.id)
      const known = new Map<ServiceId, Known>()
      for (const { service } of ready) {
        yield* Effect.yieldNow
        known.set(
          service.id,
          yield* knownOf(db, slug, service, limits.get(service.id)!, mapped),
        )
      }
      return { ledger, known, plays: playsOn, ...at }
    }),
  )
  if (!planned) return nothing
  const { ledger, places, anime, released } = planned
  let waits = false
  for (const account of ready) {
    const { service, lease, previous } = account
    const { id } = service
    if (service.entries) {
      if ((yield* sendEntries(slug, account)).left) waits = true
      continue
    }
    const first = !service.read && previous.syncedAt === null
    const is = planned.known.get(id)!
    const sendsAll = service.connection.sendsAll ?? true
    const holderOf = (row: Observation) =>
      places.get(row.id)?.ids.imdb ?? row.id
    const kept = told.get(id)?.kept
    /** What the account has once the Finder's value is there. */
    const asKept = ({
      field,
      value,
      at,
    }: Pick<Observation, 'field' | 'value' | 'at'>) => ({
      value:
        kept && field === 'rated' && typeof value === 'number'
          ? kept(value)
          : value,
      at,
    })
    const due: Due[] = []
    for (const [place, row] of ledger) {
      if (!service.read && (first || !row.pending)) continue
      // An unsettled attempt may have replaced the last value read.
      if (!row.sent?.[id] && (row.observed[id] ?? null) === asKept(row).value)
        continue
      // Part of her lists did not come, and what she has there of this may be in
      // it: nothing goes over it.
      if (service.plays && !told.get(id)?.whole && !(id in row.observed))
        continue
      // She undid it there, or never said yes to it. What she asked to have
      // back there goes anyway.
      if (isHeld(row, id) || !(sendsAll || is.lacking.has(place))) continue
      if (row.byItself) continue
      if (
        row.field === 'state' &&
        row.value !== null &&
        row.kind !== 'episode' &&
        service.states?.[row.kind].some((one) => one === row.value) === false
      )
        continue
      const title = yield* target(service, row, places, mapped, anime)
      const read = told.get(id)
      const leaves =
        row.value === null &&
        isWithheld(hiddenHere.get(id) ?? {}, title ?? { ids: {} })
      if (title && (leaves || !(read && isWithheld(read, title))))
        due.push({ place, row, title })
    }
    let going: readonly Going[] = due.map(asIs)
    if (service.oneEntry) {
      const entries = yield* entriesGoing(
        person,
        account,
        due,
        is,
        told.get(id) ?? null,
        started.get(id) ?? null,
        {
          ledger,
          places,
          mapped,
          anime,
        },
      )
      going = entries.going
      const { again, withheld } = entries
      const changed =
        JSON.stringify(withheld) !== JSON.stringify(is.limits.withheld ?? null)
      if (changed || again.size > 0) {
        const kept = yield* saveResult(
          slug,
          account,
          previous,
          oneWrite(commit, () =>
            Effect.gen(function* () {
              if (changed) yield* keepWithheld(slug, id, withheld)
              if (again.size === 0) return
              const saved = yield* agreements(slug)
              for (const [place, { told, at }] of again) {
                const row = ledger.get(place)
                const current = saved.get(place)
                // A newer change of the Finder's meanwhile stays.
                if (
                  !row ||
                  !current ||
                  current.value !== null ||
                  current.instant !== row.instant ||
                  current.origin !== row.origin
                )
                  continue
                // By the stored row: a service before this one may have taken
                // the removal in this run, and gets it back.
                const hers = putAgain(current, id, told, at)
                saved.set(place, hers)
                // The next services get it in this run, and the Finder in the next.
                ledger.set(place, hers)
              }
              yield* keep(slug, saved)
            }),
          ),
        )
        if (!kept) return nothing
      }
    }
    if (service.plays)
      going = playing(
        going,
        id,
        planned.plays.get(id) ?? null,
        (episode) => places.get(episode),
        yield* holdsPlays(slug, id),
        yield* playedLately(slug, id),
      )
    if (service.states) going = going.map((one) => moved(one, id))
    if (kept)
      going = going.map((one) => ({
        ...one,
        told: asKept({ ...one.told, field: one.row.field }),
      }))
    const changes = [...new Set(going.map(({ change }) => change))]
    if (!(yield* stillHeld())) return nothing
    const listed = (
      service.read && changes.length ? yield* readServiceList(slug, id) : []
    ).filter((entry) => entry.via === 'account')
    const numbers = new Map(
      listed
        .filter((entry) => !entry.anime)
        .map((entry) => [entry.title, entry.ids]),
    )
    const base = service.numbers[0]!
    const own = new Map(
      listed.map((entry) => [entry.ids[base] ?? '', entry] as const),
    )
    /** Her own score there, when `value` is what the Finder read it as. */
    const exactOf = (title: ServiceTitle, value: Observation['value']) => {
      const entry = own.get(title.ids[base] ?? '')
      return entry?.rating === value ? entry?.exact : undefined
    }
    const idsOf = (title: ServiceTitle) =>
      numbers.get(title.ids.imdb ?? '') ?? {}
    // The answer can be lost after the service took the write. Keep what goes
    // out first, or a later read would take our own change for hers.
    const time = yield* Clock.currentTimeMillis
    if (changes.length) {
      const sends = going.flatMap(({ place, row, title, told }): Sending[] => {
        // It was hers there before: no undo takes it out again.
        if (is.lacking.has(place) || row.byItself) return []
        const seen = id in row.observed
        const was = is.file.get(place)
        const holder = holderOf(row)
        const exact =
          seen && row.field === 'rated' && title.kind !== 'episode'
            ? exactOf(title, row.observed[id] ?? null)
            : undefined
        const dates =
          row.field === 'rated'
            ? undefined
            : own.get(title.ids[base] ?? '')?.dates
        return [
          {
            place,
            field: row.field,
            told,
            title,
            ids: idsOf(title),
            ...(service.plays && { released: released.get(row.id) }),
            before: {
              ...(seen
                ? {
                    value: row.observed[id] ?? null,
                    at: row.dates?.[id] ?? null,
                    ...(exact !== undefined && { exact }),
                  }
                : { value: was?.value ?? null, at: was?.at ?? null }),
              ...(dates && { dates }),
            },
            created: !is.has(title, holder),
            unknown:
              service.read !== null &&
              !seen &&
              (!is.limits.whole || is.inPart.has(holder)),
          },
        ]
      })
      const held = yield* saveResult(
        slug,
        account,
        previous,
        oneWrite(commit, () =>
          Effect.gen(function* () {
            const saved = yield* agreements(slug)
            for (const { place, told, title } of going) {
              const current = saved.get(place)
              if (!current) continue
              const goes = sending(current, id, told, time, title, idsOf(title))
              // One with no day is known once it is there.
              saved.set(
                place,
                service.plays && told.value === 'watched'
                  ? knowing(goes, id, knownAs(told.at, undefined, time))
                  : goes,
              )
            }
            yield* keep(slug, saved)
            yield* noteSends(slug, service, is.limits.since, sends, time)
          }),
        ),
      )
      if (!held) return nothing
    }
    const done = changes.length
      ? yield* writeTo(service, slug, changes, lease).pipe(
          Effect.catchTag('SourceFailure', (failure) =>
            failed(slug, account, 'send', failure),
          ),
        )
      : { leftOut: [] }
    if (done === null || done === ACCESS_REVOKED) continue
    const skipped = new Set<ServiceChange>(done.leftOut)
    const confirmed = new Map<string, Going>()
    const refused = new Set<string>()
    const uncounted = new Set<string>()
    for (const one of going)
      if (skipped.has(one.change)) {
        refused.add(one.place)
        if (one.change.change === 'unwatched') uncounted.add(one.place)
      } else confirmed.set(one.place, one)
    yield* saveResult(
      slug,
      account,
      {
        ...previous,
        ...(done.untold && { cursor: null }),
        syncedAt: now,
        triedAt: now,
        failure: null,
      },
      oneWrite(commit, () =>
        Effect.gen(function* () {
          const saved = yield* agreements(slug)
          for (const [place, row] of ledger) {
            const found = saved.get(place)
            if (!found) continue
            const gone = confirmed.get(place)
            // Only a count is there: the ones after it hold it in place.
            const counted = service.counts && uncounted.has(place)
            const current = {
              ...(gone || refused.has(place) ? settled(found, id) : found),
              ...(counted && { counted: { ...found.counted, [id]: true } }),
            } satisfies Agreement
            const unchanged =
              current.instant === row.instant &&
              current.origin === row.origin &&
              current.value === row.value
            // Another run can hold a different account's lease. Only merge
            // this account's confirmation into the latest agreement. It says
            // what this account took, even when a newer value won meanwhile.
            if (!gone) {
              saved.set(
                place,
                first && unchanged ? { ...current, pending: false } : current,
              )
              continue
            }
            const { title, told } = gone
            const known =
              service.plays && told.value === 'watched' && told.at === null
                ? knowing(
                    current,
                    id,
                    knownAs(null, released.get(row.id), time),
                  )
                : current
            saved.set(place, {
              ...known,
              ...(service.read
                ? {
                    awaiting: awaitingRead(
                      current,
                      id,
                      title,
                      idsOf(title),
                      time,
                    ),
                  }
                : unchanged && { pending: false }),
              ...observing(current, id, told),
              ...(current.held && { held: without(current.held, id) }),
            })
          }
          // Known from now on, the state it got there is no news in a read.
          for (const [place, { row, told }] of confirmed)
            if (row.byItself && !saved.has(place))
              saved.set(place, { ...row, ...observing(row, id, told) })
          yield* keep(slug, saved)
          yield* closeSends(slug, id, time, refused)
          // The account has it again: from now on its loss is a new one.
          const back = new Set(
            [...confirmed.keys()].flatMap((place) => [
              ...(is.lacking.get(place) ?? []),
            ]),
          )
          const own = back.size > 0 ? yield* readLimits(slug, id) : null
          if (own)
            yield* writeLimits(slug, id, {
              ...own,
              lacking: own.lacking?.filter((fact) => !back.has(fact)) ?? [],
            })
        }),
      ),
    )
    // A viewing with no day got one of the service's. The sooner its number is
    // known, the less another one can pass for it: a later read may have to
    // tell, when this one is from before it.
    const undated = [...confirmed.values()].filter(
      ({ told }) => told.value === 'watched' && told.at === null,
    )
    if (service.plays && service.read && undated.length > 0) {
      const read = yield* service
        .read(slug, null, lease)
        .pipe(
          Effect.catchTag('SourceFailure', (failure) =>
            Effect.as(logServiceFailure(id, 'read', failure), null),
          ),
        )
      if (read && read !== ACCESS_REVOKED && read.whole)
        yield* store.transaction(commit, () =>
          Effect.gen(function* () {
            const saved = yield* agreements(slug)
            for (const { place, title } of undated) {
              const row = saved.get(place)
              // She may have disconnected, and then it is of no account.
              if (row?.plays?.[id])
                saved.set(place, reading(row, id, playsThere({ title }, read)))
            }
            yield* keep(slug, saved)
            yield* notePlays(slug, id, read)
          }),
        )
    }
  }
  // The next run goes on with what did not fit in this one.
  return { busy: waits }
})

/** Reconciles her services with the Finder, under the app's leases, then
 * sends each one the Finder's result: what the app runs when she connects,
 * opens the Finder or a Sessão, asks, or changes something. `busy`: another
 * run has one of them, and this one did nothing; or something is left to
 * send. */
export const syncServices = (input: SyncServicesInput) =>
  transfer(input).pipe(
    Effect.scoped,
    // Its own writes are no news to send.
    Effect.provideService(ServiceWake, null),
    Effect.timeoutOrElse({
      duration: LEASE_MS - 30_000,
      orElse: () =>
        Effect.as(Effect.logWarning('service sync timed out'), { busy: false }),
    }),
  )
