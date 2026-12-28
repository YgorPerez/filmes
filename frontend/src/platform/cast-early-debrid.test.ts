// What a search for a Chromecast that still starts leaves in the debrid (#4334): nobody may ever play it.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { chromecasts, PLACE } from '../../test/chromecasts'
import { hashOf, realDebrid, rejected } from '../../test/real-debrid'
import { fakeTorBox } from '../../test/torbox'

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

test('nor is what TorBox has cached added to the account', async () => {
  const it = await chromecasts(useFixture())
  await it.debrid('torbox')
  const box = fakeTorBox([
    ['a', { cached: true, filename: 'Film.2021.1080p.H264.AAC.mp4' }],
  ])
  await it.chooses(PLACE)
  await givesUp()
  expect(box.torrents.size).toBe(0)
  expect(box.log).not.toContain('torrents/createtorrent')
})

/** Real-Debrid does not say what it has ready: a file is added to find out. */
const MP4 = { name: 'Film 2021 1080p H264 AAC mp4' }
const adds = ({ log }: ReturnType<typeof realDebrid>) =>
  log.filter((path) => path.includes('addMagnet'))

test('nothing is added to Real-Debrid before the receiver asks, and then once', async () => {
  const it = await chromecasts(useFixture())
  await it.debrid()
  const rd = realDebrid([['a', MP4]])
  const code = await it.chooses(PLACE)
  await givesUp()
  expect(rd.torrents.size).toBe(0)
  const tv = it.receiver()
  tv.takes(code)
  await vi.waitFor(() => expect(tv.answers).toContainEqual(['resolver', 200]))
  expect(adds(rd)).toHaveLength(1)
  tv.ends()
})

test('a file it holds that does not open gives no turn to one it would add', async () => {
  const it = await chromecasts(useFixture())
  await it.debrid()
  const rd = realDebrid([
    ['a', MP4],
    ['b', MP4],
  ])
  rd.torrents.set('HELD', {
    hash: hashOf('a'),
    status: 'downloaded',
    selected: [1],
  })
  rd.hooks.set('unrestrict/link', () => rejected(503, 24))
  await it.chooses(PLACE)
  await givesUp()
  expect(rd.log).toContain('unrestrict/link')
  expect(adds(rd)).toEqual([])
})

test('a torrent that a check added is left to it', async () => {
  const it = await chromecasts(useFixture())
  await it.debrid()
  const rd = realDebrid([['a', MP4]])
  const entry = { kind: 'torrents', id: 'CHECKED' } as const
  rd.torrents.set(entry.id, {
    hash: hashOf('a'),
    status: 'downloaded',
    selected: [1],
  })
  const { isCheckEntry, moment, recordEntry } =
    await import('../../server/check-entries')
  recordEntry(it.account(), entry, moment())
  await it.chooses(PLACE)
  await givesUp()
  // The check still deletes it.
  expect(isCheckEntry(entry)).toBe(true)
  expect(rd.log).not.toContain('unrestrict/link')
})

test('the entry becomes the one of the play only once the receiver took the file', async () => {
  const it = await chromecasts(useFixture())
  const body = await it.asksFirst()
  await it.debrid()
  const rd = realDebrid([['a', MP4]])
  const entry = { kind: 'torrents', id: 'TAKEN' } as const
  rd.torrents.set(entry.id, {
    hash: hashOf('a'),
    status: 'downloaded',
    selected: [1],
  })
  const { isCheckEntry, moment, recordEntry } =
    await import('../../server/check-entries')
  const { resolves } = await it.starts(() =>
    rd.when(() => rd.log.includes('unrestrict/link')),
  )
  // No play took it yet, which would refuse this.
  expect(recordEntry(it.account(), entry, moment())).toBe(true)
  expect((await resolves(body)).status).toBe(200)
  expect(isCheckEntry(entry)).toBe(false)
  expect(rd.log.filter((path) => path === 'unrestrict/link')).toHaveLength(1)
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

const HERS = { name: 'Filme Dublado 2021 1080p H264 AAC mp4', neverReady: true }
const ENGLISH = { name: 'Film English 2021 1080p H264 AAC mp4' }
type Hers = { status?: string; selected?: number[] }
// The language comes first, for the early search too (#4669).
test.each<{ name: string; hers: Hers; refusedOnce?: true; hears: string }>([
  { name: 'has to be downloaded', hers: {}, hears: '409 preparing' },
  {
    name: 'is being downloaded',
    hers: { status: 'downloading', selected: [1] },
    hears: '409 preparing',
  },
  {
    name: 'did not open for the early search alone',
    hers: { status: 'downloaded', selected: [1] },
    refusedOnce: true,
    hears: '200 a',
  },
])(
  'a file in English that is ready never plays when the one in her language $name',
  async ({ hers, refusedOnce, hears }) => {
    const it = await chromecasts(useFixture())
    const body = await it.asksFirst()
    await it.debrid()
    const rd = realDebrid([
      ['a', HERS],
      ['b', ENGLISH],
    ])
    const { status, selected = [] } = hers
    if (status) rd.torrents.set('HERS', { hash: hashOf('a'), status, selected })
    rd.torrents.set('ENGLISH', {
      hash: hashOf('b'),
      status: 'downloaded',
      selected: [1],
    })
    if (refusedOnce)
      rd.hooks.set('unrestrict/link', () => {
        rd.hooks.delete('unrestrict/link')
        return rejected(451, 35)
      })
    const { resolves } = await it.starts()
    await searchEnds()
    const answer = await resolves(body)
    const { url, error } = (await answer.json()) as Record<string, string>
    const said = error ?? new URL(url!).pathname[1]
    expect(`${answer.status} ${said}`).toBe(hears)
  },
)
