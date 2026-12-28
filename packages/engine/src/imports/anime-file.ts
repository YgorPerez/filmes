import { isDeepStrictEqual } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { Effect } from 'effect'
import {
  readAnimeXml,
  Refused,
  refuse,
  large,
  broken,
  LIMIT,
  date,
} from './anime-xml.ts'
import { DataStore, ENGINE_AUTHOR, type Author } from '../data/DataStore.ts'
import { isMapping } from '../data/yaml.ts'
import { SERVICE_NAMES } from '../sources/service-ids.ts'
import { InImportPreview } from './preview.ts'
import { storeImport } from './stored.ts'
import { resolvePerson, savePerson } from '../people/people.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import {
  readServiceList,
  readUnmatched,
  type PlacedEntry,
  type ServiceEntry,
} from './service-list.ts'
import { noteFile, wakeAfterFile } from './mal-send.ts'
import { matchEntries, type Match } from './service-match.ts'
import { bringEntries } from './service-sync.ts'
import { whole } from './service-titles.ts'

function unpack(content: Uint8Array) {
  if (content.length > LIMIT) refuse(large)
  if (content[0] !== 31 || content[1] !== 139) return content
  try {
    return gunzipSync(content, { maxOutputLength: LIMIT })
  } catch (error) {
    return refuse(
      error instanceof RangeError ? large : 'O arquivo gzip está danificado.',
      error instanceof RangeError ? 'anime_large' : 'anime_gzip',
    )
  }
}

function fileEntry(
  site: 'mal' | 'anilist',
  id: number,
  since: string,
  state: NonNullable<ServiceEntry['state']>,
  progress: number,
  started: string | undefined,
  finished: string | undefined,
  rating: number,
  rewatches: number,
  rewatching: boolean,
): ServiceEntry {
  const stateAt = finished ?? started
  return {
    key: site + ':' + id,
    ids: { [site]: String(id) },
    via: 'file',
    anime: true,
    kind: 'show',
    since,
    state,
    ...(started && { started }),
    ...(finished && { finished }),
    ...(stateAt && { stateAt }),
    ...(rating && { rating }),
    rewatches,
    rewatching,
    watched: Array.from({ length: progress }, (_, i) => ({
      season: 1,
      number: i + 1,
      at:
        i === progress - 1 && finished
          ? finished
          : i === 0
            ? (started ?? null)
            : null,
    })),
  }
}

// AniList's GDPR download, not a GraphQL response. Field names and status
// codes follow whoswhip/anilyzer src/lib/types/gdpr/{list,enums}.ts.
const invalidJson = 'O JSON não é uma lista válida do AniList.'
const aniStates = [
  'watching',
  'planned',
  'completed',
  'left',
  'paused',
  'watching',
] as const
function aniDate(value: unknown) {
  if (value == null || value === 0) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value)) return refuse()
  const digits = String(value).padStart(8, '0')
  return date(
    digits.slice(0, 4) + '-' + digits.slice(4, 6) + '-' + digits.slice(6),
  )
}

function scoreOf(value: unknown) {
  if (value == null) return 0
  const score =
    typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value)
      ? Number(value)
      : value
  if (
    typeof score !== 'number' ||
    !Number.isFinite(score) ||
    score < 0 ||
    score > 100
  )
    return refuse()
  return score
}

function aniScale(
  rows: Record<string, unknown>[],
  type: number | undefined,
  choice: unknown,
) {
  // Older downloads omit the setting. Only a score above ten
  // disambiguates the scale without asking.
  const declared =
    type !== undefined && Number.isInteger(type)
      ? [100, 10, 10, 5, 3][type]
      : undefined
  let highest = 0
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return refuse()
    if (row.series_type === 0) highest = Math.max(highest, scoreOf(row.score))
  }
  const selected =
    typeof choice === 'string' && ['3', '5', '10', '100'].includes(choice)
      ? Number(choice)
      : undefined
  const scale = declared ?? (highest > 10 ? 100 : selected)
  if (!declared && scale && highest > scale)
    refuse(
      'Há notas acima dessa escala. Escolha uma escala maior.',
      'anime_scale',
    )
  if (highest && !scale)
    refuse('Qual era a escala das suas notas no AniList?', 'anime_scale')
  return scale
}

function aniCount(value: unknown) {
  if (value == null) return 0
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? value
    : refuse()
}

