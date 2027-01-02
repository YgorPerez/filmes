// Matroska keeps an ASS script in CodecPrivate, its fonts as attachments
// and each line in a BlockGroup. Only the selected track asks for bytes
// beyond the two ends already read for its hash.
import type { FileEnds } from './subtitles.ts'
import {
  elements,
  child,
  uint,
  text,
  variable,
  contentSize,
} from './matroska.ts'

const CLUSTER = 0x1f43b675
const CUES = 0x1c53bb6b
const ATTACHMENTS = 0x1941a469
const MAX_BYTES = 16 * 1024 * 1024
const MAX_BLOCK = 4096
/** A reading ends once this long passes without a byte, however long it takes
 * while they come: a slow link is not a broken one (#6057). */
const QUIET_MS = 15_000
const decoder = new TextDecoder()
type Ranges = FileEnds & { remaining?: number }

/** Reads the bytes from `from` up to `end`, giving `take` each piece as it
 * comes. Some hosts ignore the range. */
async function download(
  { size, url, fetcher }: FileEnds,
  from: number,
  end: number,
  signal: AbortSignal,
  take: (piece: Uint8Array) => void,
) {
  const quiet = new AbortController()
  const silent = () => quiet.abort(new DOMException('quiet', 'TimeoutError'))
  let timer = setTimeout(silent, QUIET_MS)
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  const both = AbortSignal.any([signal, quiet.signal])
  try {
    const response = await fetcher(url, {
      headers: { range: 'bytes=' + from + '-' + (end - 1) },
      signal: both,
    })
    reader = response.body?.getReader()
    if (
      !reader ||
      response.status !== 206 ||
      response.headers.get('content-range') !==
        'bytes ' + from + '-' + (end - 1) + '/' + size
    )
      throw new Error('ass_range')
    for (let left = end - from; left > 0;) {
      const next = await reader.read()
      both.throwIfAborted()
      if (next.done || next.value.length > left) throw new Error('ass_range')
      clearTimeout(timer)
      timer = setTimeout(silent, QUIET_MS)
      take(next.value)
      left -= next.value.length
    }
  } finally {
    clearTimeout(timer)
    // One that already failed fails its cancel too, for the same reason.
    await reader?.cancel().catch(() => undefined)
  }
}

/** Bytes from a bounded range only. */
async function bytes(
  file: Ranges,
  from: number,
  length: number,
  signal: AbortSignal,
) {
  const { head, tail, size } = file
  const end = Math.min(size, from + length)
  if (
    !Number.isSafeInteger(from) ||
    from < 0 ||
    end <= from ||
    length > MAX_BYTES
  )
    throw new Error('ass_size')
  if (end <= head.length) return head.subarray(from, end)
  const back = size - tail.length
  if (from >= back) return tail.subarray(from - back, end - back)
  if (file.remaining !== undefined) {
    file.remaining -= end - from
    if (file.remaining < 0) throw new Error('ass_size')
  }
  const result = new Uint8Array(end - from)
  let at = 0
  await download(file, from, end, signal, (piece) => {
    result.set(piece, at)
    at += piece.length
  })
  return result
}

/** The element header is at most twelve bytes. */
async function part(
  file: FileEnds,
  offset: number,
  id: number,
  signal: AbortSignal,
) {
  const start = await bytes(file, offset, MAX_BLOCK, signal)
  const [element] = elements(start)
  if (!element || element.id !== id) throw new Error('ass_index')
  if (element.whole) return element.body
  return bytes(
    file,
    offset + element.body.byteOffset - start.byteOffset,
    element.size,
    signal,
  )
}

function find(segment: Uint8Array, id: number) {
  for (const entry of elements(segment)) {
    if (entry.id === id) return entry.offset
    if (entry.id !== 0x114d9b74) continue
    for (const seek of elements(entry.body))
      if (seek.id === 0x4dbb && uint(seek.body, 0x53ab) === id)
        return uint(seek.body, 0x53ac)
  }
  return undefined
}

/** The same bounded Matroska index used by attachments and cues. */
export async function readChapters(file: FileEnds) {
  const segment = child(file.head, 0x18538067)
  if (!segment) return
  const id = 0x1043a770
  const relative = find(segment, id)
  if (relative === undefined) return
  const offset = segment.byteOffset - file.head.byteOffset + relative
  return part(file, offset, id, AbortSignal.timeout(2000))
}

