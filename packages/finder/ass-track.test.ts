import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { mock, test } from 'node:test'
import { fileHash } from './subtitles.ts'
import { assTracks, showsSubtitles } from './ass-track.ts'

const clip = readFileSync(
  new URL('../../frontend/e2e/styled.mkv', import.meta.url),
)
void test('the subtitle hash also finds the ASS track without a second read of the film', async () => {
  const requests: string[] = []
  const read: typeof fetch = async (_, init) => {
    requests.push(new Headers(init?.headers).get('range')!)
    return new Response(Uint8Array.from(clip), {
      status: 206,
      headers: {
        'content-range': 'bytes 0-' + (clip.length - 1) + '/' + clip.length,
      },
    })
  }
  const tracks: ReturnType<typeof assTracks> = []
  await fileHash('https://example.test/film.mkv', read, (head) =>
    tracks.push(...assTracks(head)),
  )
  assert.equal(tracks.length, 1)
  const [track] = tracks
  assert.equal(track!.language, 'pt')
  const { signal } = new AbortController()
  const { script } = await track!.embedded.read(3, signal)
  assert.equal(track!.embedded.fonts!.here, true)
  assert.equal((await track!.embedded.fonts!.read(signal)).length, 1)
  // The tiny font and what stands before it, of a file of 10,658 bytes.
  assert.ok(Math.abs(track!.embedded.fonts!.lead - 2068 / clip.length) < 0.01)
  assert.match(
    script,
    /Dialogue: 0,0:00:02.00,0:00:10.00,Default,,0,0,0,,Chegamos, enfim!/,
  )
  assert.match(script, /Sign,,0,0,0,,\{\\pos\(80,140\)\\k300\}X\{\\k300\}X/)
  assert.equal(requests.length, 2)
})
void test('an indexed track reads just the nearby subtitle packets when the file does not fit in memory', async () => {
  const requests: string[] = []
  const file = Buffer.concat([clip, Buffer.alloc(512 * 1024)])
  const [track] = assTracks({
    head: file.subarray(0, 2048),
    tail: file.subarray(-2048),
    size: file.length,
    url: 'https://example.test/film.mkv',
    fetcher: async (_, init) => {
      const range = new Headers(init?.headers).get('range')!
      requests.push(range)
      const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(range)!
      return new Response(
        Uint8Array.from(file.subarray(Number(a), Number(b) + 1)),
        {
          status: 206,
          headers: {
            'content-range': 'bytes ' + a + '-' + b + '/' + file.length,
          },
        },
      )
    },
  })
  assert.equal(requests.length, 0)
  const { signal } = new AbortController()
  const { script } = await track!.embedded.read(3, signal)
  assert.equal((await track!.embedded.fonts!.read(signal)).length, 1)
  assert.match(script, /Chegamos, enfim!/)
  assert.match(script, /\\k300/)
  assert.ok(requests.length > 0)
})

void test('plain files never request a styled subtitle reader', async () => {
  const read: typeof fetch = async () =>
    new Response(new Uint8Array(64), {
      status: 206,
      headers: { 'content-range': 'bytes 0-63/64' },
    })
  let asked = false
  await fileHash('https://example.test/film.mkv', read, () => {
    asked = true
  })
  assert.equal(asked, false)
})

void test('a server that ignores ranges never sends a whole film to the subtitle reader', async () => {
  const [track] = assTracks({
    head: clip.subarray(0, 2048),
    tail: clip.subarray(-2048),
    size: 128 * 1024,
    url: 'https://example.test/film.mkv',
    fetcher: async () => new Response('not a range'),
  })
  await assert.rejects(
    track!.embedded.read(3, new AbortController().signal),
    /ass_range/,
  )
})

