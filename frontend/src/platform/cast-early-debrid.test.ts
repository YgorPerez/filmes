// What a search for a Chromecast that still starts leaves in the debrid (#4334): nobody may ever play it.
import { PAGE_PROFILE } from '@filmes/finder/web-profile'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import { chromecasts, PLACE } from '../../test/chromecasts'
import { playbackFile } from '../../server/playback-file'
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

test.each(['503', 'timeout'])(
  'Cast still checks TorBox when Real-Debrid returns %s and waits for the receiver',
  async (failure) => {
    const it = await chromecasts(useFixture())
    await it.debrid('torbox')
    const rd = realDebrid([])
    const real = fetch
    rd.hooks.set('torrents', () => {
      if (failure === '503') return rejected(503, 25)
      throw new DOMException('Timed out', 'TimeoutError')
    })
    const box = fakeTorBox([
      ['b', { cached: false, filename: 'Film.2021.1080p.H264.AAC.mp4' }],
    ])
    const torbox = fetch
    vi.stubGlobal('fetch', (input: string, init: RequestInit) =>
      new URL(input).host === 'api.real-debrid.com'
        ? real(input, init)
        : torbox(input, init),
    )
    const code = await it.chooses(PLACE)
    await givesUp()
    expect(rd.log).toContain('torrents')
    expect(box.log).toContain('torrents/checkcached')
    expect(box.fetched).toEqual([])
    const tv = it.receiver()
    tv.takes(code)
    await vi.waitFor(() => expect(tv.answers).toContainEqual(['resolver', 409]))
    expect(box.fetched).toEqual(['b'])
    tv.ends()
  },
)

test('what the debrid would have to fetch waits for the receiver to ask', async () => {
  const it = await chromecasts(useFixture(), 'torbox')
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
  const it = await chromecasts(useFixture(), 'torbox')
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

/** The account holds the film, and what a check says of the converter. */
async function held(fixture: Fixture) {
  const it = await chromecasts(fixture)
  await it.debrid()
  const rd = realDebrid([['a', MP4]])
  rd.torrents.set('HELD', {
    hash: hashOf('a'),
    status: 'downloaded',
    selected: [1],
  })
  const { debridClient } = await import('../../server/debrid-clients')
  const state = await import('../../server/converter-state')
  const files = await import('../../server/converter-files')
  state.forgetConverterState()
  files.forgetConverterFiles()
  const client = debridClient({ service: 'real-debrid', key: it.key() })!
  const finds = async (verdict: 'up' | 'down') => {
    state.forgetConverterState()
    await state.converterVerdict({
      ...client,
      checkConverter: async () => verdict,
    })
  }
  const opened = () => rd.log.filter((path) => path === 'unrestrict/link')
  return { it, files, client, finds, opened }
}

test('a file is tied to its download for the converter only once the receiver took it', async () => {
  const { it, files, client, finds, opened } = await held(useFixture())
  await finds('up')
  const code = await it.chooses(PLACE)
  await searchEnds()
  expect(opened()).toHaveLength(1)
  const checkConverted = vi.fn<() => Promise<'unknown'>>(async () => 'unknown')
  // A page says that the converter gave none of it.
  const says = () =>
    files.checkFailedFile({ ...client, checkConverted }, 'DOWNLOAD1')
  await says()
  expect(checkConverted).not.toHaveBeenCalled()
  const tv = it.receiver()
  tv.takes(code)
  await vi.waitFor(() => expect(tv.answers).toContainEqual(['resolver', 200]))
  expect(opened()).toHaveLength(1)
  await says()
  expect(checkConverted).toHaveBeenCalledWith('DOWNLOAD1')
  tv.ends()
})

test('a converter found down after the early search has the files ranked again', async () => {
  const { it, finds, opened } = await held(useFixture())
  await finds('up')
  const code = await it.chooses(PLACE)
  await searchEnds()
  expect(opened()).toHaveLength(1)
  await finds('down')
  const tv = it.receiver()
  tv.takes(code)
  await vi.waitFor(() => expect(tv.answers).toContainEqual(['resolver', 200]))
  expect(opened()).toHaveLength(2)
  tv.ends()
})

test('the early search looks at no file that names no language, and takes part in no add of another', async () => {
  const it = await chromecasts(useFixture())
  await it.debrid()
  const unstated = { name: 'Film 2021 1080p H264 AAC mp4' }
  const rd = realDebrid([
    ['a', unstated],
    ['b', unstated],
  ])
  const { inLook, joinLook } = await import('../../server/shared-look')
  // A look added one of them, and goes on with it.
  const entry = { kind: 'torrents', id: 'LOOKED' } as const
  const look = joinLook(
    it.account(),
    playbackFile({ hash: hashOf('a'), index: 0 }),
  )
  look.uses(entry)
  await it.chooses(PLACE)
  await givesUp()
  expect(adds(rd)).toEqual([])
  expect(rd.torrents.size + rd.downloads.size).toBe(0)
  // It was the only one, and is still the last.
  expect(inLook(it.account(), entry)).toBe(true)
  expect(look.leave()).toEqual(entry)
})

test('only the active sender can open its resolved Cast media on a PC', async () => {
  const it = await chromecasts(useFixture())
  const first = await it.asksFirst()
  const url = 'https://28.download.real-debrid.com/d/ABC/movie.mkv'
  it.links.download = () => url
  const code = await it.chooses()
  const tv = it.browser()
  const mark = { 'x-finder-device': 'chromecast' }
  await it.send(tv, 'receber', { code }, mark)
  const file = await it.send(tv, 'resolver', first, mark)
  const { castMedia } = (await file.json()) as { castMedia: string }
  expect(castMedia).toMatch(/^[\w-]{43}$/)
  const drawn = { [PAGE_PROFILE]: await it.vera.inUse() }
  const ask = (motor: string, media = castMedia) =>
    it.send(it.vera, 'transmissao', { motor, media }, drawn)
  expect((await ask(code, url)).status).toBe(403)
  expect((await ask(await it.chooses())).status).toBe(403)
  const drawnTicket = await ask(code)
  const { ticket } = (await drawnTicket.json()) as { ticket: string }
  expect(ticket).toMatch(/^[\w-]{43}$/)
  const { serveTv } = await import('./households')
  const redeem = (token = ticket) =>
    it.scope.withRequestScope(() =>
      serveTv(
        new Request('https://finder.temestudo.cloud/api/tv/transmissao', {
          method: 'POST',
          headers: { 'x-finder-motor': 'cast' },
          body: JSON.stringify({ ticket: token }),
        }),
        'transmissao',
      ),
    )
  expect(await (await redeem()).json()).toEqual({ url })
  expect((await redeem()).status).toBe(403)
  const select = async () => {
    const answer = await it.send(
      it.vera,
      'transmissao',
      { motor: code, media: castMedia, track: '2', at: 61 },
      drawn,
    )
    return ((await answer.json()) as { ticket: string }).ticket
  }
  expect(await (await redeem(await select())).json()).toEqual({
    url,
    track: '2',
    at: 61,
  })
  for (let i = 0; i < 9; i++)
    expect((await it.send(tv, 'resolver', first, mark)).status).toBe(200)
  const renewal = await it.send(
    it.vera,
    'transmissao',
    { motor: code, media: castMedia, check: true },
    drawn,
  )
  expect(await renewal.json()).toEqual({ active: true })
  const expired = await select()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 21000)
  expect((await redeem(expired)).status).toBe(403)
  clock.mockRestore()
  const revoked = await select()
  await it.ends(code)
  expect((await redeem(revoked)).status).toBe(403)
  expect((await ask(code)).status).toBe(403)
})
