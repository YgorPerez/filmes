import { isDeepStrictEqual } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { Effect } from 'effect'
import { SaxesParser } from 'saxes'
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
import { matchEntries, type Match } from './service-match.ts'
import { bringEntries, whole } from './service-sync.ts'

// Kitsu's ListSync::MyAnimeList::XmlGenerator::Row uses MAL numbers too.
// Keep only structured fields. Even a title with no match could be adult.
const LIMIT = 20 * 1024 * 1024
const large =
  'A lista é grande demais. O limite é 20 MB, 20 mil títulos e 100 mil episódios.'
const broken = 'O XML não é uma lista válida do MyAnimeList ou do Kitsu.'
class Refused extends Error {
  readonly reason:
    | 'anime_scale'
    | 'anime_json'
    | 'anime_xml'
    | 'anime_gzip'
    | 'anime_large'
    | 'anime_entities'
    | 'anime_empty'
  constructor(message: string, reason: Refused['reason']) {
    super(message)
    this.reason = reason
  }
}
const refuse = (
  message = broken,
  reason: Refused['reason'] = message === large ? 'anime_large' : 'anime_xml',
): never => {
  throw new Refused(message, reason)
}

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

const states = new Map<string, NonNullable<ServiceEntry['state']>>([
  ['1', 'watching'],
  ['watching', 'watching'],
  ['2', 'completed'],
  ['completed', 'completed'],
  ['3', 'paused'],
  ['onhold', 'paused'],
  ['4', 'left'],
  ['dropped', 'left'],
  ['6', 'planned'],
  ['plantowatch', 'planned'],
])
const count = (raw: string | undefined, max = 100000) => {
  if (!raw) return 0
  if (!/^\d+$/.test(raw)) refuse()
  const n = Number(raw)
  if (n > max) refuse(max === 100000 ? large : broken)
  return n
}
function date(raw: string | undefined) {
  if (!raw || raw === '0000-00-00') return undefined
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) refuse()
  // Validate known components against a leap year and a 31-day month
  // when either is absent. The placeholders never enter the history.
  const [year, month, day] = raw.split('-')
  const candidate = [
    year === '0000' ? '2000' : year,
    month === '00' ? '01' : month,
    day === '00' ? '01' : day,
  ].join('-')
  const parsed = new Date(candidate)
  if (
    !Number.isFinite(parsed.valueOf()) ||
    !parsed.toISOString().startsWith(candidate)
  )
    refuse()
  return candidate === raw ? raw : undefined
}

function entry(
  fields: Map<string, string>,
  since: string,
  room: number,
): ServiceEntry {
  const id = count(fields.get('series_animedb_id'), 2147483647)
  if (!id) refuse()
  const state =
    states.get(
      (fields.get('my_status') ?? '').toLowerCase().replaceAll(/[ -]/g, ''),
    ) ?? refuse()
  const progress =
    count(fields.get('my_watched_episodes')) ||
    (state === 'completed' ? count(fields.get('series_episodes')) : 0)
  if (progress > room) refuse(large)
  const started = date(fields.get('my_start_date'))
  const finished = date(fields.get('my_finish_date'))
  const rating = count(fields.get('my_score'), 10)
  const rewatches = count(fields.get('my_times_watched'))
  const rewatching = count(fields.get('my_rewatching'), 1) === 1
  return fileEntry(
    'mal',
    id,
    since,
    state,
    progress,
    started,
    finished,
    rating,
    rewatches,
    rewatching,
  )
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
  if (/<!DOCTYPE|<!ENTITY/i.test(xml))
    refuse(
      'O XML contém declarações de entidades ou de tipo de documento, que não são permitidas.',
      'anime_entities',
    )
  const parser = new SaxesParser()
  let depth = 0,
    group = '',
    value = '',
    manga = 0,
    room = 100000
  let kitsu = false
  const fields = new Map<string, string>()
  const entries = new Map<string, ServiceEntry>()
  parser.on('attribute', () => refuse())
  parser.on('opentag', ({ name }) => {
    depth++
    if ((depth === 1 && name !== 'myanimelist') || depth > 3) refuse()
    if (depth === 2) {
      if (!['myinfo', 'anime', 'manga'].includes(name)) refuse()
      group = name
      fields.clear()
    }
    value = ''
  })
  const append = (text: string) => {
    if (depth < 3 && text.trim()) refuse()
    if (value.length + text.length > 65536) refuse(large)
    value += text
  }
  parser.on('text', append)
  parser.on('cdata', append)
  parser.on('closetag', ({ name }) => {
    if (depth === 3) {
      if (fields.has(name) || fields.size >= 128) refuse()
      fields.set(name, value.trim())
    } else if (depth === 2) {
      if (group === 'myinfo')
        kitsu = fields.size === 1 && fields.has('user_export_type')
      if (group === 'manga') manga++
      if (group === 'anime') {
        const item = entry(fields, today, room)
        if (entries.has(item.key)) refuse()
        entries.set(item.key, item)
        room -= item.watched.length
      }
      if (entries.size + manga > 20000) refuse(large)
    }
    value = ''
    depth--
  })
  parser.write(xml).close()
  if (!entries.size && !manga) refuse('A lista está vazia.', 'anime_empty')
  return {
    service: kitsu ? ('kitsu' as const) : ('myanimelist' as const),
    entries: [...entries.values()],
    manga,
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
    if (result !== null) return result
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