function attached(data: Uint8Array) {
  const fonts: Uint8Array[] = []
  for (const file of elements(data)) {
    if (
      file.id !== 0x61a7 ||
      !/\.(ttf|otf|ttc|woff2?)$/i.test(text(file.body, 0x466e) ?? '')
    )
      continue
    const font = child(file.body, 0x465c)
    if (font?.length) fonts.push(font.slice())
    if (fonts.length > 128) throw new Error('ass_count')
  }
  return fonts
}

const timestamp = (ms: number) => {
  const cs = Math.round(ms / 10)
  const two = (n: number) => String(n).padStart(2, '0')
  return (
    Math.floor(cs / 360000) +
    ':' +
    two(Math.floor(cs / 6000) % 60) +
    ':' +
    two(Math.floor(cs / 100) % 60) +
    '.' +
    two(cs % 100)
  )
}

function dialogue(
  group: Uint8Array,
  number: number,
  base: number,
  scale: number,
) {
  const block = child(group, 0xa1)
  const track = block && variable(block, 0, 8)
  const duration = uint(group, 0x9b)
  if (
    !block ||
    !track ||
    contentSize(track) !== number ||
    !duration ||
    block.length < track.length + 3
  )
    return
  const delta = new DataView(block.buffer, block.byteOffset).getInt16(
    track.length,
  )
  const packet = decoder.decode(block.subarray(track.length + 3))
  const [, layer, rest] = /^\d+,(\d+),(.+)$/s.exec(packet) ?? []
  if (!rest) return
  const start = (base + delta) * scale
  return (
    'Dialogue: ' +
    layer +
    ',' +
    timestamp(start) +
    ',' +
    timestamp(start + duration * scale) +
    ',' +
    rest
  )
}

function groupLines(body: Uint8Array, track: number, scale: number) {
  const result: string[] = []
  const base = uint(body, 0xe7) ?? 0
  for (const group of elements(body)) {
    if (group.id !== 0xa0 || !group.whole) continue
    const line = dialogue(group.body, track, base, scale)
    if (line) result.push(line)
  }
  return result
}

function lines(data: Uint8Array, track: number, scale: number) {
  const result: string[] = []
  for (const cluster of elements(data))
    if (cluster.id === CLUSTER)
      result.push(...groupLines(cluster.body, track, scale))
  return result
}

type Cue = {
  time: number
  offset: number
  relative?: number
  duration?: number
  track?: number
}
function index(data: Uint8Array, base: number, scale: number) {
  const cues: Cue[] = []
  for (const point of elements(data)) {
    if (point.id !== 0xbb) continue
    const time = uint(point.body, 0xb3)
    if (time === undefined) continue
    for (const position of elements(point.body)) {
      if (position.id !== 0xb7) continue
      const cluster = uint(position.body, 0xf1)
      if (cluster === undefined) continue
      const duration = uint(position.body, 0xb2)
      if (cues.length >= 100000) throw new Error('ass_index')
      cues.push({
        time: time * scale,
        offset: base + cluster,
        relative: uint(position.body, 0xf0),
        track: uint(position.body, 0xf7),
        duration: duration && duration * scale,
      })
    }
  }
  return cues
}

/** Read just the subtitle block when the cue includes its relative
 * position. One header serves all the lines in a cluster. */
async function clusterLines(
  file: FileEnds,
  at: number,
  cues: Cue[],
  track: number,
  scale: number,
  signal: AbortSignal,
) {
  if (cues.some((c) => c.relative === undefined)) {
    const body = await part(file, at, CLUSTER, signal)
    return groupLines(body, track, scale)
  }
  const start = await bytes(file, at, 4096, signal)
  const [cluster] = elements(start)
  if (cluster?.id !== CLUSTER) throw new Error('ass_cluster')
  const base = uint(cluster.body, 0xe7) ?? 0
  const result: string[] = []
  for (const cue of cues) {
    const offset =
      at + cluster.body.byteOffset - start.byteOffset + cue.relative!
    const group = await part(file, offset, 0xa0, signal)
    const line = dialogue(group, track, base, scale)
    if (line) result.push(line)
  }
  return result
}