function parseAniList(text: string, today: string, choice: unknown) {
  const data = JSON.parse(text) as {
    user?: { score_type?: number }
    lists?: Record<string, unknown>[]
  }
  const rows = data?.lists
  if (!Array.isArray(rows)) return refuse()
  if (rows.length > 20000) refuse(large)
  if (!rows.length) refuse('A lista está vazia.', 'anime_empty')
  const scale = aniScale(rows, data.user?.score_type, choice)
  let manga = 0,
    room = 100000
  const entries = new Map<string, ServiceEntry>()
  for (const row of rows) {
    if (row.series_type === 1) {
      manga++
      continue
    }
    const id = aniCount(row.series_id)
    if (row.series_type !== 0 || !id || id > 2147483647) return refuse()
    const state =
      typeof row.status === 'number' ? aniStates[row.status] : undefined
    if (!state) return refuse()
    const progress = aniCount(row.progress)
    const repeats = aniCount(row.repeat)
    if (progress > room || repeats > 100000) refuse(large)
    room -= progress
    const score = scoreOf(row.score)
    if (score > (scale ?? 100)) return refuse()
    const rating =
      score && scale ? Math.max(1, Math.round((score * 10) / scale)) : 0
    const item = fileEntry(
      'anilist',
      id,
      today,
      state,
      progress,
      aniDate(row.started_on),
      aniDate(row.finished_on),
      rating,
      repeats,
      row.status === 5,
    )
    if (entries.has(item.key)) refuse()
    entries.set(item.key, item)
  }
  return { service: 'anilist' as const, entries: [...entries.values()], manga }
}

function parse(content: Uint8Array, today: string, choice: unknown) {
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(unpack(content))
  if (xml.trimStart().startsWith('{')) {
    if (content[0] === 31) refuse(invalidJson, 'anime_json')
    try {
      return parseAniList(xml, today, choice)
    } catch (error) {
      if (error instanceof Refused && error.reason !== 'anime_xml') throw error
      return refuse(invalidJson, 'anime_json')
    }
  }
  const list = readAnimeXml(xml)
  return {
    ...list,
    entries: list.entries.map((row) =>
      fileEntry(
        'mal',
        row.id,
        today,
        row.state,
        row.progress,
        row.started,
        row.finished,
        row.rating,
        row.rewatches,
        row.rewatching,
      ),
    ),
  }
}

/** A file may predate the last one or describe a rewatch. Keep the union
 * of the entry's numbered episodes, including those still waiting for a
 * match. A missing date in one export does not erase a known day. */
function withHistory(
  entry: ServiceEntry,
  previous: ServiceEntry | undefined,
): ServiceEntry {
  if (!previous) return entry
  const watches = new Map(
    previous.watched.map((watch) => [watch.number, watch]),
  )
  for (const watch of entry.watched) {
    const known = watches.get(watch.number)
    if (!known || watch.at !== null) watches.set(watch.number, watch)
  }
  return {
    ...entry,
    since: previous.since,
    watched: [...watches.values()].sort(
      (a, b) => (a.number ?? 0) - (b.number ?? 0),
    ),
  }
}

/** The file now spans more than one show. Keep the earlier placement
 * exactly as it was, without assigning the new watches or the score to
 * either show. A first import still waits for the whole entry. */
function placeFile(
  entry: ServiceEntry,
  match: Match,
  previous: PlacedEntry | undefined,
) {
  if (
    !previous ||
    previous.as !== 'show' ||
    match.kind === 'adult' ||
    match.placed !== null ||
    match.left?.reason !== 'several_titles'
  )
    return { entry, match }
  const watched = previous.watched.filter((watch) => watch.episodes?.length)
  if (!watched.length) return { entry, match }
  const known = new Set(watched.map((watch) => watch.number))
  const pending = entry.watched.filter((watch) => !known.has(watch.number))
  return {
    entry: whole(previous, undefined)!,
    match: {
      ...match,
      placed: { title: previous.title, as: previous.as, watched },
      left: pending.length ? { ...match.left, watched: pending } : null,
    },
  }
}

const historyOf = Effect.fnUntraced(function* (slug: string, service: string) {
  const files = (yield* readServiceList(slug, service)).filter(
    (entry) => entry.via === 'file',
  )
  const waiting = (yield* readUnmatched(slug)).filter(
    (one) => one.service === service && one.entry.via === 'file',
  )
  return { files, waiting }
})

