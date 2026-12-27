import { Clock, Effect, Option } from 'effect'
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
  failureKind,
  logServiceFailure,
  SourceFailure,
  type Transport,
} from '../sources/Source.ts'
import type { Tmdb } from '../sources/Tmdb.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import type { Connection, Sqlite, SqliteError } from '../sqlite/Sqlite.ts'
import { reloadPersonSimkl } from './backups.ts'
import {
  byTitle,
  dayOf,
  layServiceFacts,
  readServiceList,
  readUnmatched,
  showStanding,
  writeServiceList,
  writeUnmatched,
  type ListedWatch,
  type PlacedEntry,
  type ServiceEntry,
  type Unmatched,
  type Via,
} from './service-list.ts'
import { matchEntries, type Match } from './service-match.ts'
import { requireImportTables } from './trakt.ts'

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
/** How long one may take before another may start. */
const LEASE_MS = 6 * 60_000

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

const sameWatch = (a: ListedWatch, b: ListedWatch) =>
  a.season === b.season && a.number === b.number

/** The entry after a change. An Episódio has one watch. */
const after = (entry: ServiceEntry, change: ServiceChange): ServiceEntry => {
  const { title } = change
  const watch: ListedWatch = {
    season: title.season ?? (title.anime ? 1 : null),
    number: title.number ?? null,
    at: 'at' in change ? change.at : null,
  }
  switch (change.change) {
    case 'watched':
      return {
        ...entry,
        watched: [
          ...entry.watched.filter((one) => !sameWatch(one, watch)),
          watch,
        ],
      }
    case 'unwatched':
      return {
        ...entry,
        watched:
          title.number === undefined
            ? []
            : entry.watched.filter((one) => !sameWatch(one, watch)),
      }
    case 'rated': {
      const { ratedAt: _, ...rest } = entry
      return {
        ...rest,
        rating: change.rating,
        ...(change.at !== null && { ratedAt: change.at }),
      }
    }
    case 'unrated': {
      const { rating: _, ratedAt: __, ...rest } = entry
      return rest
    }
    case 'state': {
      const { stateAt: _, ...rest } = entry
      return {
        ...rest,
        state: change.state,
        ...(change.at !== null && { stateAt: change.at }),
      }
    }
    case 'unlisted': {
      const { state: _, stateAt: __, ...rest } = entry
      return rest
    }
  }
}

/** What she had of a title, placed or not, as one entry again. */
const whole = (
  placed: PlacedEntry | undefined,
  left: Unmatched | undefined,
): ServiceEntry | undefined => {
  if (placed === undefined) return left?.entry
  const { title: _, as: __, own: ___, ...entry } = placed
  return {
    ...entry,
    watched: [
      ...entry.watched.map(({ season, number, at }) => ({
        season,
        number,
        at,
      })),
      ...(left?.entry.watched ?? []),
    ],
  }
}

const isEmpty = ({ watched, rating, state }: ServiceEntry) =>
  watched.length === 0 && rating === undefined && state === undefined

/** A read as what to do with her list: the titles that came or changed, and the ones that left. */
const titlesOf = (
  service: Pick<LiveService, 'numbers'>,
  read: ServiceRead,
  had: ReadonlyMap<string, ServiceEntry>,
  today: string,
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
      via: 'account',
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
        (read.whole && !entries.has(key)) ||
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

// Into her data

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
    const at = watches.get(id)?.at ?? null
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
      rating: null,
      ...(at !== null && at.length > 10 && { at: Date.parse(at) }),
    }
  })
})

/** Takes out of her history the Episódios that came only from the service. One that another list has becomes that one's, and
 * one with her Nota is hers. */
