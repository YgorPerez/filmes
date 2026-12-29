// When the lines of the file's own subtitles start (#5457), read from the index
// of a Matroska file: its head and its index alone, never the film. It has no
// page and no network of its own, so the site, the TV's browser and the server
// read by it. The Android app has the same rule in FileLines.kt: there Media3
// reads the index as it opens the film, so nothing is asked twice.
import { elements, text, uint } from './matroska.ts'

/** The bytes of the file in [`from`, `to`), fewer only where it ends. */
export type ReadFile = (from: number, to: number) => Promise<Uint8Array>

/** A track to compare with: when it says something, in ms and in order, and
 * whether that is all the film. */
export type FileReference = {
  starts: number[]
  whole: boolean
  kind: 'text' | 'images'
}

export type FileReferences = {
  /** The best one first, three at most. */
  references: FileReference[]
  /** Why there is none. */
  why?: 'not matroska' | 'no subtitles' | 'no index' | 'no full track'
}

/** What the file says of a subtitle track. */
export type SubtitleTrack = {
  number: number
  codec: string
  forced: boolean
  name: string
}

const EBML = 0x1a45dfa3
const SEGMENT = 0x18538067
const SEEK_HEAD = 0x114d9b74
const INFO = 0x1549a966
const TRACKS = 0x1654ae6b
const CUES = 0x1c53bb6b
const CLUSTER = 0x1f43b675

const HEAD_BYTES = 64 * 1024
/** The longest index of 68 files had 4.1 MB (#5458). */
const MOST_BYTES = 16 * 1024 * 1024
const MOST_HEADS = 3

/** As the server takes them (fit.ts). */
const FEWEST = 20
const MOST = 6000
/** Measured in 54 files (#5458). */
const LINES_A_MINUTE = 3
/** A track of comments, or one mistimed, fits nothing: the next is asked. */
const TRIED = 3

/** PGS says again when each image goes. */
const isTwice = ({ codec }: SubtitleTrack) => codec === 'S_HDMV/PGS'
const isImage = (track: SubtitleTrack) =>
  isTwice(track) || track.codec === 'S_VOBSUB' || track.codec === 'S_DVBSUB'
const isComment = ({ name }: SubtitleTrack) => /coment|comment/i.test(name)

/** A track with the lines of a full subtitle serves, even flagged as forced:
 * the flag is wrong in some files (Owner, 2026-12-29, #5457). */
function serves(track: SubtitleTrack, starts: number[], duration: number) {
  const least = (duration / 60_000) * LINES_A_MINUTE * (isTwice(track) ? 2 : 1)
  return (
    starts.length >= Math.max(FEWEST, least) &&
    starts.length <= MOST &&
    starts[starts.length - 1]! >= duration * 0.85
  )
}

/** Which tracks of the whole film to compare with, the best one first.
 * `duration` in ms. */
export function servingTracks(
  tracks: readonly SubtitleTrack[],
  startsOf: ReadonlyMap<number, number[]>,
  duration: number,
): FileReference[] {
  return tracks
    .map((track) => ({ track, starts: startsOf.get(track.number) ?? [] }))
    .filter(({ track, starts }) => serves(track, starts, duration))
    .sort(
      (a, b) =>
        Number(isComment(a.track)) - Number(isComment(b.track)) ||
        Number(a.track.forced) - Number(b.track.forced) ||
        Number(isImage(a.track)) - Number(isImage(b.track)) ||
        b.starts.length - a.starts.length,
    )
    .slice(0, TRIED)
    .map(({ track, starts }) => ({
      starts,
      whole: true,
      kind: isImage(track) ? 'images' : 'text',
    }))
}

/** What the head of the file says, and where the rest of it is. */
class Head {
  readonly places = new Map<number, number>()
  readonly bodies = new Map<number, Uint8Array>()
  private readonly read: ReadFile
  /** Where the segment's content begins, which places count from. */
  private readonly base: number

  constructor(read: ReadFile, base: number) {
    this.read = read
    this.base = base
  }

  /** The elements of the segment at the start of the file. */
  take(segment: Uint8Array) {
    for (const { id, body, whole, offset } of elements(segment)) {
      if (id === CLUSTER) return
      if (id === SEEK_HEAD && whole) this.point(body)
      else if (whole) this.bodies.set(id, body)
      else this.places.set(id, offset)
    }
  }

  private point(head: Uint8Array) {
    for (const { id, body } of elements(head)) {
      if (id !== 0x4dbb) continue
      const name = uint(body, 0x53ab)
      const place = uint(body, 0x53ac)
      if (name !== undefined && place !== undefined)
        this.places.set(name, place)
    }
  }

  /** An element of the segment, wherever it is; undefined without one. */
  async element(id: number) {
    const known = this.bodies.get(id)
    if (known) return known
    const place = this.places.get(id)
    if (place === undefined) return undefined
    const at = this.base + place
    const start = await this.read(at, at + HEAD_BYTES)
    const [found] = elements(start)
    if (found?.id !== id) return undefined
    if (found.whole) return found.body
    if (found.size > MOST_BYTES) return undefined
    const from = at + (found.body.byteOffset - start.byteOffset)
    const all = new Uint8Array(found.size)
    all.set(found.body)
    const rest = await this.read(from + found.body.length, from + found.size)
    all.set(rest.subarray(0, found.size - found.body.length), found.body.length)
    return all
  }

