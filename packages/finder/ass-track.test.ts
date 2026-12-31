import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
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
  const { script, fonts } = await track!.embedded.read(
    3,
    new AbortController().signal,
  )
  assert.equal(fonts.length, 1)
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
  const { script, fonts } = await track!.embedded.read(
    3,
    new AbortController().signal,
  )
  assert.equal(fonts.length, 1)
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
