import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Context, Effect, Layer, Schema } from 'effect'
import {
  engineError,
  Environment,
  type EngineError,
} from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { field, jsonText, list } from '../sources/json.ts'
import { getJsonFile, Transport } from '../sources/Source.ts'
import { mapDownloadFailure } from '../sources/failure.ts'
import { SqliteError } from '../sqlite/Sqlite.ts'

// The anime id map (#4184): which entry of AniList, MyAnimeList, AniDB, Kitsu and Simkl is which Título, and which of
// its episodes are which. Once a day it joins two files and keeps the result:
//
// - AniBridge's mappings (MIT) say, by ranges, which episodes of an AniList, MAL or AniDB entry are which of another
//   one's, of a TMDB or TheTVDB season, or of an IMDb title. It wins where both speak.
// - Fribb's anime-lists (ODbL) has the Kitsu and Simkl ids, the entries AniBridge lacks and the IMDb's tconst.
//
// It is kept in the cache database (`FILMES_CACHE`): a rebuild and a deploy must not lose it, as the next download may
// fail. The new map replaces the old one in one transaction, once both files came whole, so a bad day leaves
// yesterday's. The seasons of TMDB and TheTVDB are kept as they come: `anime-entries.ts` lines them up with the IMDb's
// when someone asks, over the Catálogo served, with our own overrides (`config/anime_ids.toml`) before both.

export const ANIME_SITES = [
  'anilist',
  'mal',
  'anidb',
  'kitsu',
  'simkl',
] as const
/** A site whose entries the map knows. */
export type AnimeSite = (typeof ANIME_SITES)[number]

/** The sites AniBridge has the episodes of, the most complete first. */
export const RANGED_SITES = ['anilist', 'mal', 'anidb'] as const
export type RangedSite = (typeof RANGED_SITES)[number]

/** The episodes `first` to `last` (null: from `first` on) of an entry, which are `to` of the target, as AniBridge
 * writes it (`13-22`, `1-6,8-13`, `1-3|4`). */
export interface AnimeRange {
  /** `anilist`, `mal`, `anidb`, `imdb_movie`, `imdb_show`, `tmdb_show` or `tvdb_show`. */
  readonly provider: string
  readonly id: string
  /** Of a show. */
  readonly season: number | null
  readonly first: number
  readonly last: number | null
  readonly to: string
}

/** One anime, as the sites split it. */
export interface AnimeEntry {
  readonly entry: number
  /** Fribb's: TV, MOVIE, OVA, ONA, SPECIAL...; null when only AniBridge has it. */
  readonly format: string | null
  readonly ids: Readonly<Partial<Record<AnimeSite, number>>>
  /** The tconsts it may be of. */
  readonly titles: ReadonlyArray<string>
  readonly ranges: Readonly<
    Partial<Record<RangedSite, ReadonlyArray<AnimeRange>>>
  >
}

/** The numbers of a season that the map knows, when they follow one another. */
export interface KnownSeason {
  readonly first: number
  readonly last: number
}

/** What the map says; every read is of the last good copy. */
export interface AnimeMapReader {
  readonly entry: (site: AnimeSite, id: number) => AnimeEntry | undefined
  readonly entriesOf: (title: string) => ReadonlyArray<AnimeEntry>
  /** A show's regular seasons from the first; undefined at the first one the map does not know whole. */
  readonly seasons: (
    provider: string,
    show: string,
  ) => ReadonlyMap<number, KnownSeason>
}

type Kept = Omit<AnimeEntry, 'entry'>

interface JoinedMap {
  readonly entries: ReadonlyArray<Kept>
  readonly seasons: ReadonlyMap<string, KnownSeason>
}

// The join

const RANGE = /^(\d+)(-(\d+)?)?$/