const takeEpisodes = Effect.fnUntraced(function* (
  db: Connection,
  person: Person,
  service: ServiceId,
  gone: ReadonlySet<string>,
) {
  if (gone.size === 0) return
  const others = new Map<string, ServiceId>()
  for (const id of SERVICE_IDS)
    for (const episode of episodesOf(
      yield* readServiceList(person.slug, id),
    ).keys())
      if (id === service || !others.has(episode)) others.set(episode, id)
  const history = yield* readHistory(person.slug)
  const from = `${SERVICE_NAMES[service]} de `
  const lines = history.flatMap((line): readonly WatchedEpisode[] => {
    if (!gone.has(line.episode) || !line.source.startsWith(from)) return [line]
    const other = others.get(line.episode)
    if (other !== undefined)
      return other === service
        ? [line]
        : [{ ...line, source: `${SERVICE_NAMES[other]} de ${person.name}` }]
    return line.rating === null ? [] : [{ ...line, source: finderSource }]
  })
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
    const standing = showStanding(is.get(title) ?? [])
    if ((then?.state ?? null) === (standing?.state ?? null)) continue
    const mark = next.find((one) => same(one.show, title))
    if (mark !== undefined && mark.source !== service) continue
    next = next.filter((one) => one !== mark)
    if (standing === null || standing.state === 'planned') continue
    if (!(is.get(title) ?? []).some((entry) => entry.as === 'show')) continue
    // Simkl does not say when a title changed list. With the title there already, it was since the last read.
    const at =
      was.has(title) || standing.at === null
        ? yield* Clock.currentTimeMillis
        : Date.parse(standing.at)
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

/** The imports' Fatos, besides the services': any other Nota is one she gave in the Finder. */
const IMPORTED = [
  'letterboxd',
  'letterboxd-rss',
  'imdb',
  'tvtime',
  'csv',
  'netflix',
  'notas_de_episodios',
  ...SERVICE_IDS,
]

/** The Títulos she gave a Nota in the Finder. */
const ownRatings = (db: Connection, slug: string) =>
  Effect.map(
    db.all(
      `SELECT DISTINCT filme_id FROM notas
        WHERE pessoa = ? AND tipo = 'nota' AND par_a_par = 0
          AND substr(fato_id, 1, instr(fato_id, ':') - 1)
              NOT IN (SELECT value FROM json_each(?))`,
      slug,
      JSON.stringify(IMPORTED),
    ),
    (rows) => new Set(rows.map((row) => text(row, 'filme_id'))),
  )

/** The Fatos of the service, from its files and its list. */
const reloadFacts = (db: Connection, person: Person, service: ServiceId) =>
  service === 'simkl'
    ? reloadPersonSimkl(db, person)
    : layServiceFacts(db, person, service)

interface Placing {
  readonly entry: ServiceEntry
  readonly match: Match
}

const waitingOf = (
  service: ServiceId,
  { entry, match }: Placing,
): readonly Unmatched[] => {
  if (match.kind === 'adult' || match.left === null) return []
  const { reason, title, watched } = match.left
  const { name, slug, ...unnamed } = entry
  const {
    rating: _,
    ratedAt: __,
    state: ___,
    stateAt: ____,
    ...watches
  } = entry
  return [
    {
      service,
      reason,
      title,
      entry: {
        ...(match.placed !== null ? watches : match.named ? entry : unnamed),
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
) {
  const { slug } = person
  yield* requireImportTables(db)
  const { today } = yield* Run
  const touched = new Set([...gone, ...placing.map(({ entry }) => entry.key)])
  const stays = (entry: ServiceEntry) =>
    entry.via !== via || !touched.has(entry.key)
  const before = yield* readServiceList(slug, service)
  const own = yield* ownRatings(db, slug)
  const list = [...before.filter(stays), ...placing.flatMap(placedOf)].map(
    ({ own: _, ...entry }): PlacedEntry =>
      entry.rating !== undefined && own.has(db.releases().shown(entry.title))
        ? { ...entry, own: true }
        : entry,
  )
  yield* writeServiceList(slug, service, list)
  const waiting = [
    ...(yield* readUnmatched(slug)).filter(
      (one) => one.service !== service || stays(one.entry),
    ),
    ...placing.flatMap((one) => waitingOf(service, one)),
  ]
  yield* writeUnmatched(slug, waiting)
  yield* reloadFacts(db, person, service)

  const had = episodesOf(before)
  const has = episodesOf(list)
  yield* takeEpisodes(
    db,
    person,
    service,
    new Set([...had.keys()].filter((id) => !has.has(id))),
  )
  // Only what is new: one she took out of the Finder stays out.
  const fresh = new Map([...has].filter(([id]) => !had.has(id)))
  const merged = yield* mergeImportedEpisodes(
    db,
    slug,
    `${SERVICE_NAMES[service]} de ${person.name}`,
    yield* labelled(db, fresh, today),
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

const promised = <A>(ask: (() => Promise<A>) | undefined, without: A) =>
  ask === undefined
    ? Effect.succeed(without)
    : Effect.tryPromise({
        try: ask,
        catch: () =>
          new SourceFailure({
            reason: 'não deu para ler a conexão com o serviço',
            transient: false,
          }),
      })

const NOTHING: SyncRecord = { cursor: null, syncedAt: null, failure: null }

const readAndBring = Effect.fnUntraced(function* (
  service: LiveService & { readonly read: NonNullable<LiveService['read']> },
  person: Person,
  cursor: string | null,
  author: Author,
) {
  const { id, connection } = service
  const read = yield* service.read(person.slug, cursor)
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
  const { entries, gone } = titlesOf(service, read, had, today)
  const came = new Set(entries.map(({ key }) => key))
  const again = [...left.keys()]
    .filter((key) => !came.has(key) && !gone.has(key))
    .map((key) => had.get(key)!)
  const asked = [...entries, ...again]
  const matches = yield* matchEntries(asked)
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
  const brought =
    placing.length === 0 && gone.size === 0
      ? null
      : yield* store.transaction(
          { author, message: `sync ${id} ${person.slug}` },
          (db) =>
            Effect.gen(function* () {
              // She may have disconnected while it read: then nothing comes in.
              if (
                !(yield* promised(
                  connection.connected &&
                    (() => connection.connected!(person.slug)),
                  true,
                ))
              )
                return null
              return yield* bringEntries(
                db,
                person,
                id,
                'account',
                placing,
                gone,
              )
            }),
        )
  return {
    cursor: read.cursor,
    brought: brought ?? {
      titles: placed.size,
      episodes: 0,
      unmatched: waiting.length,
    },
  }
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
    const before =
      (yield* promised(
        connection.lastSync && (() => connection.lastSync!(slug)),
        null,
      )) ?? NOTHING
    const now = yield* Clock.currentTimeMillis
    if (before.waitUntil && before.waitUntil > now)
      return { status: 'waiting', until: before.waitUntil }
    if (!input.asked && now - (before.triedAt ?? 0) < SYNC_EVERY_MS)
      return { status: 'recent' }
    if (
      !(yield* promised(
        connection.startSync && (() => connection.startSync!(slug, LEASE_MS)),
        true,
      ))
    )
      return { status: 'running' }
    const keep = (record: SyncRecord) =>
      promised(
        connection.keepSync &&
          (() => connection.keepSync!(slug, { ...record, triedAt: now })),
        undefined,
      )
    const done = yield* readAndBring(
      { ...service, read },
      person,
      before.cursor,
      input.author ?? ENGINE_AUTHOR,
    ).pipe(
      Effect.timeoutOrElse({
        duration: LEASE_MS - 30_000,
        orElse: () =>
          Effect.fail(
            new SourceFailure({ reason: 'timed out', transient: true }),
          ),
      }),
      Effect.tapErrorTag('SourceFailure', (failure) =>
        keep({
          ...before,
          failure: failureKind(failure),
          waitUntil: failure.waitMs === undefined ? null : now + failure.waitMs,
        }),
      ),
      Effect.ensuring(
        Effect.ignore(
          promised(
            connection.endSync && (() => connection.endSync!(slug)),
            undefined,
          ),
        ),
      ),
    )
    if (done === null) return { status: 'not_connected' }
    if (done === ACCESS_REVOKED) return { status: 'revoked' }
    const syncedAt = yield* Clock.currentTimeMillis
    yield* keep({ cursor: done.cursor, syncedAt, failure: null })
    return { status: 'synced', ...done.brought }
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
        author,
      }).pipe(
        Effect.map((done) => done.status),
        // A long first list goes on at her next visit.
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
    own: list.filter(({ own }) => own).length,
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

/** The page of a Título on the services that brought it to her. */
export const servicePages = Effect.fnUntraced(function* (
  db: Connection,
  slug: string,
  title: string,
) {
  const { same } = db.releases()
  const pages: { service: ServiceId; name: string; page: string }[] = []
  for (const { id, name, page } of yield* LiveServices) {
    if (page === undefined) continue
    const entry = (yield* readServiceList(slug, id)).find(
      (one) => one.via === 'account' && same(one.title, title),
    )
    const address = entry && page(entry)
    if (address) pages.push({ service: id, name, page: address })
  }
  return pages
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
        if (gone.size > 0)
          yield* bringEntries(db, person, service, 'account', [], gone)
        return { titles: gone.size }
      }),
  )
})
