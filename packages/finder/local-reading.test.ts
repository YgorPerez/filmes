import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { readLocally } from './local-reading.ts'
import type { LocalService } from './local-service.ts'

const motor: LocalService = {
  base: 'http://127.0.0.1:11471/',
  kind: 'motor',
  remux: true,
}
const src = 'https://28.download.real-debrid.com/d/ABC/Film.mkv'
const asked = motor.base + 'filmes/embedded?src=' + encodeURIComponent(src)

/** The Motor answers its readings in turn: no network. */
function listening(...answers: object[]) {
  const calls: string[] = []
  const fetcher = (async (input: string | URL | Request) => {
    calls.push(input instanceof Request ? input.url : input.toString())
    const answer = answers[Math.min(calls.length, answers.length) - 1]
    return Response.json(answer)
  }) as typeof fetch
  return { fetcher, calls }
}

void test('the Motor is asked for what it read of the file the player reads', async () => {
  const { fetcher, calls } = listening({
    done: true,
    speech: [[1000, 2500]],
    track: {
      language: 'en',
      vtt: 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi',
    },
  })
  const signal = new AbortController().signal
  const read = await readLocally(motor, src, signal, fetcher)
  assert.deepEqual(calls, [asked])
  assert.ok(read)
  assert.equal(read.language, 'en')
  assert.equal(
    await readLocally({ ...motor, kind: 'stremio' }, src, signal, fetcher),
    undefined,
  )
})

void test('the player waits for the embedded track and ignores unscoped speech', async () => {
  const signal = new AbortController().signal
  const { fetcher, calls } = listening(
    { done: false },
    { done: true, speech: [[0, 400]] },
  )
  assert.equal(await readLocally(motor, src, signal, fetcher, 1), undefined)
  assert.equal(calls.length, 2)
  assert.equal(
    await readLocally(
      motor,
      src,
      signal,
      listening({ done: true, noTrack: true }).fetcher,
    ),
    false,
  )
})

void test('a player that closes stops asking', async () => {
  const { fetcher, calls } = listening({ done: false })
  const stop = new AbortController()
  const reading = readLocally(motor, src, stop.signal, fetcher)
  await new Promise((resolve) => setImmediate(resolve))
  stop.abort()
  assert.equal(await reading, undefined)
  assert.equal(calls.length, 1)
})

void test('a legacy Motor never falls back to the combined speech endpoint', async () => {
  const calls: string[] = []
  const track = await readLocally(
    motor,
    src,
    new AbortController().signal,
    async (input) => {
      calls.push(input instanceof Request ? input.url : input.toString())
      return new Response(null, { status: 404 })
    },
  )
  assert.equal(track, undefined)
  assert.deepEqual(calls, [asked])
})