async function windowLines(
  file: FileEnds,
  cues: Cue[],
  track: number,
  scale: number,
  seconds: number,
  signal: AbortSignal,
  previous: Map<number, string[]>,
) {
  const own = cues.filter((c) => c.track === track)
  const from = seconds * 1000
  const selected = (own.length ? own : cues).filter(
    (c) => c.time <= from + 30000 && c.time + (c.duration ?? 30000) >= from,
  )
  const groups = new Map<number, Cue[]>()
  for (const cue of selected) {
    const group = groups.get(cue.offset) ?? []
    group.push(own.length ? cue : { ...cue, relative: undefined })
    groups.set(cue.offset, group)
  }
  if (groups.size > 128 || selected.length > 1024) throw new Error('ass_index')
  // Reuse complete clusters when a muxer indexed only video. Limit both
  // the number of ranges and bytes an untrusted index can ask for.
  const limited = { ...file, remaining: MAX_BYTES * 2 }
  const result: string[] = []
  for (const [at, group] of groups) {
    const known = previous.get(at)
    const events =
      known ?? (await clusterLines(limited, at, group, track, scale, signal))
    if (!own.length) previous.set(at, events)
    result.push(...events)
  }
  for (const at of previous.keys()) if (!groups.has(at)) previous.delete(at)
  return result
}

function canonical(language: string) {
  try {
    return Intl.getCanonicalLocales(language)[0] ?? 'und'
  } catch {
    // A malformed track tag means the language is unknown.
    return 'und'
  }
}

/** The fonts attached to a file. They may be more than ten seconds of a slow
 * link, so nothing waits for them, and a reading that stops goes on from the
 * byte where it was (#6057). */
export type EmbeddedFonts = {
  /** Every font, or a failure: `ass_size`, `ass_index`, `ass_count` and
   * `ass_range` say what is wrong with the answer. */
  read(signal: AbortSignal): Promise<Uint8Array[]>
  /** Nothing is left to ask the network for. */
  readonly here: boolean
  /** How many bytes of them came so far. */
  readonly held: number
  /** The share of the file that comes before its first picture because of
   * them: a browser takes it for film it holds. */
  readonly lead: number
}

export type EmbeddedAss = {
  /** The lines around `seconds`. */
  read(seconds: number, signal: AbortSignal): Promise<{ script: string }>
  /** None when the file has no attachments. */
  fonts?: EmbeddedFonts
}

/** What came of a file's attachments: the bytes until all are here, then the
 * fonts in them. */
type Attached = { held: number; bytes?: Uint8Array; fonts?: Uint8Array[] }

/** The last file whose fonts were read, by its hash: a new link to it does not
 * read them again. */
let last: { hash: string; attached: Attached } | undefined

function fontsAt(file: FileEnds, offset: number, hash?: string): EmbeddedFonts {
  const own: Attached = { held: 0 }
  const known = () =>
    hash !== undefined && last?.hash === hash ? last.attached : own
  // Those before the first picture are listed in the head of the file.
  const [first] = elements(file.head.subarray(offset))
  const lead = first?.id === ATTACHMENTS ? (offset + first.size) / file.size : 0
  // The two ends already read may have them whole.
  const back = offset - (file.size - file.tail.length)
  const [near] = back < 0 ? [first] : elements(file.tail.subarray(back))
  const inside = near?.id === ATTACHMENTS && near.whole ? near.body : undefined
  /** Where the attachments start, how long they are and their first bytes. */
  let place: Awaited<ReturnType<typeof locate>> | undefined
  async function locate(signal: AbortSignal) {
    const start = await bytes(file, offset, MAX_BLOCK, signal)
    const [element] = elements(start)
    if (element?.id !== ATTACHMENTS) throw new Error('ass_index')
    const from = offset + element.body.byteOffset - start.byteOffset
    const { size, body } = element
    if (!(size <= MAX_BYTES)) throw new Error('ass_size')
    if (from + size > file.size) throw new Error('ass_index')
    return { from, size, body }
  }
  return {
    lead: lead < 1 ? lead : 0,
    get here() {
      return Boolean(inside ?? known().fonts)
    },
    get held() {
      return known().held
    },
    async read(signal) {
      const now = known()
      if (now.fonts) return now.fonts
      if (hash !== undefined) last = { hash, attached: now }
      if (inside) return (now.fonts = attached(inside))
      const { from, size, body } = (place ??= await locate(signal))
      const whole = (now.bytes ??= new Uint8Array(size))
      if (!now.held) whole.set(body)
      now.held ||= body.length
      // Never a byte or two alone: a source answers `bytes=0-0` with the length
      // of all the rest of the file.
      let at = Math.min(now.held, Math.max(0, size - MAX_BLOCK))
      if (now.held < size)
        await download(file, from + at, from + size, signal, (piece) => {
          whole.set(piece, at)
          at += piece.length
          now.held = Math.max(now.held, at)
        })
      now.fonts = attached(whole)
      now.bytes = undefined
      return now.fonts
    },
  }
}

