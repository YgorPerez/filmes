import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileHash } from './subtitles.ts'
import { assTracks } from './ass-track.ts'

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
