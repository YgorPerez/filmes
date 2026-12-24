import { outsideLog } from '../test/outside-log'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { episodeMarkers, forgetMarkers } from './introdb'

const recordings = fileURLToPath(
  new URL('../../tests/fixture/gravacoes', import.meta.url),
)
const recorded = (name: string) =>
  readFileSync(recordings + '/introdb/' + name, 'utf8')

const marked = { show: 'tt9050703', season: 1, episode: 2 }
const unmarked = { show: 'tt9050703', season: 2, episode: 1 }

beforeEach(() => {
  forgetMarkers()
  vi.stubEnv('FILMES_GRAVACOES', undefined)
  onTestFinished(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
})

/** IntroDB answers `answer` and the URLs it was asked are kept. */
function stub(answer: (url: URL) => Promise<Response> | Response) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    if (!init.signal) throw new Error('IntroDB is asked with a signal')
    const url = new URL(input)
    asked.push(url.host + url.pathname + url.search)
    return answer(url)
  })
  return asked
}

test('the recap, the intro and where the credits start come from IntroDB, by the show and the episode', async () => {
  const asked = stub(() => new Response(recorded('tt9050703-s1e2.json')))

  expect(await episodeMarkers(marked)).toEqual({
    recap: { start: 0, end: 8.5 },
    intro: { start: 10, end: 30 },
    credits: { start: 50, end: 60 },
  })
  expect(asked).toEqual([
    'api.introdb.app/segments?imdb_id=tt9050703&season=1&episode=2',
  ])
})

test('an episode nobody timed has no markers, and IntroDB is asked once', async () => {
  const asked = stub(() => new Response(recorded('tt9050703-s2e1.json')))

  expect(await episodeMarkers(unmarked)).toBeUndefined()
  expect(await episodeMarkers(unmarked)).toBeUndefined()
  expect(asked).toHaveLength(1)
})

test('a segment that ends before it starts, or out of the episode, is left out', async () => {
  stub(
    () =>
      new Response(
        JSON.stringify({
          intro: { start_sec: 40, end_sec: 12 },
          recap: { start_sec: -3, end_sec: 'x' },
          outro: { start_sec: 1500, end_sec: 1560 },
        }),
      ),
  )

  expect(await episodeMarkers(marked)).toEqual({
    credits: { start: 1500, end: 1560 },
  })
})

test('a failing IntroDB plays the episode without markers, and is asked again later', async () => {
  const lines = outsideLog()
  let up = false
  const asked = stub(() =>
    up
      ? new Response(recorded('tt9050703-s1e2.json'))
      : new Response('{"error":"down"}', { status: 503 }),
  )

  expect(await episodeMarkers(marked)).toBeUndefined()
  expect(lines()).toEqual(['outside: introdb markers: status 503'])
  up = true
  vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ['Date'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  expect((await episodeMarkers(marked))?.intro).toEqual({ start: 10, end: 30 })
  expect(asked).toHaveLength(2)
})

test('an IntroDB that does not answer in time plays the episode without markers', async () => {
  const lines = outsideLog()
  stub(() => {
    throw new DOMException('The operation timed out.', 'TimeoutError')
  })

  expect(await episodeMarkers(marked)).toBeUndefined()
  expect(lines()).toEqual(['outside: introdb markers: timeout'])
})

test('with recordings, the markers come from them and never from the network', async () => {
  vi.stubEnv('FILMES_GRAVACOES', recordings)
  const asked = stub(() => {
    throw new Error('no network in tests')
  })

  expect((await episodeMarkers(marked))?.recap).toEqual({ start: 0, end: 8.5 })
  expect(
    await episodeMarkers({ show: 'tt9050703', season: 1, episode: 1 }),
  ).toBeUndefined()
  expect(asked).toEqual([])
})

test('a film or a malformed episode asks nothing', async () => {
  const asked = stub(() => new Response('{}'))

  expect(
    await episodeMarkers({ show: 'tt9050703', season: 0, episode: 2 }),
  ).toBeUndefined()
  expect(
    await episodeMarkers({ show: 'not-an-id', season: 1, episode: 2 }),
  ).toBeUndefined()
  expect(asked).toEqual([])
})
