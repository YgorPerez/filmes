// A made-up Matroska film: its head, its tracks and its index as mkvmerge lays
// them, with a stretch of nothing where the picture and the sound would be.

type Bytes = number[]

const hex = (id: string): Bytes => id.match(/../g)!.map((b) => parseInt(b, 16))
const wide = (value: number, length: number): Bytes =>
  Array.from(
    { length },
    (_, i) => Math.floor(value / 256 ** (length - 1 - i)) % 256,
  )

function element(id: string, ...parts: (Bytes | string)[]): Bytes {
  const body = parts
    .map((part) =>
      typeof part === 'string' ? [...new TextEncoder().encode(part)] : part,
    )
    .flat()
  return [...hex(id), 0x10, ...wide(body.length, 3), ...body]
}
const uint = (id: string, value: number, length = 4) =>
  element(id, wide(value, length))

export const VIDEO_TRACK = element(
  'ae',
  uint('d7', 1, 1),
  uint('83', 1, 1),
  element('86', 'V_MPEG4/ISO/AVC'),
)

export const subtitleTrack = (
  number: number,
  { codec = 'S_TEXT/UTF8', name = '', forced = false } = {},
) =>
  element(
    'ae',
    uint('d7', number, 1),
    uint('83', 17, 1),
    element('86', codec),
    name ? element('536e', name) : [],
    forced ? uint('55aa', 1, 1) : [],
  )

/** `count` starts, in ms, `every` so often, none quite as regular. */
export const lines = (count: number, every = 8_800) =>
  Array.from({ length: count }, (_, i) => 2_000 + i * every + ((i * 37) % 900))

const seek = (id: string, at: number) =>
  element('4dbb', element('53ab', hex(id)), uint('53ac', at))

/** `heads`: how many heads after the first lead to the index. */
export function indexedFile({
  tracks,
  entries,
  minutes,
  heads = 0,
  film = 2_000_000,
}: {
  tracks: Bytes[]
  entries: Record<number, number[]>
  minutes: number
  heads?: number
  film?: number
}) {
  const duration = new Uint8Array(8)
  new DataView(duration.buffer).setFloat64(0, minutes * 60_000)
  const points = Object.entries(entries)
    .flatMap(([track, starts]) =>
      starts.map((at) => ({ at, track: Number(track) })),
    )
    .sort((a, b) => a.at - b.at)
    .map(({ at, track }) =>
      element(
        'bb',
        uint('b3', at),
        element('b7', uint('f7', track, 1), uint('f1', 5_000)),
      ),
    )
  const cues = Uint8Array.from(element('1c53bb6b', points.flat()))
  const rest = [
    ...element('1549a966', uint('2ad7b1', 1_000_000), [
      ...element('4489', [...duration]),
    ]),
    ...element('1654ae6b', tracks.flat()),
  ]
  const head = (at: number, last: boolean) =>
    element('114d9b74', seek(last ? '1c53bb6b' : '114d9b74', at))
  const one = head(0, true).length
  const body = one + rest.length + film
  const chain = Array.from({ length: heads + 1 }, (_, i) =>
    i === heads ? head(body + heads * one, true) : head(body + i * one, false),
  )
  const start = [
    ...element('1a45dfa3', element('4282', 'matroska')),
    ...hex('18538067'),
    ...hex('01ffffffffffffff'),
    ...chain[0]!,
    ...rest,
  ]
  // A cluster of `film` bytes, which nobody has to read.
  const cluster = [...hex('1f43b675'), 0x10, ...wide(film - 8, 3)]
  const file = new Uint8Array(start.length + film + heads * one + cues.length)
  file.set(start)
  file.set(cluster, start.length)
  file.set(chain.slice(1).flat(), start.length + film)
  file.set(cues, start.length + film + heads * one)
  return file
}

/** Reads `file` as a server that takes ranges, and tells what was asked. */
export function film(file: Uint8Array) {
  const asked: [from: number, to: number][] = []
  return {
    asked,
    read: async (from: number, to: number) => {
      const end = Math.min(to, file.length)
      asked.push([from, end])
      return file.subarray(from, end)
    },
  }
}