/** `[first, last]` of `x`, `x-y` or `x-`, whose last is null. */
export const boundsOf = (range: string) => {
  const match = RANGE.exec(range)
  if (match === null) return undefined
  const first = Number(match[1])
  if (!Number.isSafeInteger(first)) return undefined
  if (match[2] === undefined) return [first, first] as const
  if (match[3] === undefined) return [first, null] as const
  const last = Number(match[3])
  return Number.isSafeInteger(last) && last >= first
    ? ([first, last] as const)
    : undefined
}

const KEPT_TARGETS = new Set([
  'anilist',
  'mal',
  'anidb',
  'imdb_movie',
  'imdb_show',
  'tmdb_show',
  'tvdb_show',
])

const isRangedSite = (site: string): site is RangedSite =>
  (RANGED_SITES as ReadonlyArray<string>).includes(site)

/** A descriptor of AniBridge: `tmdb_show:1429:s3`, `anidb:9541:R`. AniDB's specials and credits are left out. */
const targetOf = (descriptor: string) => {
  const [provider = '', id = '', scope, extra] = descriptor.split(':')
  if (!KEPT_TARGETS.has(provider) || extra !== undefined) return undefined
  if (
    provider.startsWith('imdb_')
      ? !/^tt\d+$/.test(id)
      : !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))
  )
    return undefined
  if (provider.endsWith('_show')) {
    if (!scope || !/^s\d+$/.test(scope)) return undefined
    const season = Number(scope.slice(1))
    return Number.isSafeInteger(season) ? { provider, id, season } : undefined
  }
  if (scope !== (provider === 'anidb' ? 'R' : undefined)) return undefined
  return { provider, id, season: null }
}

const isObject = Schema.is(Schema.Record(Schema.String, Schema.Unknown))
const isSpans = Schema.is(Schema.Record(Schema.String, Schema.String))

const isDestination = (to: string) => {
  const [segments = '', ratio, extra] = to.split('|')
  return (
    extra === undefined &&
    (ratio === undefined ||
      (/^-?[1-9]\d*$/.test(ratio) && Number.isSafeInteger(Number(ratio)))) &&
    segments.split(',').every((part) => boundsOf(part) !== undefined)
  )
}

const rangesOf = (targets: unknown) => {
  if (!isObject(targets)) return []
  return Object.entries(targets).flatMap(([descriptor, spans]) => {
    const target = targetOf(descriptor)
    if (target === undefined || !isSpans(spans)) return []
    return Object.entries(spans).flatMap(([from, to]): AnimeRange[] => {
      const bounds = boundsOf(from)
      return bounds === undefined || !isDestination(to)
        ? []
        : [{ ...target, first: bounds[0], last: bounds[1], to }]
    })
  })
}

const isV3 = Schema.is(
  Schema.Struct({
    $meta: Schema.Struct({
      schema_version: Schema.String.check(
        Schema.isPattern(/^3\.\d+(?:\.\d+)?$/),
      ),
    }),
  }),
)

/** What AniBridge says of each entry of the three sites, by `site:id`. */
const readMappings = (mappings: unknown) => {
  if (!isV3(mappings)) return undefined
  const ranges = new Map<string, ReadonlyArray<AnimeRange>>()
  for (const [descriptor, targets] of Object.entries(mappings)) {
    const source = targetOf(descriptor)
    if (source === undefined || !isRangedSite(source.provider)) continue
    const spans = rangesOf(targets)
    if (spans.length > 0) ranges.set(`${source.provider}:${source.id}`, spans)
  }
  // A file with only links between anime sites provides no title or season.
  for (const spans of ranges.values())
    if (spans.some(({ provider }) => !isRangedSite(provider))) return ranges
  return undefined
}

interface Draft {
  readonly format: string | null
  readonly ids: Partial<Record<AnimeSite, number>>
  /** Fribb's tconsts. */
  readonly titles: ReadonlyArray<string>
}

const FORMAT = { film: 'MOVIE', series: 'TV' } as const

/** Whether the entry is one of the show's seasons, by its format or its ranges, and not a special of it. */
export const isRegular = ({
  format,
  ranges,
}: Pick<Kept, 'format' | 'ranges'>) => {
  const shows = Object.values(ranges)
    .flat()
    .filter(({ season }) => season !== null)
  return shows.length === 0
    ? format === FORMAT.series
    : shows.some(({ season }) => season! > 0)
}