function reader(file: FileEnds, segment: Uint8Array, hash?: string) {
  const base = segment.byteOffset - file.head.byteOffset
  const info = child(segment, 0x1549a966)
  const scale = ((info && uint(info, 0x2ad7b1)) ?? 1000000) / 1000000
  const location = (id: number) => {
    const relative = find(segment, id)
    return relative === undefined ? undefined : base + relative
  }
  const attachments = location(ATTACHMENTS)
  const seek = location(CUES)
  const fonts =
    attachments === undefined ? undefined : fontsAt(file, attachments, hash)
  let cues: Cue[] | undefined
  return (track: number, header: string): EmbeddedAss => {
    const previous = new Map<number, string[]>()
    let all: string[] | undefined
    async function readLines(seconds: number, signal: AbortSignal) {
      if (all) return all
      if (file.size === file.head.length) all = lines(segment, track, scale)
      else if (seek === undefined)
        all = lines(
          await bytes(file, base, file.size - base, signal),
          track,
          scale,
        )
      else {
        cues ??= index(await part(file, seek, CUES, signal), base, scale)
        return windowLines(file, cues, track, scale, seconds, signal, previous)
      }
      return all
    }
    return {
      fonts,
      async read(seconds, signal) {
        const events = await readLines(seconds, signal)
        return { script: [header, ...events, ''].join('\n') }
      },
    }
  }
}

/** The number and the header of an ASS track the page draws. One without a
 * header, or whose lines are packed (`ContentEncodings`), it cannot read: it
 * would be listed and show nothing. */
function drawn(track: Uint8Array) {
  if (text(track, 0x86) !== 'S_TEXT/ASS' || child(track, 0x6d80)) return
  const number = uint(track, 0xd7)
  const header = text(track, 0x63a2)
  return number && header ? { number, header } : undefined
}

/** Subtitles that are pictures: neither the page nor the Motor shows them. */
const PICTURES = ['S_HDMV/PGS', 'S_VOBSUB', 'S_DVBSUB']

/** Whether nothing of the subtitles of a Matroska file is lost with it played
 * as it is (#6014): the page draws each of them (`assTracks`), or it is a
 * picture. Only the Motor takes any other out of the file. False when `head`
 * does not hold the whole list of tracks. */
export function showsSubtitles(head: Uint8Array) {
  const [, segment] = elements(head)
  if (segment?.id !== 0x18538067) return false
  const tracks = [...elements(segment.body)].find(({ id }) => id === 0x1654ae6b)
  if (!tracks?.whole) return false
  return [...elements(tracks.body)].every(({ id, body }) => {
    if (id !== 0xae) return true
    const codec = text(body, 0x86) ?? ''
    const isSubtitle = uint(body, 0x83) === 0x11 || /^S_|^D_WEBVTT/.test(codec)
    return !isSubtitle || PICTURES.includes(codec) || drawn(body) !== undefined
  })
}

/** The ASS tracks of `file`; `hash` tells the same one from another link. */
export function assTracks(file: FileEnds, hash?: string) {
  const [, segment] = elements(file.head)
  if (segment?.id !== 0x18538067) return []
  const embedded = reader(file, segment.body, hash)
  const tracks = child(segment.body, 0x1654ae6b)
  if (!tracks) return []
  return [...elements(tracks)].flatMap(({ id, body }) => {
    const track = id === 0xae && drawn(body)
    if (!track) return []
    const language = text(body, 0x22b59d) || text(body, 0x22b59c) || 'und'
    return [
      {
        language: canonical(language),
        label: text(body, 0x536e),
        forced: uint(body, 0x55aa) === 1,
        embedded: embedded(track.number, track.header),
        url: 'ass:' + track.number,
      },
    ]
  })
}
