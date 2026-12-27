import { gunzipSync } from 'node:zlib'
import { Effect } from 'effect'
import { SaxesParser } from 'saxes'
import { DataStore, ENGINE_AUTHOR, type Author } from '../data/DataStore.ts'
import { isMapping } from '../data/yaml.ts'
import { SERVICE_NAMES } from '../sources/service-ids.ts'
import { storeImport } from './stored.ts'
import { resolvePerson, savePerson } from '../people/people.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import {
  readServiceList,
  readUnmatched,
  type ServiceEntry,
} from './service-list.ts'
import { matchEntries } from './service-match.ts'
import { bringEntries, whole } from './service-sync.ts'

// Kitsu's ListSync::MyAnimeList::XmlGenerator::Row uses MAL numbers too.
// Keep only structured fields. Even a title with no match could be adult.
const LIMIT = 20 * 1024 * 1024
const large =
  'A lista é grande demais. O limite é 20 MB, 20 mil títulos e 100 mil episódios.'
const broken = 'O XML não é uma lista válida do MyAnimeList ou do Kitsu.'
class Refused extends Error {
  readonly reason:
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
  if (raw.endsWith('-00')) return undefined
  const day = new Date(raw)
  if (!Number.isFinite(day.valueOf()) || !day.toISOString().startsWith(raw))
    refuse()
  return raw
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
  const stateAt = finished ?? started
  return {
    key: 'mal:' + id,
    ids: { mal: String(id) },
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

function parse(content: Uint8Array, today: string) {
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(unpack(content))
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

export const importAnimeFile = Effect.fnUntraced(function* (input: {
  person: string
  content: Uint8Array
  author?: Author
}) {
  const { today } = yield* Run
  const { service, entries, manga } = yield* Effect.try({
    try: () => parse(input.content, today),
    catch: (error) =>
      engineError(
        'invalid_file',
        error instanceof Refused ? error.message : broken,
        error instanceof Refused ? error.reason : 'anime_xml',
      ),
  })
  const person = yield* resolvePerson(input.person)
  const author = input.author ?? ENGINE_AUTHOR
  const old = new Map(
    (yield* readServiceList(person.slug, service))
      .filter((e) => e.via === 'file')
      .map((e) => [e.key, e]),
  )
  const waiting = (yield* readUnmatched(person.slug)).filter(
    (one) => one.service === service && one.entry.via === 'file',
  )
  const incoming = new Set(entries.map((e) => e.key))
  const since = new Map(waiting.map(({ entry }) => [entry.key, entry.since]))
  // Give previous misses another chance, including partially placed shows.
  const again = waiting
    .filter((one) => !incoming.has(one.entry.key))
    .map((one) => whole(old.get(one.entry.key), one)!)
  const asked = [...entries, ...again]
  const matches = yield* matchEntries(asked, author)
  const placing = asked.map((entry, i) => ({
    entry: {
      ...entry,
      since: old.get(entry.key)?.since ?? since.get(entry.key) ?? entry.since,
    },
    match: matches[i]!,
  }))
  const kept = placing
    .slice(0, entries.length)
    .filter(({ match }) => match.kind === 'kept' && match.placed !== null)
  const store = yield* DataStore
  const brought = yield* store.transaction(
    { author, message: 'import ' + service + ' list' },
    (db) =>
      Effect.gen(function* () {
        const current = yield* resolvePerson(input.person)
        const counts = yield* bringEntries(
          db,
          current,
          service,
          'file',
          placing,
        )
        // One removable list per site, independent of a connection to that site.
        const files = (yield* readServiceList(current.slug, service)).filter(
          (entry) => entry.via === 'file',
        )
        const left = (yield* readUnmatched(current.slug)).filter(
          (one) => one.service === service && one.entry.via === 'file',
        )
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
  return {
    service,
    matched: kept.length,
    episodes: brought.episodes,
    manga,
    adult: matches
      .slice(0, entries.length)
      .filter((match) => match.kind === 'adult').length,
    outside: matches
      .slice(0, entries.length)
      .filter((match) => match.kind === 'kept' && match.left !== null).length,
    rewatches: kept.reduce(
      (total, { entry }) => total + (entry.rewatches ?? 0),
      0,
    ),
    rewatching: kept.filter(({ entry }) => entry.rewatching).length,
  }
})