export const isFilm = ({ format }: Pick<Kept, 'format'>) =>
  format === FORMAT.film

const isId = Schema.is(Schema.Int.check(Schema.isGreaterThan(0)))

const draftOf = (row: unknown): Draft => {
  const ids: Draft['ids'] = {}
  for (const site of ANIME_SITES) {
    const id = field(row, `${site}_id`)
    if (isId(id)) ids[site] = id
  }
  return {
    format: jsonText(field(row, 'type')) || null,
    ids,
    titles: list(field(row, 'imdb_id')).filter(
      (id): id is string => typeof id === 'string' && /^tt\d+$/.test(id),
    ),
  }
}

type Ranges = NonNullable<ReturnType<typeof readMappings>>

const isList = Schema.is(
  Schema.NonEmptyArray(Schema.Record(Schema.String, Schema.Unknown)),
)

const readList = (body: unknown, ranges: Ranges) => {
  if (!isList(body)) return undefined
  const drafts = body
    .map(draftOf)
    .filter(({ ids }) => Object.keys(ids).length > 0)
  // Fribb can supply just the ids when AniBridge already maps that entry.
  return drafts.some(
    ({ ids, titles }) =>
      titles.length > 0 ||
      (Object.keys(ids).length > 1 &&
        RANGED_SITES.some((site) => ranges.has(`${site}:${ids[site]}`))),
  )
    ? drafts
    : undefined
}

/** The entries of `site` AniBridge says are the one of `key`. */
const linked = (ranges: Ranges, key: string, site: RangedSite) => [
  ...new Set(
    (ranges.get(key) ?? [])
      .filter(({ provider }) => provider === site)
      .map(({ id }) => Number(id)),
  ),
]

/** Fribb's entries, without a MAL id that AniBridge gives to another AniList entry, then the ones only AniBridge has,
 * each joined to the entry of the other sites it is linked to when that one lacks its site. */
const joinIds = (rows: ReadonlyArray<Draft>, ranges: Ranges) => {
  const byId = new Map<string, Draft>()
  const drafts: Draft[] = []
  const add = (draft: Draft) => {
    drafts.push(draft)
    for (const site of ANIME_SITES)
      if (draft.ids[site] !== undefined)
        byId.set(`${site}:${draft.ids[site]}`, draft)
  }
  for (const draft of rows) {
    const { anilist, mal } = draft.ids
    const known =
      anilist === undefined ? [] : linked(ranges, `anilist:${anilist}`, 'mal')
    if (mal === undefined || known.length === 0 || known.includes(mal))
      add(draft)
    else {
      const { mal: _, ...ids } = draft.ids
      add({ ...draft, ids })
      add({ ...draft, ids: { mal } })
    }
  }
  for (const key of ranges.keys()) {
    if (byId.has(key)) continue
    const [site, id] = key.split(':') as [RangedSite, string]
    const other = RANGED_SITES.flatMap((at) =>
      linked(ranges, key, at).flatMap((n) => byId.get(`${at}:${n}`) ?? []),
    ).find(({ ids }) => ids[site] === undefined)
    if (other === undefined)
      add({ format: null, ids: { [site]: Number(id) }, titles: [] })
    else {
      other.ids[site] = Number(id)
      byId.set(key, other)
    }
  }
  return drafts
}

/** AniBridge's tconsts, and Fribb's when the entry is a season of a show: for a film or a special, Fribb often names the
 * show, or all of its films. Of two films AniBridge gives the same episode, it is the one Fribb has too. */
const titlesOf = (
  { format, titles }: Draft,
  ranges: Kept['ranges'],
): ReadonlyArray<string> => {
  const own = Object.values(ranges)
    .flat()
    .filter(({ provider }) => provider.startsWith('imdb_'))
  const ids = [...new Set(own.map(({ id }) => id))]
  if (ids.length === 0) return [...new Set(titles)]
  if (!isFilm({ format }) && isRegular({ format, ranges }))
    return [...new Set([...ids, ...titles])]
  const both = ids.filter((id) => titles.includes(id))
  return both.length === 1 && new Set(own.map(({ first }) => first)).size === 1
    ? both
    : ids
}

