import { SaxesParser } from 'saxes'
import type { ServiceEntry } from './service-list.ts'

// Kitsu's ListSync::MyAnimeList::XmlGenerator::Row uses MAL numbers too.
// Keep only structured fields. Even a title with no match could be adult.
export const LIMIT = 20 * 1024 * 1024
export const large =
  'A lista é grande demais. O limite é 20 MB, 20 mil títulos e 100 mil episódios.'
export const broken = 'O XML não é uma lista válida do MyAnimeList ou do Kitsu.'
export class Refused extends Error {
  readonly reason:
    | 'anime_scale'
    | 'anime_json'
    | 'anime_xml'
    | 'anime_gzip'
    | 'anime_large'
    | 'anime_entities'
    | 'anime_empty'
    | 'anime_manga'
  constructor(message: string, reason: Refused['reason']) {
    super(message)
    this.reason = reason
  }
}
export const refuse = (
  message = broken,
  reason: Refused['reason'] = message === large ? 'anime_large' : 'anime_xml',
): never => {
  throw new Refused(message, reason)
}

/** A list with nothing of hers of anime: it says nothing of what she has. */
export const refuseNoAnime = (manga: number) =>
  manga
    ? refuse(
        'Este arquivo é a lista de mangás. Exporte a lista de anime e envie esse arquivo.',
        'anime_manga',
      )
    : refuse('A lista está vazia.', 'anime_empty')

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
export function date(raw: string | undefined) {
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

function entry(fields: Map<string, string>, room: number) {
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
  return {
    id,
    state,
    progress,
    started,
    finished,
    rating,
    rewatches,
    rewatching,
  }
}

export function readAnimeXml(xml: string) {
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
  const entries = new Map<number, ReturnType<typeof entry>>()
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
        const item = entry(fields, room)
        if (entries.has(item.id)) refuse()
        entries.set(item.id, item)
        room -= item.progress
      }
      if (entries.size + manga > 20000) refuse(large)
    }
    value = ''
    depth--
  })
  parser.write(xml).close()
  if (!entries.size) refuseNoAnime(manga)
  return {
    service: kitsu ? ('kitsu' as const) : ('myanimelist' as const),
    entries: [...entries.values()],
    manga,
  }
}

const labels = {
  watching: 'Watching',
  completed: 'Completed',
  paused: 'On-Hold',
  left: 'Dropped',
  planned: 'Plan to Watch',
}

function mark(name: string, value: number | string | undefined) {
  return value ? '<' + name + '>' + value + '</' + name + '>' : ''
}

// Only parsed numbers, normalized dates and fixed strings reach the wire.
// A Kitsu file is identified by its one-field myinfo. Manga only counts.
export function cleanAnimeXml(bytes: Uint8Array) {
  if (bytes.length > LIMIT) return { reason: 'anime_large' } as const
  try {
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    const { entries, service, manga } = readAnimeXml(xml)
    const info =
      service === 'kitsu'
        ? '<myinfo><user_export_type>1</user_export_type></myinfo>'
        : ''
    const rows = entries.map(
      (row) =>
        '<anime>' +
        mark('series_animedb_id', row.id) +
        mark('my_status', labels[row.state]) +
        mark('my_watched_episodes', row.progress) +
        mark('my_start_date', row.started) +
        mark('my_finish_date', row.finished) +
        mark('my_score', row.rating) +
        mark('my_times_watched', row.rewatches) +
        mark('my_rewatching', Number(row.rewatching)) +
        '</anime>',
    )
    return (
      '<myanimelist>' +
      info +
      rows.join('') +
      '<manga/>'.repeat(manga) +
      '</myanimelist>'
    )
  } catch (error) {
    // Parser diagnostics can contain private input. Only relay a fixed code.
    return {
      reason: error instanceof Refused ? error.reason : 'anime_xml',
    } as const
  }
}
