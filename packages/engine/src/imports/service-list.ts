import { Effect, Schema } from 'effect'
import { ANIME_SITES } from '../catalog/anime-map.ts'
import { factId, pyFloat } from '../compat/text.ts'
import { DataStore } from '../data/DataStore.ts'
import { parsedOnce } from '../data/read-once.ts'
import type { ShowState } from '../episodes/show-states.ts'
import type { Person } from '../people/Person.ts'
import {
  dayThere,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import { cachedRead } from '../runtime/Run.ts'
import { LiveServices } from '../sources/connected-service.ts'
import { SERVICE_IDS, SERVICE_NAMES } from '../sources/service-ids.ts'
import { text } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { agreements } from './service-agreement.ts'
import { inCatalog } from './stored.ts'

// What came from a connected service [service list] (#4197, spec #4191), of each Pessoa: `connected-services/<slug>/<service>.json`
// on the DataStore has the titles the Finder placed, with all the service says of each, and `unmatched/<slug>.json` has what found
// no place, of every service and file, waiting for another try [unmatched]. A title is in both when only some of its Episódios
// were placed. Neither is a Fato: the rows of her Notas, Já vistos and watchlist are made from the first here, in a
// rebuild too, and her Episódios and her Pausados go to their own files as the titles come (`service-sync.ts`).
//
// `via` tells the connection from a file of the same site, which may be of a service the Finder never reads
// (MyAnimeList, #4199): disconnecting takes only what the connection brought.

const Watch = Schema.Struct({
  /** As the service counts; null on a film. An anime's entry has 1, and 0 for its specials. */
  season: Schema.NullOr(Schema.Int),
  number: Schema.NullOr(Schema.Int),
  /** The instant or the day; null when nobody knows. */
  at: Schema.NullOr(Schema.String),
  /** The latest time, when the service told of others after that one. */
  last: Schema.optionalKey(Schema.String),
  /** The Episódios (tt...) it is, once placed; on a film, none. */
  episodes: Schema.optionalKey(Schema.Array(Schema.String)),
  /** An episode can have a rating without a history entry on Trakt. */
  rating: Schema.optionalKey(Schema.Int),
  ratedAt: Schema.optionalKey(Schema.String),
  ratingOnly: Schema.optionalKey(Schema.Literal(true)),
})
export type ListedWatch = typeof Watch.Type

export const Dates = Schema.Struct({
  started: Schema.NullOr(Schema.String),
  progressed: Schema.NullOr(Schema.String),
  finished: Schema.NullOr(Schema.String),
})

const VIA = Schema.Literals(['account', 'file'])
export type Via = typeof VIA.Type

const FIELDS = {
  /** The base and the number the service itself knows it by: `simkl:444`. */
  key: Schema.String,
  via: VIA,
  /** It came from an account before the one connected now, and stays. */
  stayed: Schema.optionalKey(Schema.Literal(true)),
  kind: Schema.Literals(['film', 'show']),
  /** An entry of an anime site, a part of a Título (#4184). */
  anime: Schema.optionalKey(Schema.Literal(true)),
  ids: Schema.Record(Schema.String, Schema.String),
  name: Schema.optionalKey(Schema.String),
  year: Schema.optionalKey(Schema.Int),
  slug: Schema.optionalKey(Schema.String),
  watched: Schema.Array(Watch),
  /** From 1 to 10. */
  rating: Schema.optionalKey(Schema.Int),
  /** The service's own score, when it is finer than that. */
  exact: Schema.optionalKey(Schema.Finite),
  ratedAt: Schema.optionalKey(Schema.String),
  state: Schema.optionalKey(
    Schema.Literals(['planned', 'watching', 'paused', 'left', 'completed']),
  ),
  stateAt: Schema.optionalKey(Schema.String),
  /** The dates of the entry there, on a service that only `counts`. */
  dates: Schema.optionalKey(Dates),
  /** The day it first came, for what has no other. */
  since: Schema.String,
  started: Schema.optionalKey(Schema.String),
  finished: Schema.optionalKey(Schema.String),
  rewatches: Schema.optionalKey(Schema.Int),
  rewatching: Schema.optionalKey(Schema.Boolean),
}

const Raw = Schema.Struct(FIELDS)
/** A title as the service has it. */
export type ServiceEntry = typeof Raw.Type

const Placed = Schema.Struct({
  // All site numbers of the resolved anime part, independent of which
  // numbers the account or file actually supplied.
  partNumbers: Schema.optionalKey(Schema.Array(Schema.String)),
  ...FIELDS,
  /** The Título (tt...), and whether it is a film there. */
  title: Schema.String,
  as: Schema.Literals(['film', 'show']),
})
/** A title with its place in the Catálogo. */
export type PlacedEntry = typeof Placed.Type

const Waiting = Schema.Struct({
  service: Schema.Literals(SERVICE_IDS),
  /** Why it has no place, in the words of `AnimeUnresolved`. */
  reason: Schema.String,
  /** The Título (tt...), when that much is known. */
  title: Schema.NullOr(Schema.String),
  /** With only the watches that have no place. */
  entry: Raw,
  /** The `reason` it had as she dismissed it: for that one, it shows no more. */
  dismissed: Schema.optionalKey(Schema.String),
})
/** A title, or some of its Episódios, with no place. */
export type Unmatched = typeof Waiting.Type

const FOLDER = 'connected-services'
const serviceListFile = (slug: string, service: string) =>
  `${FOLDER}/${slug}/${service}.json`

const UNMATCHED_FOLDER = 'unmatched'
const unmatchedFile = (slug: string) => `${UNMATCHED_FOLDER}/${slug}.json`

const documentOf = <A>(schema: Schema.Codec<A, unknown>) => {
  const decode = Schema.decodeUnknownEffect(
    Schema.fromJsonString(Schema.Array(schema)),
  )
  return {
    read: Effect.fnUntraced(function* (path: string) {
      const store = yield* DataStore
      const text = yield* store.read(path)
      if (text === null) return []
      return yield* parsedOnce(
        path,
        text,
        Effect.mapError(decode(text), () =>
          engineError('invalid_data', `${path}: não é uma lista de um serviço`),
        ),
      )
    }),
    /** One title per line: a list may have thousands. */
    write: (path: string, entries: readonly A[]) =>
      Effect.flatMap(DataStore, (store) =>
        entries.length === 0
          ? store.remove(path)
          : store.write(
              path,
              `[\n${entries.map((entry) => JSON.stringify(entry)).join(',\n')}\n]\n`,
            ),
      ),
  }
}

const lists = documentOf(Placed)
const waiting = documentOf(Waiting)

/** Her titles of the service that have a place; none before the first read. */
export const readServiceList = (
  slug: string,
  service: string,
): Effect.Effect<readonly PlacedEntry[], EngineError, DataStore> =>
  lists.read(serviceListFile(slug, service))

export const writeServiceList = (
  slug: string,
  service: string,
  entries: readonly PlacedEntry[],
) => lists.write(serviceListFile(slug, service), entries)

/** What waits for a place, of every service. */
export const readUnmatched = (
  slug: string,
): Effect.Effect<readonly Unmatched[], EngineError, DataStore> =>
  waiting.read(unmatchedFile(slug))

export const writeUnmatched = (slug: string, entries: readonly Unmatched[]) =>
  waiting.write(unmatchedFile(slug), entries)

/** Whether any service brought her something. */
export const hasServiceList = (slug: string) =>
  Effect.map(
    Effect.flatMap(DataStore, (store) => store.list(`${FOLDER}/${slug}`)),
    (paths) => paths.length > 0,
  )

/** `of` with none of `keys`. */
export const without = <A extends object, K extends keyof A>(
  of: A,
  ...keys: readonly K[]
): Omit<A, K> => {
  const rest = { ...of }
  for (const key of keys) delete rest[key]
  return rest
}

/** The day of an instant, in the Finder time zone, or of a day. */
export const dayOf = (at: string | null | undefined) =>
  at === null || at === undefined ? null : at.length === 10 ? at : dayThere(at)

/** The latest of the instants; null with none. */
export const latest = (instants: readonly (string | null | undefined)[]) =>
  instants
    .filter((at) => at !== null && at !== undefined)
    .toSorted((a, b) => Date.parse(a) - Date.parse(b))
    .at(-1) ?? null

/** Index the numbers of a part together. A backup can lack Simkl's
 * number, and the IMDb number alone covers several anime parts. */
export const entryIdentity = (db: Connection) => {
  const parts = new Map<string, string>()
  return (entry: PlacedEntry) => {
    if (entry.as !== 'show') return entry.key
    const title = db.releases().shown(entry.title)
    if (!entry.anime) return 'show:' + title
    const numbers =
      entry.partNumbers?.map((number) => title + ':' + number) ??
      ANIME_SITES.flatMap((site) => {
        const id = entry.ids[site]
        return id === undefined ? [] : [title + ':' + site + ':' + id]
      })
    const known = numbers.find((number) => parts.has(number))
    const key = known === undefined ? entry.key : parts.get(known)!
    for (const number of numbers) parts.set(number, key)
    return key
  }
}

/** What stayed of an account before is beside the entry of the one now: the episodes only it had, and a Nota or a state
 * where that one has none. */
const besides = (entries: readonly PlacedEntry[]) => {
  const now = entries.filter((entry) => !entry.stayed)
  if (now.length === 0 || now.length === entries.length) return entries
  const has = (is: (entry: PlacedEntry) => boolean) => now.some(is)
  return [
    ...entries.flatMap((entry): PlacedEntry[] => {
      if (!entry.stayed) return []
      const rest = {
        ...entry,
        ...(entry.as === 'film' &&
          has(({ watched }) => watched.length > 0) && { watched: [] }),
      }
      if (has(({ rating }) => rating !== undefined)) {
        delete rest.rating
        delete rest.ratedAt
      }
      if (has(({ state }) => state !== undefined)) {
        delete rest.state
        delete rest.stateAt
      }
      return rest.watched.length > 0 ||
        rest.rating !== undefined ||
        rest.state !== undefined
        ? [rest]
        : []
    }),
    // An episode that both have is as the account now says.
    ...now,
  ]
}

/** The entries of each Título, the shown entry of its work (#3377). An entry the connection and a file both brought is the
 * connection's. */
export const byTitle = (db: Connection, entries: readonly PlacedEntry[]) => {
  const identity = entryIdentity(db)
  const once = new Map<string, PlacedEntry>()
  for (const [i, entry] of entries.entries()) {
    const key = entry.stayed ? `stayed ${i}` : identity(entry)
    if (entry.via === 'account' || once.get(key)?.via !== 'account')
      once.set(key, entry)
  }
  const titles = Map.groupBy(once.values(), ({ title }) =>
    db.releases().shown(title),
  )
  for (const [title, group] of titles) titles.set(title, [...besides(group)])
  return titles
}

/** The entries that say where she is with a show: a special she left behind says nothing of it. */
const regular = (entries: readonly PlacedEntry[]) => {
  const own = entries.filter(
    ({ watched, state }) =>
      state === 'planned' ||
      watched.every((watch) => watch.ratingOnly) ||
      watched.some(
        ({ episodes = [], ratingOnly }) => !ratingOnly && episodes.length > 0,
      ),
  )
  return own.length > 0 ? own : entries
}

/** What her entries say of a show as a whole: Pausado, Larguei, or `planned` when she only means to watch it. The entry she
 * touched last decides between parts, and any she is watching says she did not stop. */
export const showStanding = (
  entries: readonly PlacedEntry[],
): {
  readonly state: ShowState | 'planned'
  readonly at: string | null
  readonly via?: Via
} | null => {
  const about = regular(entries).filter(({ state }) => state !== undefined)
  const begun = about.filter(({ state }) => state !== 'planned')
  if (begun.length === 0) {
    const [planned] = about
    return planned === undefined ||
      entries.some(({ watched }) => watched.some((watch) => !watch.ratingOnly))
      ? null
      : { state: 'planned', at: latest(about.map(({ stateAt }) => stateAt)) }
  }
  if (begun.some(({ state }) => state === 'watching')) return null
  const at = latest(begun.map(({ stateAt }) => stateAt))
  const last = begun.find(({ stateAt = null }) => stateAt === at) ?? begun[0]!
  return last.state === 'paused' || last.state === 'left'
    ? { state: last.state, at, via: last.via }
    : null
}

const average = (ratings: readonly number[]) =>
  ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length

interface Fato {
  /** The tconst its fato_id takes, which may be another release's. */
  readonly of: string
  readonly table: 'notas' | 'ja_visto' | 'watchlist'
  readonly date: string
  /** From 0,5 to 5. */
  readonly rating?: number
  readonly watchedOn: string | null
}

/** The one Fato of a film, by the rule of the Simkl backup (`backups.ts`), so the same film from both is one: a Nota, else a Já
 * visto, else the watchlist. */
const filmFact = (entry: PlacedEntry, own: boolean): Fato | null => {
  const of = entry.title
  const watched = latest(entry.watched.map(({ at }) => at))
  const watchedOn = dayOf(watched)
  const date =
    watchedOn ?? dayOf(entry.ratedAt) ?? dayOf(entry.stateAt) ?? entry.since
  if (entry.rating !== undefined && !own)
    return { of, table: 'notas', date, rating: entry.rating / 2, watchedOn }
  if (entry.watched.length > 0)
    return { of, table: 'ja_visto', date, watchedOn }
  return entry.state === 'planned'
    ? {
        of,
        table: 'watchlist',
        date: dayOf(entry.stateAt) ?? entry.since,
        watchedOn: null,
      }
    : null
}

/** A show's Nota, the average of its entries', and its place in the watchlist. Its Episódios are in her history. */
export const showFacts = (
  of: string,
  entries: readonly PlacedEntry[],
  own: boolean,
): readonly Fato[] => {
  const since = entries[0]!.since
  const rated = entries.filter(({ rating }) => rating !== undefined)
  const standing = showStanding(entries)
  return [
    ...(rated.length > 0 && !own
      ? [
          {
            of,
            table: 'notas' as const,
            date:
              dayOf(
                latest(rated.map(({ ratedAt, stateAt }) => ratedAt ?? stateAt)),
              ) ?? since,
            rating: average(rated.map(({ rating }) => rating!)) / 2,
            watchedOn: null,
          },
        ]
      : []),
    ...(standing?.state === 'planned'
      ? [
          {
            of,
            table: 'watchlist' as const,
            date: dayOf(standing.at) ?? since,
            watchedOn: null,
          },
        ]
      : []),
  ]
}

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
export const finderRatings = (db: Connection, slug: string) =>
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

/** Lays the rows of her list of the service over the ones its files gave: what the connection says of a Título now wins over an
 * older backup's, and its watchlist is the whole one. */
export const layServiceFacts = Effect.fnUntraced(function* (
  db: Connection,
  person: Person,
  service: keyof typeof SERVICE_NAMES,
): Effect.fn.Return<void, EngineError | SqliteError, DataStore> {
  const { slug, name } = person
  const entries = yield* readServiceList(slug, service)
  if (entries.length === 0) return
  const ledger = yield* agreements(slug)
  const prefix = `${service}:%`
  if (entries.some(({ via }) => via === 'account'))
    yield* db.run(
      'DELETE FROM watchlist WHERE pessoa = ? AND fato_id LIKE ?',
      slug,
      prefix,
    )
  const source = `${SERVICE_NAMES[service]} de ${name}`
  const own = yield* finderRatings(db, slug)
  for (const [title, listed] of byTitle(db, entries)) {
    if (!(yield* inCatalog(db, title))) continue
    // A Nota that is gone since the last read leaves the watch it came with.
    const unrated = ledger.get(`rated ${title}`)?.value === null
    const group = listed.map((entry): PlacedEntry =>
      unrated && entry.via === 'account'
        ? without(entry, 'rating', 'ratedAt')
        : entry,
    )
    if (listed.some(({ rating }) => rating !== undefined))
      yield* db.run(
        'DELETE FROM notas WHERE pessoa = ? AND filme_id = ? AND fato_id LIKE ?',
        slug,
        title,
        prefix,
      )
    const facts = group.some((entry) => entry.as === 'show')
      ? showFacts(title, group, own.has(title))
      : group.flatMap((entry) => filmFact(entry, own.has(title)) ?? [])
    for (const fact of facts) {
      const field =
        fact.table === 'notas'
          ? 'rated'
          : fact.table === 'watchlist'
            ? 'state'
            : 'watched'
      const agreed = ledger.get(field + ' ' + title)
      if (
        group.some((entry) => entry.via === 'account') &&
        agreed &&
        (agreed.value === null || agreed.origin !== service)
      )
        continue
      yield* insertFact(db, slug, source, title, service, fact)
    }
  }
})

const insertFact = (
  db: Connection,
  slug: string,
  source: string,
  title: string,
  service: string,
  { of, table, date, rating, watchedOn }: Fato,
): Effect.Effect<unknown, SqliteError> => {
  if (table === 'watchlist')
    return db.run(
      `INSERT INTO watchlist (fato_id, pessoa, filme_id, fonte, data)
       VALUES (?, ?, ?, ?, ?) ON CONFLICT(fato_id) DO NOTHING`,
      factId(service, table, slug, of, date),
      slug,
      title,
      source,
      date,
    )
  if (table === 'ja_visto')
    return db.run(
      `INSERT INTO ja_visto (fato_id, pessoa, filme_id, fonte, data, tipo, assistida)
       VALUES (?, ?, ?, ?, ?, 'declarado', ?) ON CONFLICT(fato_id) DO NOTHING`,
      factId(service, table, slug, of, date),
      slug,
      title,
      source,
      date,
      watchedOn,
    )
  return db.run(
    `INSERT INTO notas (fato_id, pessoa, filme_id, fonte, data, nota, assistida)
     VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(fato_id) DO NOTHING`,
    factId(service, table, slug, of, date, pyFloat(rating!)),
    slug,
    title,
    source,
    date,
    rating!,
    watchedOn,
  )
}

/** These services have no separate backup rows. A change from planned to
 * completed, or taking back a rating, can leave no replacement Fato. */
export const ANIME_LISTS = ['myanimelist', 'kitsu', 'anilist'] as const
export const reloadListFacts = Effect.fnUntraced(function* (
  db: Connection,
  person: Person,
  service: keyof typeof SERVICE_NAMES,
) {
  for (const table of ['notas', 'ja_visto', 'watchlist'])
    yield* db.run(
      `DELETE FROM ${table} WHERE pessoa = ? AND fato_id LIKE ?`,
      person.slug,
      service + ':%',
    )
  yield* layServiceFacts(db, person, service)
})

/** A Título's page on a connected service, which its rules ask for beside what came from it. */
export interface ServicePage {
  readonly name: string
  readonly page: string
}

/** The pages of a Título on the services that brought it to her. */
export const servicePages = Effect.fnUntraced(function* (
  db: Connection,
  slug: string,
  title: string,
) {
  const { shown } = db.releases()
  const pages: ServicePage[] = []
  for (const { id, name, page } of yield* LiveServices) {
    if (page === undefined) continue
    // Keep only links in the bounded cache. Another title need not decode her whole watch history again.
    const links = yield* cachedRead(
      'servicePages',
      { slug, id },
      { perViewer: false, scope: { catalog: true, people: [slug] } },
      Effect.map(readServiceList(slug, id), (entries) => {
        const index: Record<string, string | null> = Object.create(null)
        for (const entry of entries) {
          const key = shown(entry.title)
          if (!(key in index)) index[key] = page(entry)
        }
        return index
      }),
    )
    const address = links[shown(title)]
    if (address) pages.push({ name, page: address })
  }
  return pages
})
