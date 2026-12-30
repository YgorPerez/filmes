import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vite-plus/test'
import { startLabStream } from '../e2e/lab-stream.ts'

const folder = join(import.meta.dirname, '../e2e')
const vod = { path: join(folder, 'fixture.webm'), contentType: 'video/webm' }
const live = {
  init: join(folder, 'fixture-hls/init.mp4'),
  segments: [join(folder, 'fixture-hls/segment0.m4s')],
  seconds: 6,
  window: 3,
}
const bytes = readFileSync(vod.path)
const body = async (response: Response) =>
  Buffer.from(await response.arrayBuffer())

async function serve(
  options: Partial<Parameters<typeof startLabStream>[0]> = {},
) {
  const stream = await startLabStream({ vod, live, ...options })
  onTestFinished(() => stream.close())
  return stream
}

it('slides by elapsed segments, retaining the previous window across a reload', async () => {
  let now = 0
  const stream = await serve({ now: () => now })
  const playlist = async () => (await fetch(stream.live)).text()
  const segment = (name: string) => fetch(new URL(name, stream.live))
  const initial = await playlist()
  expect(initial).toContain('#EXT-X-MEDIA-SEQUENCE:0')
  expect(initial).not.toContain('#EXT-X-ENDLIST')
  expect(initial.match(/\d+\.m4s/g)).toEqual(['0.m4s', '1.m4s', '2.m4s'])
  expect(await body(await segment('init.mp4'))).toEqual(readFileSync(live.init))
  expect((await segment('3.m4s')).status).toBe(404)
  now = 5999
  expect(await playlist()).toBe(initial)
  now = 6000
  const next = await playlist()
  expect(next).toContain('#EXT-X-MEDIA-SEQUENCE:1')
  expect(next).toContain('#EXT-X-DISCONTINUITY-SEQUENCE:1')
  expect(next.match(/\d+\.m4s/g)).toEqual(['1.m4s', '2.m4s', '3.m4s'])
  expect(await body(await segment('0.m4s'))).toEqual(
    readFileSync(live.segments[0]),
  )
  now = 24000
  expect((await segment('0.m4s')).status).toBe(410)
})

it('serves complete, bounded, suffix and unsatisfiable byte requests', async () => {
  const stream = await serve()
  const get = (range: string) => fetch(stream.vod, { headers: { range } })
  expect(await body(await fetch(stream.vod))).toEqual(bytes)
  const part = await get('bytes=2-8')
  expect(part.status).toBe(206)
  expect(part.headers.get('content-range')).toBe(`bytes 2-8/${bytes.length}`)
  expect(await body(part)).toEqual(bytes.subarray(2, 9))
  expect(await body(await get('bytes=-4'))).toEqual(bytes.subarray(-4))
  for (const range of ['bytes=9-5', 'bytes=-0', `bytes=${bytes.length}-`]) {
    const invalid = await get(range)
    expect(invalid.status).toBe(416)
    expect(invalid.headers.get('content-range')).toBe(`bytes */${bytes.length}`)
  }
})

it('applies a stall and rate changes at byte boundaries on a live segment', async () => {
  const waits: number[] = []
  const stream = await serve({
    script: () => [
      { afterBytes: 0, bytesPerSecond: 100 },
      { afterBytes: 12, stallMs: 500, bytesPerSecond: 200 },
    ],
    wait: async (ms) => {
      waits.push(ms)
    },
  })
  const response = await fetch(new URL('1.m4s', stream.live), {
    headers: { range: 'bytes=2-23' },
  })
  expect(await body(response)).toEqual(
    readFileSync(live.segments[0]).subarray(2, 24),
  )
  expect(waits).toEqual([100, 20, 500, 50])
})

it('resumes a dropped transfer at the first missing byte', async () => {
  const received = Promise.withResolvers<void>()
  const stream = await serve({
    script: (_, attempt) =>
      attempt === 1 ? [{ afterBytes: 128, stallMs: 1, disconnect: true }] : [],
    wait: () => received.promise,
  })
  const head = await fetch(stream.vod, { method: 'HEAD' })
  expect(head.headers.get('content-length')).toBe(String(bytes.length))
  const first = await fetch(stream.vod)
  if (!first.body) throw new Error('Missing video body')
  const reader = first.body.getReader()
  const prefix = await reader.read()
  if (prefix.done) throw new Error('Missing video prefix')
  received.resolve()
  expect(prefix.value.length).toBe(128)
  await expect(reader.read()).rejects.toThrow(/terminated/)
  const rest = await fetch(stream.vod, { headers: { range: 'bytes=128-' } })
  expect(Buffer.concat([prefix.value, await body(rest)])).toEqual(bytes)
})

it('cancels an outstanding stall on client abort and accepts a new request', async () => {
  const entered = Promise.withResolvers<void>()
  const cancelled = Promise.withResolvers<void>()
  const stream = await serve({
    script: (_, attempt) =>
      attempt === 1 ? [{ afterBytes: 0, stallMs: 500 }] : [],
    wait: (_, signal) =>
      new Promise((resolve) => {
        signal.addEventListener('abort', () => {
          cancelled.resolve()
          resolve()
        })
        entered.resolve()
      }),
  })
  const controller = new AbortController()
  const pending = fetch(stream.vod, { signal: controller.signal }).then(body)
  await entered.promise
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  await cancelled.promise
  expect(await body(await fetch(stream.vod))).toEqual(bytes)
})