const element = (id: number[], ...body: number[]) => [
  ...id,
  0x40 | (body.length >> 8),
  body.length & 0xff,
  ...body,
]
const ascii = (words: string) => Array.from(new TextEncoder().encode(words))
const NUMBER = element([0xd7], 3)
const HEADER = element([0x63, 0xa2], ...ascii('[Script Info]'))
/** Its lines are packed with zlib. */
const PACKED = element([0x6d, 0x80], ...element([0x62, 0x40]))
const headOf = (codec: string, ...more: number[][]) =>
  new Uint8Array([
    ...element([0x1a, 0x45, 0xdf, 0xa3]),
    ...element(
      [0x18, 0x53, 0x80, 0x67],
      ...element(
        [0x16, 0x54, 0xae, 0x6b],
        ...element(
          [0xae],
          ...element([0x83], 0x11),
          ...element([0x86], ...ascii(codec)),
          ...more.flat(),
        ),
      ),
    ),
  ])

for (const [codec, more, listed, shows] of [
  ['S_TEXT/ASS', [NUMBER, HEADER], 1, true],
  ['S_TEXT/ASS', [NUMBER], 0, false],
  ['S_TEXT/ASS', [HEADER], 0, false],
  ['S_TEXT/ASS', [NUMBER, HEADER, PACKED], 0, false],
  ['S_ASS', [NUMBER, HEADER], 0, false],
  ['S_SSA', [NUMBER, HEADER], 0, false],
  ['S_TEXT/SSA', [NUMBER, HEADER], 0, false],
  ['S_TEXT/UTF8', [NUMBER], 0, false],
  ['S_TEXT/WEBVTT', [NUMBER], 0, false],
  ['D_WEBVTT/SUBTITLES', [NUMBER], 0, false],
  ['S_NEW', [NUMBER], 0, false],
  ['S_HDMV/PGS', [NUMBER], 0, true],
  ['S_VOBSUB', [NUMBER, PACKED], 0, true],
  ['S_DVBSUB', [NUMBER], 0, true],
] as const)
  void test(`${codec} with ${more.length} more elements: listed ${listed}, stays with the page ${shows} (#6014)`, () => {
    const head = headOf(codec, ...more)
    const tracks = assTracks({
      head,
      tail: head,
      size: head.length,
      url: 'https://example.test/film.mkv',
      fetcher: () => Promise.reject(new Error('not asked')),
    })
    assert.equal(tracks.length, listed)
    assert.equal(showsSubtitles(head), shows)
  })

/** The clip with its fonts padded to `size` bytes by an attachment that is not
 * a font, from a server the test feeds: `asked` has each range, and the
 * attachments come only as `give` sends them. */
function slowFile(size: number, hash?: string) {
  const at = clip.lastIndexOf(Buffer.from([0x19, 0x41, 0xa4, 0x69]))
  const oldSize = clip.readUInt16BE(at + 4) & 0x3fff
  const old = clip.subarray(at + 6)
  const pad = Buffer.alloc(size - oldSize)
  pad[0] = 0xec
  pad[1] = 0x01
  pad.writeUIntBE(pad.length - 9, 3, 6)
  const header = Buffer.from([
    0x19, 0x41, 0xa4, 0x69, 0x01, 0, 0, 0, 0, 0, 0, 0,
  ])
  header.writeUIntBE(size, 6, 6)
  // Only what stands before the attachments is used: the rest moves.
  const file = Buffer.concat([
    clip.subarray(0, at),
    header,
    old.subarray(0, oldSize),
    pad,
    Buffer.alloc(4096),
  ])
  const asked: [number, number][] = []
  let feed: ReadableStreamDefaultController<Uint8Array> | undefined
  let sent = 0
  const [track] = assTracks(
    {
      head: file.subarray(0, at + 4),
      tail: file.subarray(-1024),
      size: file.length,
      url: 'https://example.test/film.mkv',
      fetcher: async (_, init) => {
        const range = new Headers(init?.headers).get('range')!
        const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(range)!
        const [from, to] = [Number(a), Number(b)]
        asked.push([from, to])
        const headers = {
          'content-range': `bytes ${from}-${to}/${file.length}`,
        }
        if (to - from < 4096)
          return new Response(Uint8Array.from(file.subarray(from, to + 1)), {
            status: 206,
            headers,
          })
        sent = from
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            feed = controller
            init?.signal?.addEventListener('abort', () =>
              controller.error(init.signal!.reason),
            )
          },
        })
        return new Response(body, { status: 206, headers })
      },
    },
    hash,
  )
  const turns = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  }
  return {
    fonts: track!.embedded.fonts!,
    asked,
    from: at + header.length,
    async give(bytes: number) {
      await turns()
      feed!.enqueue(Uint8Array.from(file.subarray(sent, sent + bytes)))
      sent += bytes
      await turns()
    },
    turns,
  }
}

