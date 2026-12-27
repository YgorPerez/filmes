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
    recap: { start: 0, end: 8.5, source: 'introdb', duration: 60 },
    intro: { start: 10, end: 30, source: 'introdb', duration: 60 },
    credits: { start: 50, end: 60, source: 'introdb', duration: 60 },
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
    credits: { start: 1500, end: 1560, source: 'introdb' },
  })
})

test('a post-credit scene does not certify the credits end as runtime', async () => {
  const body = JSON.parse(recorded('tt9050703-s1e2.json')) as Record<
    string,
    unknown
  >
  stub(() =>
    Response.json({ ...body, post_credits: { start_sec: 61, end_sec: 90 } }),
  )
  expect((await episodeMarkers(marked))?.intro).not.toHaveProperty('duration')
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
  expect((await episodeMarkers(marked))?.intro).toEqual({
    start: 10,
    end: 30,
    source: 'introdb',
    duration: 60,
  })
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

  expect((await episodeMarkers(marked))?.recap).toEqual({
    start: 0,
    end: 8.5,
    source: 'introdb',
    duration: 60,
  })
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

test('one weekly AniSkip download serves multiple episodes and keeps the last good timings on failure', async () => {
  const { refreshAniSkip, aniSkipTimes, hasAniSkip } = await import('./aniskip')
  const calls = stub(
    () =>
      new Response(readFileSync(recordings + '/anime/skip_times_public.csv')),
  )
  await refreshAniSkip()
  expect(aniSkipTimes(40938, 5)).toEqual([
    {
      source: 'aniskip',
      kind: 'intro',
      start: 67.75,
      end: 158.25,
      duration: 1420.146,
    },
  ])
  expect(aniSkipTimes(40938, 4)?.[0]?.kind).toBe('credits')
  expect(aniSkipTimes(40938, 6)).toBeUndefined()
  expect(calls).toHaveLength(1)
  stub(() => new Response('invalid'))
  await refreshAniSkip()
  expect(aniSkipTimes(40938, 5)?.[0]?.end).toBe(158.25)
  vi.stubEnv('FILMES_ANISKIP', 'off')
  expect(hasAniSkip()).toBe(false)
  const off = stub(() => {
    throw Error('no network')
  })
  await refreshAniSkip()
  expect(off).toEqual([])
})
