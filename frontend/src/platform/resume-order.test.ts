// The equivalents of an automatic resume (#4960) beside the order of a quality
// she picked, the files a search went through and the wait for a download
// (#4669), by the public playback API.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  ask,
  casa,
  failed,
  idOf,
  order,
  prompt,
  services,
  slow,
  TV,
  type Files,
} from '../../test/direct-resume'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { closeServerStages, serverStages } from '../../server/playback-stages'

beforeEach(() => {
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  vi.spyOn(console, 'log').mockReturnValue(undefined)
  closeServerStages()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  closeFileTracks()
  closeServerStages()
  forgetKeyFailures()
})

const named = (height: number, language: string) => ({
  name: `Film.2021.${height}p.H264.AAC.${language}.mp4`,
})
/** Two equal copies of each: 1080p and 720p in German, and 1080p in English. */
const PAIRS: Files = {
  a: { ...named(1080, 'German'), seeds: 90 },
  b: { ...named(1080, 'German'), seeds: 80 },
  c: { ...named(720, 'German'), seeds: 70 },
  d: { ...named(720, 'German'), seeds: 60 },
  e: { ...named(1080, 'English'), seeds: 95 },
  f: { ...named(1080, 'English'), seeds: 85 },
}
/** As Cast asks for the files of a quality, in German before any other. */
const IN_1080 = {
  requestedAudio: undefined,
  audio: 'de',
  exactQuality: 1080,
  marksAudio: true,
}
const QUALITIES = [
  ['she picked', { ...IN_1080, anyAudio: true }],
  ['kept from another play', IN_1080],
] as const

test.each(QUALITIES)(
  'in a quality %s how files opened moves equal copies alone, never across a language or a height',
  async (_, quality) => {
    const post = await casa(useFixture())
    services(PAIRS)
    for (const capabilities of [undefined, TV]) {
      const more = { ...quality, ...(capabilities && { capabilities }) }
      expect(await order(post, undefined, more)).toBe('abcdef')
      for (const [observed, listed] of [
        [slow('a'), 'bacdef'],
        [prompt('b'), 'bacdef'],
        [failed('c'), 'abdcef'],
        [prompt('f'), 'abcdfe'],
        // The whole of hers opened slowly, or not at all, and the other did.
        [{ ...slow('a', 'b'), ...prompt('d', 'e') }, 'abdcef'],
        [{ ...failed('a', 'b', 'c', 'd'), ...prompt('e', 'f') }, 'abcdef'],
      ] as const)
        expect(await order(post, observed, more)).toBe(listed)
    }
  },
)

test('a copy that a search went through has no other turn for having opened promptly', async () => {
  const post = await casa(useFixture())
  const given = services(PAIRS)
  const more = { ...QUALITIES[0][1], refresh: false }
  const opens = async (observed: object, gone: string) => {
    given.length = 0
    const failedFiles = gone.split('').map(idOf)
    const answer = await ask(post, observed, { ...more, failedFiles })
    expect(answer.status).toBe(200)
    return given.join('')
  }
  expect(await opens(slow('a'), '')).toBe('b')
  expect(await opens({ ...slow('a'), ...prompt('b') }, 'b')).toBe('a')
  expect(await opens({ ...slow('c'), ...prompt('b') }, 'ab')).toBe('d')
  expect(await opens(prompt('b', 'd'), 'abd')).toBe('c')
  expect(await opens(prompt('a', 'b', 'c', 'd'), 'abcd')).toBe('e')
})

test('a copy that opened promptly and is not ready any more leads no ready one', async () => {
  const post = await casa(useFixture())
  for (const [unready, usual] of [
    ['b', 'abcdef'],
    ['a', 'bacdef'],
  ] as const) {
    services({ ...PAIRS, [unready]: { ...PAIRS[unready], unready: true } })
    const ready = unready === 'a' ? 'b' : 'a'
    for (const observed of [
      undefined,
      prompt(unready),
      { ...slow(ready), ...prompt(unready) },
      { ...failed(ready), ...prompt(unready) },
    ])
      expect(await order(post, observed, QUALITIES[0][1])).toBe(usual)
  }
})

/** All that the server counted. */
const counted = () =>
  serverStages()
    .report()
    .resumes.map(({ mode, first, reason, opened, count }) =>
      [mode, first, reason, opened, count].join(' '),
    )
const RESUME = { refresh: false, resumed: true, waits: true }
/** The debrid fails as it is asked for the link. */
function serviceFails() {
  const send = fetch
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
    url.endsWith('/unrestrict/link')
      ? Promise.resolve(new Response(null, { status: 503 }))
      : send(url, init),
  )
}

test('a wait for a download counts one resume, also when the service fails in the middle', async () => {
  const post = await casa(useFixture())
  services({ a: { unready: true } })
  const look = async (more: object = {}) => {
    const { status } = await ask(post, undefined, { ...RESUME, ...more })
    return status
  }
  expect(await look()).toBe(409)
  expect(await look({ waiting: true })).toBe(409)
  // It is there, and the debrid does not give its link yet.
  services({ a: {} })
  serviceFails()
  expect(await look({ waiting: true })).toBe(502)
  expect(counted()).toEqual([])
  forgetKeyFailures()
  services({ a: {} })
  expect(await look({ waiting: true })).toBe(200)
  expect(counted()).toEqual(['cast unseen only-file unseen 1'])
})

test('a service that fails outside of a wait still counts, and what comes after a wait does too', async () => {
  const post = await casa(useFixture())
  services({ a: {} })
  serviceFails()
  expect((await ask(post, undefined, RESUME)).status).toBe(502)
  expect(counted()).toEqual(['cast unseen only-file none 1'])
  closeServerStages()
  forgetKeyFailures()
  // She asked for what comes after the download.
  services({ a: { seeds: 90 }, b: { unready: true } })
  const next = { ...RESUME, waiting: true, failedFiles: [idOf('b')] }
  expect((await ask(post, undefined, next)).status).toBe(200)
  expect(counted()).toEqual(['cast unseen only-file unseen 1'])
})

test('a receiver from before the count has the equal copy, and counts nothing', async () => {
  const post = await casa(useFixture())
  const given = services({ a: { seeds: 90 }, b: {} })
  const answer = await ask(post, slow('a'), { refresh: false })
  expect(answer.status).toBe(200)
  expect(given).toEqual(['b'])
  expect(counted()).toEqual([])
})
