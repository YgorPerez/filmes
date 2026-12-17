import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { listenTo, readingToSend, readLocally } from './local-reading.ts'
import type { LocalService } from './local-service.ts'

const motor: LocalService = {
  base: 'http://127.0.0.1:11471/',
  kind: 'motor',
  remux: true,
}
const src = 'https://28.download.real-debrid.com/d/ABC/Film.mkv'
const asked = motor.base + 'filmes/listen?src=' + encodeURIComponent(src)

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
  const read = await listenTo(motor, src, fetcher)
  assert.deepEqual(calls, [asked])
  assert.deepEqual(read?.speech, [[1000, 2500]])
  assert.equal(read?.track?.language, 'en')
  // Stremio's service reads nothing.
  assert.equal(
    await listenTo({ ...motor, kind: 'stremio' }, src, fetcher),
    null,
  )
})

void test('only what the server asked for is sent: speech, the track, or that there is none', () => {
  const read = {
    done: true,
    speech: [[1000, 2500]] as [number, number][],
    noTrack: true,
  }
  assert.deepEqual(readingToSend(['speech'], read), { speech: [[1000, 2500]] })
  assert.deepEqual(readingToSend(['embedded'], read), { embedded: false })
  assert.equal(readingToSend(['embedded'], { done: true }), null)
  assert.equal(readingToSend(['speech'], { done: true, speech: [] }), null)
})

void test('the player waits for the whole reading, then sends it once', async () => {
  const { fetcher, calls } = listening(
    { done: false },
    { done: true, speech: [[0, 400]] },
  )
  const sent: object[] = []
  await readLocally(
    motor,
    src,
    ['speech', 'embedded'],
    (reading) => sent.push(reading),
    new AbortController().signal,
    fetcher,
    1,
  )
  assert.equal(calls.length, 2)
  assert.deepEqual(sent, [{ speech: [[0, 400]] }])
})

void test('a player that closes stops asking', async () => {
  const { fetcher, calls } = listening({ done: false })
  const stop = new AbortController()
  const sent: object[] = []
  const reading = readLocally(
    motor,
    src,
    ['speech'],
    (r) => sent.push(r),
    stop.signal,
    fetcher,
    60_000,
  )
  await new Promise((resolve) => setImmediate(resolve))
  stop.abort()
  await reading
  assert.equal(calls.length, 1)
  assert.deepEqual(sent, [])
})
