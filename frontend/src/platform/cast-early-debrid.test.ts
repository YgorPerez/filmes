// What a search for a Chromecast that still starts leaves in the debrid (#4334): nobody may ever play it.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { chromecasts, FILM, MARK, PLACE } from '../../test/chromecasts'
import { realDebrid } from '../../test/real-debrid'
import { fakeTorBox, refusedBy } from '../../test/torbox'

beforeEach(() => {
  vi.spyOn(console, 'log').mockReturnValue(undefined)
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
})
afterEach(() => {
  vi.restoreAllMocks()
})

const logs = (line: string) =>
  vi.waitFor(() =>
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining(line)),
  )
/** The early search is over: with a file, or left to the receiver. */
const searchEnds = () => logs('resolver: site tv debrid')
const givesUp = () => logs('Cast ahead: left to the receiver')

test('what the debrid would have to fetch waits for the receiver to ask', async () => {
  const it = await chromecasts(useFixture())
  await it.debrid('torbox')
  const box = fakeTorBox([
    ['b', { cached: false, filename: 'Film.2021.1080p.H264.AAC.mp4' }],
  ])
  const code = await it.chooses(PLACE)
  await givesUp()
  expect(box.log).toContain('torrents/checkcached')
  expect(box.fetched).toEqual([])
  const tv = it.receiver()
  tv.takes(code)
  await vi.waitFor(() => expect(tv.answers).toContainEqual(['resolver', 409]))
  expect(box.fetched).toEqual(['b'])
  tv.ends()
})

test('a file it holds that does not open gives no turn to one the debrid would have to fetch', async () => {
  const it = await chromecasts(useFixture())
  await it.debrid('torbox')
  const box = fakeTorBox([
    ['a', { cached: true, filename: 'Film.2021.1080p.H264.AAC.mp4' }],
    ['b', { cached: false, filename: 'Film.2021.720p.H264.AAC.mp4' }],
  ])
  box.torrents.set(1, 'a')
  box.hooks.set('torrents/requestdl', refusedBy(500, 'LINK_OFFLINE'))
  await it.chooses(PLACE)
  await givesUp()
  expect(box.log).toContain('torrents/requestdl')
  expect(box.fetched).toEqual([])
})

/** Real-Debrid does not say what it has ready: a file is added to find out. */
const MP4 = { name: 'Film 2021 1080p H264 AAC mp4' }
const adds = ({ log }: ReturnType<typeof realDebrid>) =>
  log.filter((path) => path.includes('addMagnet'))

test('one torrent at most is added to Real-Debrid before the receiver asks', async () => {
  const it = await chromecasts(useFixture())
  await it.debrid()
  const rd = realDebrid([
    ['a', { ...MP4, neverReady: true }],
    ['b', MP4],
  ])
  await it.chooses(PLACE)
  await givesUp()
  expect(adds(rd)).toHaveLength(1)
})

test('the torrent an early search was adding is not added again', async () => {
  const it = await chromecasts(useFixture())
  const body = await it.asksFirst()
  await it.debrid()
  const rd = realDebrid([['a', MP4]])
  const release = rd.hold('torrents/addMagnet')
  // As the real one, it gives up when it is told to.
  const answers = fetch
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const { promise, reject } = Promise.withResolvers<never>()
    const { signal } = init
    signal?.addEventListener('abort', () => reject(signal.reason as Error))
    return Promise.race([answers(url, init), promise])
  })
  const code = await it.chooses(PLACE)
  await rd.when(() => adds(rd).length === 1)
  const tv = it.browser()
  await it.send(tv, 'receber', { code, film: FILM }, MARK)
  // Another play id: the early search stops, and this one starts at once.
  const stops = vi.spyOn(AbortController.prototype, 'abort')
  const own = it.send(tv, 'resolver', { ...body, play: 'x'.repeat(32) }, MARK)
  await vi.waitFor(() => expect(stops).toHaveBeenCalled())
  release()
  expect((await own).status).toBe(200)
  expect(adds(rd)).toHaveLength(1)
})

test('the key counts as playing only once the receiver took the file', async () => {
  const it = await chromecasts(useFixture())
  const body = await it.asksFirst()
  const { proxyRefusal, forgetRealDebridProxy } =
    await import('../../server/real-debrid-proxy')
  forgetRealDebridProxy()
  const { resolves } = await it.waits()
  await searchEnds()
  // Another home may still play through this server.
  expect(proxyRefusal(it.account(), 'another')).toBeUndefined()
  expect((await resolves(body)).status).toBe(200)
  expect(proxyRefusal(it.account(), 'another')).toBe('elsewhere')
})