/** What the reading of the header of the attachments already brings of them. */
const BLOCK = 4096 - 12

void test('fonts that take minutes to come are read whole, and end 15 s after the last byte (#6057)', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const slow = slowFile(BLOCK + 60_000)
    const { signal } = new AbortController()
    assert.equal(slow.fonts.lead, 0)
    const read = slow.fonts.read(signal)
    for (let part = 0; part < 6; part++) {
      await slow.give(10_000)
      mock.timers.tick(14_000)
    }
    assert.equal((await read).length, 1)

    const cut = slowFile(BLOCK + 60_000)
    const failed = assert.rejects(cut.fonts.read(signal), {
      name: 'TimeoutError',
    })
    await cut.give(10_000)
    mock.timers.tick(15_000)
    await failed
  } finally {
    mock.timers.reset()
  }
})

void test('a reading of the fonts that stopped goes on from its last byte, by another link too, and is not done twice (#6057)', async () => {
  const film = slowFile(BLOCK + 60_000, 'one')
  const stop = new AbortController()
  const stopped = assert.rejects(film.fonts.read(stop.signal))
  await film.give(25_000)
  stop.abort()
  await stopped
  assert.equal(film.fonts.held, BLOCK + 25_000)

  const again = slowFile(BLOCK + 60_000, 'one')
  const { signal } = new AbortController()
  const read = again.fonts.read(signal)
  await again.give(35_000)
  const fonts = await read
  assert.equal(fonts.length, 1)
  assert.deepEqual(again.asked.at(-1), [
    again.from + BLOCK + 25_000,
    again.from + BLOCK + 59_999,
  ])

  const third = slowFile(BLOCK + 60_000, 'one')
  assert.equal(third.fonts.here, true)
  assert.equal(await third.fonts.read(signal), fonts)
  assert.deepEqual(third.asked, [])

  const other = slowFile(BLOCK + 60_000, 'two')
  assert.equal(other.fonts.held, 0)
  assert.equal(other.fonts.here, false)
})

void test('more than 16 MiB of fonts are not asked for', async () => {
  const film = slowFile(16 * 1024 * 1024 + 1)
  await assert.rejects(
    film.fonts.read(new AbortController().signal),
    /ass_size/,
  )
  assert.equal(film.asked.length, 1)
})

void test('a server that never answers ends the reading after 15 s (#6057)', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const film = slowFile(BLOCK + 60_000)
    const failed = assert.rejects(
      film.fonts.read(new AbortController().signal),
      {
        name: 'TimeoutError',
      },
    )
    await film.turns()
    mock.timers.tick(15_000)
    await failed
    assert.equal(film.fonts.held, BLOCK)
  } finally {
    mock.timers.reset()
  }
})

const attachment = (name: string) =>
  element(
    [0x61, 0xa7],
    ...element([0x46, 0x6e], ...ascii(name)),
    ...element([0x46, 0x5c], 1),
  )
/** The fonts of a file whose attachments, `body`, are at its start or its end,
 * said to take `said` bytes. The rest of the file is zeros, which only
 * `answer` can bring. */