const seasonKey = (provider: string, show: string, season: number) =>
  `${provider}:${show}:${season}`

/** The one tconst of each TMDB and TheTVDB show whose seasons the entries with one are. */
const titlesOfShows = (entries: ReadonlyArray<Kept>) => {
  const shows = new Map<string, Set<string>>()
  for (const { titles, ranges, format } of entries) {
    if (titles.length !== 1 || isFilm({ format })) continue
    for (const { provider, id, season } of Object.values(ranges).flat())
      if (season !== null && season > 0) {
        const key = `${provider}:${id}`
        shows.set(key, (shows.get(key) ?? new Set()).add(titles[0]!))
      }
  }
  return new Map(
    [...shows].flatMap(([key, titles]) =>
      titles.size === 1 ? [[key, [...titles]] as const] : [],
    ),
  )
}

const lastOf = (segment: string) => boundsOf(segment)?.[1] ?? null

/** The seasons whose numbers the ranges cover from the first to the last, with no hole and no open end. */
const knownSeasons = (entries: ReadonlyArray<Kept>) => {
  const spans = new Map<string, Array<readonly [number, number] | null>>()
  for (const { ranges } of entries)
    for (const { provider, id, season, to } of Object.values(ranges).flat()) {
      if (season === null || season === 0) continue
      const key = seasonKey(provider, id, season)
      const known = spans.get(key) ?? []
      spans.set(key, known)
      for (const segment of to.split('|')[0]!.split(',')) {
        const last = lastOf(segment)
        known.push(last === null ? null : [boundsOf(segment)![0], last])
      }
    }
  const seasons = new Map<string, KnownSeason>()
  for (const [key, known] of spans) {
    const closed = known.filter((span) => span !== null)
    if (closed.length < known.length) continue
    closed.sort(([a], [b]) => a - b)
    const first = closed[0]![0]
    let last = first - 1
    const whole = closed.every(([from, to]) => {
      const follows = from <= last + 1
      last = Math.max(last, to)
      return follows
    })
    if (whole) seasons.set(key, { first, last })
  }
  return seasons
}

const joinMap = (known: Ranges, rows: ReadonlyArray<Draft>): JoinedMap => {
  const entries = joinIds(rows, known).map((draft): Kept => {
    const ranges: Partial<Record<RangedSite, ReadonlyArray<AnimeRange>>> = {}
    for (const site of RANGED_SITES) {
      const own = known.get(`${site}:${draft.ids[site]}`)
      if (own !== undefined && own.length > 0) ranges[site] = own
    }
    return {
      format: draft.format,
      ids: draft.ids,
      titles: titlesOf(draft, ranges),
      ranges,
    }
  })
  const shows = titlesOfShows(entries)
  return {
    entries: entries.map((entry) => {
      if (entry.titles.length > 0) return entry
      const found = new Set(
        Object.values(entry.ranges)
          .flat()
          .filter(({ season }) => season !== null && season > 0)
          .flatMap(({ provider, id }) => shows.get(`${provider}:${id}`) ?? []),
      )
      return found.size === 1 ? { ...entry, titles: [...found] } : entry
    }),
    seasons: knownSeasons(entries),
  }
}

// The store

/** Goes up when the join or the tables change, so the map of the day is made again. */
const FORMAT_VERSION = 1

const TABLES = ['entries', 'ids', 'titles', 'seasons'] as const

