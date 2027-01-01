import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { referencesOf } from './file-bytes.ts'
import {
  indexedFile,
  lines,
  subtitleTrack,
  VIDEO_TRACK,
} from './file-lines.fixture.ts'
import type { LocalService } from './local-service.ts'

const LINK = 'https://files.example/d/CODE/a.mkv'
const motor: LocalService = {
  base: 'http://127.0.0.1:11471/',
  kind: 'motor',
  remux: false,
}
const RELAY = `${motor.base}proxy/stream?d=${encodeURIComponent(LINK)}`
const file = indexedFile({
  tracks: [VIDEO_TRACK, subtitleTrack(2)],
  entries: { 2: lines(600) },
  minutes: 90,
})
const signal = new AbortController().signal

/** Only `open` answers, by ranges; anything else is a site without CORS. */
function host(open: string, status = 206) {
  const asked: string[] = []
  let sent = 0
  const fetcher = (async (input: string, init: RequestInit) => {
    asked.push(input)
    if (input !== open) throw new TypeError('Failed to fetch')
    const range = new Headers(init.headers).get('range')!
    const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(range)!
    const body = file.slice(Number(from), Number(to) + 1)
    sent += body.length
    return new Response(body, { status })
  }) as typeof fetch
  return { fetcher, asked, sent: () => sent }
}

void test('an installed Motor gives the index of a link no page may read, by the relay it always had', async () => {
  const { fetcher, asked, sent } = host(RELAY)
  const found = await referencesOf(
    { url: LINK, converted: true },
    { motor: async () => motor, signal, fetcher },
  )
  assert.equal(found.references[0]!.starts.length, 600)
  assert.deepEqual(new Set(asked), new Set([RELAY]))
  assert.ok(sent() < 200_000)
})

void test('with no Motor the page reads the file itself where its host allows, and else says so', async () => {
  const none = async () => null
  const open = host(LINK)
  const found = await referencesOf(
    { url: 'blob:playing', file: LINK },
    { motor: none, signal, fetcher: open.fetcher },
  )
  assert.equal(found.references.length, 1)
  const closed = host('')
  assert.deepEqual(
    await referencesOf(
      { url: LINK },
      { motor: none, signal, fetcher: closed.fetcher },
    ),
    { references: [], why: 'unreadable', failed: 'type_error' },
  )
  // A debrid's link is known to be closed to pages: it is not even asked.
  const debrid = host('')
  await referencesOf(
    { url: LINK, converted: true },
    { motor: none, signal, fetcher: debrid.fetcher },
  )
  assert.equal(debrid.asked.length, 0)
})

void test('a host that ignores the range is left before it sends the film', async () => {
  const { fetcher } = host(LINK, 200)
  const found = await referencesOf(
    { url: LINK },
    { motor: async () => null, signal, fetcher },
  )
  assert.equal(found.why, 'unreadable')
  assert.equal(found.failed, 'http_200')
})

void test('the next address answers, and why the first did not is told', async () => {
  const { fetcher } = host(LINK)
  const found = await referencesOf(
    { url: LINK },
    { motor: async () => motor, signal, fetcher },
  )
  assert.equal(found.references.length, 1)
  assert.equal(found.failed, 'type_error')
})

void test('a Motor that fails to answer is told, and the page reads the file itself', async () => {
  const { fetcher } = host(LINK)
  const found = await referencesOf(
    { url: LINK },
    {
      motor: () => Promise.reject(new DOMException('late', 'TimeoutError')),
      signal,
      fetcher,
    },
  )
  assert.equal(found.references.length, 1)
  assert.equal(found.failed, 'timeout_error')
})

void test("a torrent is read from the engine's own address", async () => {
  const url = `${motor.base}${'b'.repeat(40)}/0`
  const { fetcher, asked } = host(url)
  const found = await referencesOf(
    { url, local: true },
    { motor: async () => motor, signal, fetcher },
  )
  assert.equal(found.references.length, 1)
  assert.deepEqual(new Set(asked), new Set([url]))
})