export const importAnimeFile = Effect.fnUntraced(function* (input: {
  person: string
  content: Uint8Array
  scale?: unknown
  author?: Author
}) {
  const { today } = yield* Run
  const parsed = yield* Effect.try({
    try: () => parse(input.content, today, input.scale),
    catch: (error) =>
      engineError(
        'invalid_file',
        error instanceof Refused ? error.message : broken,
        error instanceof Refused ? error.reason : 'anime_xml',
      ),
  })
  const person = yield* resolvePerson(input.person)
  const author = input.author ?? ENGINE_AUTHOR
  const preview = yield* InImportPreview
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = yield* tryImport(person.slug, author, parsed)
    if (result !== null) {
      if (parsed.service === 'myanimelist') yield* wakeAfterFile(person.slug)
      return result
    }
    if (preview) break
  }
  return yield* engineError(
    'update_failed',
    'A lista mudou durante a importação. Confira a prévia de novo.',
  )
})

const tryImport = Effect.fnUntraced(function* (
  slug: string,
  author: Author,
  { service, entries, manga }: ReturnType<typeof parse>,
) {
  const snapshot = yield* historyOf(slug, service)
  const { waiting } = snapshot
  const old = new Map(snapshot.files.map((entry) => [entry.key, entry]))
  const incoming = new Set(entries.map((e) => e.key))
  const leftByKey = new Map(waiting.map((one) => [one.entry.key, one]))
  // Give previous misses another chance, including partially placed shows.
  const again = waiting
    .filter((one) => !incoming.has(one.entry.key))
    .map((one) => whole(old.get(one.entry.key), one)!)
  const asked = [
    ...entries.map((entry) =>
      withHistory(entry, whole(old.get(entry.key), leftByKey.get(entry.key))),
    ),
    ...again,
  ]
  const matches = yield* matchEntries(asked, author)
  const placing = asked.map((entry, i) =>
    placeFile(entry, matches[i]!, old.get(entry.key)),
  )
  const reported = placing.slice(0, entries.length)
  const kept = reported.filter(
    ({ match }) => match.kind === 'kept' && match.placed !== null,
  )
  const store = yield* DataStore
  const brought = yield* store.transaction(
    { author, message: 'import ' + service + ' list' },
    (db) =>
      Effect.gen(function* () {
        // The lookup above can take time. Retry outside the transaction if a
        // file was added or removed while we waited, even on another device.
        const current = yield* resolvePerson(slug)
        if (
          !isDeepStrictEqual(snapshot, yield* historyOf(current.slug, service))
        )
          return null
        const counts = yield* bringEntries(
          db,
          current,
          service,
          'file',
          placing,
        )
        if (service === 'myanimelist')
          yield* noteFile(db, current.slug, entries, matches)
        // One removable list per site, independent of a connection to that site.
        const { files, waiting: left } = yield* historyOf(current.slug, service)
        const prior = current.imports
          .filter(isMapping)
          .find((record) => record.get('kind') === service)
        const previous = prior?.get('file')
        if (files.length || left.length) {
          const ordered = [...files, ...left.map((one) => one.entry)].sort(
            (a, b) => a.key.localeCompare(b.key),
          )
          const copy = Buffer.from(JSON.stringify(ordered))
          const saved = yield* storeImport(
            current,
            service,
            SERVICE_NAMES[service],
            copy,
            'json',
          )
          if (!prior || previous === saved.file) return counts
          yield* savePerson({
            ...saved.person,
            imports: saved.person.imports.filter((record) => record !== prior),
          })
        } else if (prior)
          yield* savePerson({
            ...current,
            imports: current.imports.filter((record) => record !== prior),
          })
        if (typeof previous === 'string') yield* store.remove(previous)
        return counts
      }),
  )
  if (brought === null) return null
  return {
    service,
    matched: kept.length,
    episodes: brought.episodes,
    manga,
    adult: reported.filter(({ match }) => match.kind === 'adult').length,
    outside: reported.filter(
      ({ match }) => match.kind === 'kept' && match.left !== null,
    ).length,
    rewatches: kept.reduce(
      (total, { entry }) => total + (entry.rewatches ?? 0),
      0,
    ),
    rewatching: kept.filter(({ entry }) => entry.rewatching).length,
  }
})