function fontsOf(
  body: number[],
  {
    said = body.length,
    size = 200_000,
    atEnd = false,
    answer = () => assert.fail('asked for more'),
  }: {
    said?: number
    size?: number
    atEnd?: boolean
    answer?: (
      from: number,
      to: number,
      file: Uint8Array<ArrayBuffer>,
    ) => Response
  } = {},
) {
  const fonts = [0x19, 0x41, 0xa4, 0x69, 0x10, said >> 16, said >> 8, said]
  const attachments = new Uint8Array([...fonts, ...body])
  const tracks = element(
    [0x16, 0x54, 0xae, 0x6b],
    ...element(
      [0xae],
      ...element([0xd7], 3),
      ...element([0x86], ...ascii('S_TEXT/ASS')),
      ...HEADER,
    ),
  )
  const start = [0x1a, 0x45, 0xdf, 0xa3, 0x80, 0x18, 0x53, 0x80, 0x67, 0x01]
  const rest = atEnd ? size - attachments.length - start.length - 7 : 0
  const seek = element(
    [0x11, 0x4d, 0x9b, 0x74],
    ...element(
      [0x4d, 0xbb],
      ...element([0x53, 0xab], 0x19, 0x41, 0xa4, 0x69),
      ...element([0x53, 0xac], rest >> 16, (rest >> 8) & 0xff, rest & 0xff),
    ),
  )
  const segment = [...start, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]
  const file = new Uint8Array(size)
  file.set([...segment, ...(atEnd ? seek : []), ...tracks])
  const at = atEnd ? size - attachments.length : segment.length + tracks.length
  file.set(attachments, at)
  const [track] = assTracks({
    head: file.subarray(0, atEnd ? 1024 : at + attachments.length),
    tail: file.subarray(-(atEnd ? attachments.length + 100 : 1024)),
    size,
    url: 'https://example.test/film.mkv',
    fetcher: async (_, init) => {
      const range = new Headers(init?.headers).get('range')!
      const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(range)!
      return answer(Number(a), Number(b), file)
    },
  })
  return track!.embedded.fonts!
}
const { signal: going } = new AbortController()

void test('fonts inside the two ends already read ask for nothing (#6057)', async () => {
  for (const atEnd of [false, true]) {
    const fonts = fontsOf(attachment('a.ttf'), { atEnd })
    assert.equal(fonts.here, true)
    assert.equal((await fonts.read(going)).length, 1)
  }
})

void test('128 fonts are read, and one more is too many', async () => {
  const many = (count: number) =>
    fontsOf(Array.from({ length: count }, () => attachment('a.ttf')).flat())
  assert.equal((await many(128).read(going)).length, 128)
  await assert.rejects(many(129).read(going), /ass_count/)
})

const answerOf =
  (status: number, more: number, range = (told: string) => told) =>
  (from: number, to: number) =>
    new Response(new Uint8Array(to - from + 1 + more), {
      status,
      headers: { 'content-range': range(`bytes ${from}-${to}/200000`) },
    })
for (const [name, answer] of [
  ['a whole answer', answerOf(200, 0)],
  ['another place', answerOf(206, 0, (told) => told.replace(/ \d+/, ' 7'))],
  ['another size', answerOf(206, 0, (told) => told.replace('/200000', '/9'))],
  ['an answer too long', answerOf(206, 1)],
  ['an answer too short', answerOf(206, -1)],
] as const)
  void test(`${name} is not the fonts (#6057)`, async () => {
    const fonts = fontsOf(attachment('a.ttf'), { said: 50_000, answer })
    assert.equal(fonts.here, false)
    await assert.rejects(fonts.read(going), /ass_range/)
  })

void test('fonts said to end after the file are not asked for (#6057)', async () => {
  const asked: number[] = []
  const fonts = fontsOf(attachment('a.ttf'), {
    said: 200_000,
    answer(from, to, file) {
      asked.push(to - from + 1)
      return new Response(file.slice(from, to + 1), {
        status: 206,
        headers: { 'content-range': `bytes ${from}-${to}/200000` },
      })
    },
  })
  await assert.rejects(fonts.read(going), /ass_index/)
  assert.deepEqual(asked, [4096])
})

void test('a last byte alone is never asked for: a source answers it wrong (#6057)', async () => {
  const film = slowFile(BLOCK + 60_000)
  const stop = new AbortController()
  const stopped = assert.rejects(film.fonts.read(stop.signal))
  await film.give(59_999)
  stop.abort()
  await stopped
  assert.equal((await film.fonts.read(going)).length, 1)
  const [from, to] = film.asked.at(-1)!
  assert.equal(to - from + 1, 4096)
})