  /** The index. mkvmerge may name it only in another head, at the end of the
   * file, or in one that this one leads to. */
  async index() {
    for (let heads = 0; heads < MOST_HEADS; heads++) {
      if (this.bodies.has(CUES) || this.places.has(CUES)) break
      const next = await this.element(SEEK_HEAD)
      if (!next) return undefined
      this.places.delete(SEEK_HEAD)
      this.point(next)
    }
    return this.element(CUES)
  }
}

function subtitleTracks(tracks: Uint8Array) {
  return [...elements(tracks)].flatMap(({ id, body }): SubtitleTrack[] =>
    id === 0xae && uint(body, 0x83) === 17
      ? [
          {
            number: uint(body, 0xd7) ?? 0,
            codec: text(body, 0x86) ?? '',
            forced: uint(body, 0x55aa) === 1,
            name: text(body, 0x536e) ?? '',
          },
        ]
      : [],
  )
}

function durationOf(info: Uint8Array) {
  for (const { id, body } of elements(info)) {
    if (id !== 0x4489) continue
    const view = new DataView(body.buffer, body.byteOffset, body.length)
    if (body.length === 8) return view.getFloat64(0)
    if (body.length === 4) return view.getFloat32(0)
  }
  return 0
}

/** Goes through the index with nothing kept of each entry: one of many tracks
 * has over a hundred thousand of them, and a page reads it as the film plays. */
class Cursor {
  id = 0
  end = 0
  at: number
  private readonly bytes: Uint8Array

  constructor(bytes: Uint8Array, at = 0) {
    this.bytes = bytes
    this.at = at
  }

  /** Steps into the next element before `limit`: false at the end. */
  next(limit: number) {
    if (this.at >= limit) return false
    this.id = this.number(false)
    const size = this.number(true)
    this.end = this.at + size
    return this.id > 0 && this.end <= limit
  }

  /** A variable-length number, with its length mark or without. */
  private number(value: boolean) {
    const first = this.bytes[this.at] ?? 0
    const length = first ? Math.clz32(first) - 23 : 1
    let all = value ? first & (0xff >> length) : first
    for (let i = 1; i < length; i++)
      all = all * 256 + (this.bytes[this.at + i] ?? 0)
    this.at += length
    return all
  }

  /** What the element holds, as a number, and past it. */
  uint() {
    let all = 0
    while (this.at < this.end) all = all * 256 + this.bytes[this.at++]!
    return all
  }
}

/** When each entry of `wanted` starts, in the file's own unit, and the last
 * entry of any track. */
function entries(index: Uint8Array, wanted: ReadonlySet<number>) {
  const starts = new Map<number, number[]>()
  let latest = 0
  const points = new Cursor(index)
  while (points.next(index.length)) {
    const after = points.end
    if (points.id === 0xbb) {
      let time = 0
      const point = new Cursor(index, points.at)
      while (point.next(after)) {
        const { end } = point
        if (point.id === 0xb3) {
          time = point.uint()
          latest = Math.max(latest, time)
        } else if (point.id === 0xb7) {
          const position = new Cursor(index, point.at)
          while (position.next(end)) {
            const past = position.end
            if (position.id === 0xf7) {
              const track = position.uint()
              if (wanted.has(track)) {
                const own = starts.get(track)
                if (own) own.push(time)
                else starts.set(track, [time])
              }
            }
            position.at = past
          }
        }
        point.at = end
      }
    }
    points.at = after
  }
  return { starts, latest }
}

/** The tracks of the file at `read` to lay a subtitle on. It throws what
 * `read` throws. */
export async function fileReferences(read: ReadFile): Promise<FileReferences> {
  const none = (why: FileReferences['why']) => ({ references: [], why })
  const start = await read(0, HEAD_BYTES)
  const [ebml, segment] = elements(start)
  if (ebml?.id !== EBML || segment?.id !== SEGMENT) return none('not matroska')
  const head = new Head(read, segment.body.byteOffset - start.byteOffset)
  head.take(segment.body)
  const listed = await head.element(TRACKS)
  const tracks = listed ? subtitleTracks(listed) : []
  if (!tracks.length) return none('no subtitles')
  const index = await head.index()
  if (!index) return none('no index')
  const { starts, latest } = entries(
    index,
    new Set(tracks.map((t) => t.number)),
  )
  const info = await head.element(INFO)
  const scale = ((info && uint(info, 0x2ad7b1)) ?? 1_000_000) / 1_000_000
  const inMs = new Map(
    [...starts].map(([track, times]) => [
      track,
      [...new Set(times)]
        .sort((a, b) => a - b)
        .map((time) => Math.floor(time * scale)),
    ]),
  )
  const duration = Math.max(latest, info ? durationOf(info) : 0) * scale
  const references = servingTracks(tracks, inMs, duration)
  return references.length ? { references } : none('no full track')
}