const SCHEMA = `
CREATE TABLE IF NOT EXISTS anime_entries (
    entry INTEGER PRIMARY KEY,
    body  TEXT NOT NULL -- an AnimeEntry
);
CREATE TABLE IF NOT EXISTS anime_ids (
    site  TEXT NOT NULL,
    id    INTEGER NOT NULL,
    entry INTEGER NOT NULL,
    PRIMARY KEY (site, id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS anime_titles (
    title TEXT NOT NULL,
    entry INTEGER NOT NULL,
    PRIMARY KEY (title, entry)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS anime_seasons (
    provider TEXT NOT NULL,
    show     TEXT NOT NULL,
    season   INTEGER NOT NULL,
    first    INTEGER NOT NULL,
    last     INTEGER NOT NULL,
    PRIMARY KEY (provider, show, season)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS anime_map (
    one        INTEGER PRIMARY KEY CHECK (one = 1),
    version    INTEGER NOT NULL,
    fetched_on TEXT NOT NULL,
    entries    INTEGER NOT NULL
);
`

/** How long a write waits for another process's lock. */
const BUSY_TIMEOUT_MS = 5000

const openFile = (path: string): DatabaseSync => {
  mkdirSync(dirname(path), { recursive: true })
  const opened = new DatabaseSync(path, { timeout: BUSY_TIMEOUT_MS })
  try {
    opened.exec('PRAGMA journal_mode = WAL')
    opened.exec(SCHEMA)
  } catch (error) {
    opened.close()
    throw error
  }
  return opened
}

/** The map kept: of which day, and how many entries it has. */
export interface AnimeMapState {
  readonly fetchedOn: string
  readonly entries: number
}

const stateOf = (db: DatabaseSync) => {
  const row = db.prepare('SELECT * FROM anime_map').get()
  return row === undefined
    ? undefined
    : {
        current: Number(row['version']) === FORMAT_VERSION,
        fetchedOn: String(row['fetched_on']),
        entries: Number(row['entries']),
      }
}

const writeMap = (db: DatabaseSync, map: JoinedMap, today: string) => {
  db.exec('BEGIN IMMEDIATE')
  try {
    for (const table of TABLES) db.exec(`DELETE FROM anime_${table}`)
    const entry = db.prepare('INSERT INTO anime_entries VALUES (?, ?)')
    const id = db.prepare('INSERT INTO anime_ids VALUES (?, ?, ?)')
    const title = db.prepare('INSERT INTO anime_titles VALUES (?, ?)')
    map.entries.forEach((kept, n) => {
      entry.run(n, JSON.stringify(kept))
      for (const [site, number] of Object.entries(kept.ids))
        id.run(site, number, n)
      for (const tconst of kept.titles) title.run(tconst, n)
    })
    const season = db.prepare(
      'INSERT INTO anime_seasons VALUES (?, ?, ?, ?, ?)',
    )
    for (const [key, { first, last }] of map.seasons) {
      const [provider = '', show = '', number = ''] = key.split(':')
      season.run(provider, show, Number(number), first, last)
    }
    db.prepare('INSERT OR REPLACE INTO anime_map VALUES (1, ?, ?, ?)').run(
      FORMAT_VERSION,
      today,
      map.entries.length,
    )
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

const readerOf = (db: DatabaseSync): AnimeMapReader => {
  const entryOf = (row: Record<string, unknown>): AnimeEntry => ({
    entry: Number(row['entry']),
    ...(JSON.parse(String(row['body'])) as Kept),
  })
  return {
    entry: (site, id) => {
      const row = db
        .prepare(
          'SELECT e.* FROM anime_ids i JOIN anime_entries e USING (entry) WHERE i.site = ? AND i.id = ?',
        )
        .get(site, id)
      return row === undefined ? undefined : entryOf(row)
    },
    entriesOf: (title) =>
      db
        .prepare(
          'SELECT e.* FROM anime_titles t JOIN anime_entries e USING (entry) WHERE t.title = ? ORDER BY entry',
        )
        .all(title)
        .map(entryOf),
    seasons: (provider, show) =>
      new Map(
        db
          .prepare(
            'SELECT season, first, last FROM anime_seasons WHERE provider = ? AND show = ? ORDER BY season',
          )
          .all(provider, show)
          .map((row) => [
            Number(row['season']),
            { first: Number(row['first']), last: Number(row['last']) },
          ]),
      ),
  }
}

type StoreError = EngineError | SqliteError

export class AnimeMapStore extends Context.Service<
  AnimeMapStore,
  {
    /** `question` on the last good map; undefined before the first one. */
    readonly read: <A>(
      question: (map: AnimeMapReader) => A,
    ) => Effect.Effect<A | undefined, StoreError>
    /** The map kept, and whether this code made it. */
    readonly state: Effect.Effect<
      (AnimeMapState & { readonly current: boolean }) | undefined,
      StoreError
    >
    readonly write: (
      map: JoinedMap,
      today: string,
    ) => Effect.Effect<void, StoreError>
  }
>()('@filmes/engine/catalog/AnimeMapStore') {
  static readonly layer: Layer.Layer<AnimeMapStore, never, Environment> =
    Layer.effect(
      AnimeMapStore,
      Effect.gen(function* () {
        const environment = yield* Environment
        let db: DatabaseSync | undefined
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            db?.close()
            db = undefined
          }),
        )
        const withFile = <A>(question: (db: DatabaseSync) => A) =>
          Effect.flatMap(environment.path('cache'), (path) =>
            Effect.try({
              try: () => question((db ??= openFile(path))),
              catch: (cause) =>
                new SqliteError({
                  message:
                    cause instanceof Error ? cause.message : String(cause),
                  cause,
                }),
            }),
          )
        return AnimeMapStore.of({
          read: (question) =>
            withFile((opened) =>
              stateOf(opened)?.current === true
                ? question(readerOf(opened))
                : undefined,
            ),
          state: withFile(stateOf),
          write: (map, today) =>
            withFile((opened) => writeMap(opened, map, today)),
        })
      }),
    )
}

// The daily download

const ANIME_FILES = { folder: 'anime', id: 'anime', notFound: null }

const FILES = {
  mappings:
    'https://github.com/anibridge/anibridge-mappings/releases/download/v3/mappings.min.json',
  'anime-lists':
    'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json',
} as const

const missing = (file: string, why: string) =>
  Effect.fail(
    engineError(
      'source_unavailable',
      `mapa de anime: ${file} não veio (${why})`,
    ),
  )

const download = <A>(
  file: keyof typeof FILES,
  read: (body: unknown) => A | undefined,
) =>
  Effect.gen(function* () {
    const transport = yield* Transport
    const body = yield* transport.answer(
      ANIME_FILES,
      file,
      getJsonFile(FILES[file]),
    )
    const parsed = read(body)
    if (parsed !== undefined) return parsed
    return yield* missing(file, body === null ? 'HTTP 404' : 'outro formato')
  }).pipe(
    Effect.catchTag('SourceFailure', (failure) =>
      missing(file, mapDownloadFailure(failure)),
    ),
  )

/** Makes the map of the day from the two files, unless it is already there. When one of them fails, the map stays as it
 * was and the error says which and why. */
export const updateAnimeMap: Effect.Effect<
  AnimeMapState & { readonly updated: boolean },
  StoreError,
  AnimeMapStore | Transport | Run
> = Effect.gen(function* () {
  const { today } = yield* Run
  const store = yield* AnimeMapStore
  const kept = yield* store.state
  if (kept?.current === true && kept.fetchedOn === today)
    return { fetchedOn: today, entries: kept.entries, updated: false }
  const mappings = yield* download('mappings', readMappings)
  const rows = yield* download('anime-lists', (body) =>
    readList(body, mappings),
  )
  // Each step holds the process for a moment: the requests go in between.
  yield* Effect.yieldNow
  const map = joinMap(mappings, rows)
  yield* Effect.yieldNow
  if (!map.entries.some(({ titles }) => titles.length > 0))
    return yield* engineError(
      'source_unavailable',
      'mapa de anime: mappings e anime-lists sem vínculo com o IMDb',
    )
  yield* store.write(map, today)
  return { fetchedOn: today, entries: map.entries.length, updated: true }
})
