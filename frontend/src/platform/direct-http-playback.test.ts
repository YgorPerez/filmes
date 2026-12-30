import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { closeCheckEntries } from '../../server/check-entries'
import { stremioAddon } from '../../server/addons/stremio'
import { forgetDirectLinks } from '../../server/direct-probe'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { playbackFile } from '../../server/playback-file'
import { forgetAddonAnswers } from '../../server/sources'
import {
  pairedDevice,
  saveDebrid,
  tvCasa,
  tvOrigin,
  tvOwner,
} from '../../test/finder'
import {
  audioTrack,
  hevcSetup,
  matroska,
  videoTrack,
} from '../../test/matroska'
import { hashOf, realDebrid, type Listed } from '../../test/real-debrid'
import { fakeTorBox, type TorBoxFile } from '../../test/torbox'
import { tvPairing, tvRequest } from './households'

// Direct HTTP (#3602): an `https://` stream of an addon plays after what the
// Casa's debrid has ready and before the device's own peers, once the server
// asked the link for it.

/** The addresses each name has; any other is public. */
const { names } = vi.hoisted(() => ({ names: new Map<string, string[]>() }))
vi.mock('node:dns/promises', async (original) => ({
  ...(await original<typeof import('node:dns/promises')>()),
  lookup: async (host: string) =>
    (names.get(host) ?? ['93.184.215.14']).map((address) => ({
      address,
      family: address.includes(':') ? 6 : 4,
    })),
}))

type Link = {
  url?: string
  name?: string
  title?: string
  filename?: string
  headers?: Record<string, unknown>
  hints?: object
}
const link = (path: string, more: Link = {}) => ({
  name: more.name ?? '1080p',
  title: more.title ?? 'Filme Dublado',
  url: more.url ?? `https://vod.example/SECRET/${path}`,
  behaviorHints: {
    filename: more.filename,
    ...(more.headers && { proxyHeaders: { request: more.headers } }),
    ...more.hints,
  },
})
const torrent = (letter: string, name = '1080p') => ({
  name,
  title: 'Filme Dublado 👤 40',
  infoHash: hashOf(letter),
  fileIdx: 0,
  behaviorHints: { filename: letter + '.mkv' },
})
const at = (path: string) => `https://vod.example/SECRET/${path}`

type Asked = { method: string; url: string; headers: Record<string, string> }
type Probe = (asked: Asked, signal: AbortSignal) => Response | Promise<Response>
const video = () =>
  new Response(null, { headers: { 'content-type': 'video/mp4' } })

type Answer = {
  status: number
  url?: string
  headers?: Record<string, string>
  error?: string
  fileId: string
  next?: number
  torrent?: { infoHash: string }
  rejectedFiles?: string[]
  advance?: { fileId: string }
  failures?: Record<string, string>
  sourceDetails: {
    fileId: string
    next: number
    addons: string[]
    audio: string[]
    audioEvidence?: string
    ambiguousAudio?: boolean
    assumedAudio?: boolean
  }[]
}

let logged: string[]
beforeEach(() => {
  logged = []
  names.clear()
  forgetDirectLinks()
  // Each simulated account numbers its entries from 1.
  closeCheckEntries()
  closeFileTracks()
  forgetAddonAnswers()
  forgetKeyFailures()
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 20, 12) })
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  onTestFinished(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    if (logged.some((line) => /SECRET|https?:|vod\.example|\.test/.test(line)))
      throw new Error('an address in the log')
  })
})
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

/** What the app says of itself: it sends a link's headers. */
const app = { torrents: true, capabilities: { linkHeaders: true } }
const stepped = {
  pressed: true,
  waits: true,
  step: true,
  failedFiles: [] as string[],
  sources: true,
}

/** Bruno's Casa, where Torrentio lists `streams`, with TorBox when there are
 * `files`, or Real-Debrid when there are `held` ones. MediaFusion lists
 * `theirs`. `probe` answers for the links. */
async function casa(
  fixture: Fixture,
  streams: object[],
  {
    files,
    held,
    key = 'fake-key-direct',
    theirs = [],
    probe = video,
  }: {
    files?: [string, TorBoxFile][]
    held?: [string, Listed][]
    key?: string
    theirs?: object[]
    probe?: Probe
  } = {},
) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  if (files) {
    await saveDebrid(engine, 'torbox', key)
    fakeTorBox(files)
  }
  if (held) await saveDebrid(engine, 'real-debrid', key)
  const rd = held && realDebrid(held)
  const others = files || held ? globalThis.fetch : undefined
  const asked: Asked[] = []
  const hooks = { probe }
  vi.stubGlobal(
    'fetch',
    async (input: string | URL, init: RequestInit = {}) => {
      const url = new URL(input)
      if (url.host === 'torrentio.test') {
        const listed = others
          ? ((await (await others(input, init)).json()) as {
              streams: object[]
            })
          : { streams: [] }
        return Response.json({ streams: [...listed.streams, ...streams] })
      }
      if (url.pathname.startsWith('/public/stream/'))
        return Response.json({ streams: theirs })
      if (/^(?:torrentio|brazuca)\.test$|^api\.|^cdn\./.test(url.host)) {
        if (others) return others(input, init)
        throw new TypeError('fetch failed')
      }
      const one = {
        method: init.method ?? 'GET',
        url: url.href,
        headers: Object.fromEntries(new Headers(init.headers)),
      }
      expect(init.redirect).toBe('manual')
      asked.push(one)
      return hooks.probe(one, init.signal!)
    },
  )
  const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
  const read = async (reply: Response) =>
    ({ status: reply.status, ...((await reply.json()) as object) }) as Answer
  return {
    rd,
    asked,
    hooks,
    device: async (body: object = {}) =>
      read(
        await api('resolver', deviceToken, {
          ...film,
          ...app,
          ...stepped,
          ...body,
        }),
      ),
    /** What a Download of the app asks. */
    download: async (body: object = {}) =>
      read(await api('resolver', deviceToken, { ...film, ...body })),
    site: async (body: object = {}) =>
      read(
        await tvRequest(
          new Request(`${tvOrigin}/api/tv/resolver`, {
            method: 'POST',
            headers: { origin: tvOrigin },
            body: JSON.stringify({
              ...film,
              ...stepped,
              browser: true,
              independent: true,
              ...body,
            }),
          }),
          'resolver',
          engine,
          tvPairing(),
          tvOrigin,
          tvOwner,
        ),
      ),
  }
}

test("a Casa without debrid plays a link ahead of the device's own peers", async () => {
  const { device, asked } = await casa(useFixture(), [
    torrent('a'),
    link('one.mp4'),
  ])
  const played = await device()
  expect(played).toMatchObject({ status: 200, url: at('one.mp4') })
  expect(played.torrent).toBeUndefined()
  expect(asked.map(({ method, url }) => [method, url])).toEqual([
    ['HEAD', at('one.mp4')],
  ])
  // The player failed on it: her peers are next.
  expect(await device({ failedFiles: [played.fileId] })).toMatchObject({
    torrent: { infoHash: hashOf('a') },
  })
  expect(played.sourceDetails).toHaveLength(2)
})

test('a link that the network does not carry goes after one that it does, and after such a file (#5448)', async () => {
  const sized = (path: string, gigabytes: number) =>
    link(path, { title: `Filme Dublado 💾 ${gigabytes} GB` })
  const { device } = await casa(
    useFixture(),
    [sized('heavy.mp4', 110), sized('light.mp4', 4)],
    { files: [['a', { cached: true, name: 'Filme Dublado 720p 💾 2 GB' }]] },
  )
  const opens = async (body: object) => {
    const failedFiles: string[] = []
    const urls: string[] = []
    for (let i = 0; i < 3; i++) {
      const { url, fileId } = await device({ ...body, failedFiles })
      urls.push(url!)
      failedFiles.push(fileId)
    }
    return urls
  }
  const file = 'https://cdn.example/a/film/0'
  expect(await opens({})).toEqual([at('heavy.mp4'), at('light.mp4'), file])
  expect(await opens({ networkSpeed: 5_000_000 })).toEqual([
    at('light.mp4'),
    file,
    at('heavy.mp4'),
  ])
})

test('a link in another language stays behind her language, and a lower one ahead of the peers', async () => {
  const { device } = await casa(useFixture(), [
    torrent('a', '2160p'),
    link('en.mp4', { title: 'Film English', name: '2160p' }),
    link('low.mp4', { name: '720p' }),
  ])
  const { url, sourceDetails } = await device()
  expect(url).toBe(at('low.mp4'))
  expect(sourceDetails.map(({ next }) => next)).toEqual([1, 2, 3])
  const low = sourceDetails[0]!.fileId
  const next = await device({ failedFiles: [low] })
  expect(next.torrent?.infoHash).toBe(hashOf('a'))
  expect(await device({ failedFiles: [low, next.fileId] })).toMatchObject({
    url: at('en.mp4'),
  })
})

const found = (body: object) => new Response(null, body as ResponseInit)
const redirect = (location: string) =>
  found({ status: 302, headers: { location } })

test('what TorBox has ready in her language at 1080p plays first; a link fills what it lacks', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [link('two.mp4', { name: '2160p' }), link('one.mp4')],
    {
      files: [
        ['a', { cached: true, name: 'Filme Dublado 1080p' }],
        ['b', { cached: true, name: 'Filme Dublado 720p' }],
        ['c', { name: 'Filme Dublado 1080p' }],
      ],
    },
  )
  const order: string[] = []
  const failedFiles: string[] = []
  for (let i = 0; i < 3; i++) {
    const { url, fileId } = await device({ failedFiles })
    order.push(url!)
    failedFiles.push(fileId)
  }
  expect(order).toEqual([
    'https://cdn.example/a/film/0',
    at('two.mp4'),
    at('one.mp4'),
  ])
  // Then the order the files had without the links: her peers have the 1080p
  // TorBox lacks, and TorBox a 720p.
  const peers = await device({ failedFiles })
  expect(peers.torrent?.infoHash).toBe(hashOf('c'))
  expect(
    await device({ failedFiles: [...failedFiles, peers.fileId] }),
  ).toMatchObject({ url: 'https://cdn.example/b/film/0' })
  // What the debrid opened asked for no link.
  expect(asked).toHaveLength(2)
})

test('a cached NZB plays before a link, and one TorBox lacks waits behind it', async () => {
  const { device } = await casa(useFixture(), [link('one.mp4')], {
    files: [
      ['a', { usenet: true, cached: true, name: 'Filme Dublado 1080p' }],
      ['b', { usenet: true, name: 'Filme Dublado 1080p' }],
      ['c', { cached: true, name: 'Filme Dublado 720p' }],
    ],
  })
  const order: string[] = []
  const failedFiles: string[] = []
  for (let i = 0; i < 3; i++) {
    const { url, fileId } = await device({ failedFiles })
    order.push(url!)
    failedFiles.push(fileId)
  }
  expect(order).toEqual([
    'https://cdn.example/a/film/0',
    at('one.mp4'),
    'https://cdn.example/c/film/0',
  ])
})

test('once the links are dead, TorBox fetches the NZB it lacks', async () => {
  const { device, asked } = await casa(useFixture(), [link('one.mp4')], {
    files: [['a', { usenet: true, name: 'Filme Dublado 1080p' }]],
    probe: () => found({ status: 404 }),
  })
  expect(await device()).toMatchObject({
    status: 202,
    advance: { reason: 'preparing', remaining: 0 },
  })
  // For a client that does not go file by file too; the link stays dead.
  expect(
    await device({ step: undefined, failedFiles: undefined }),
  ).toMatchObject({ status: 409, error: 'preparing' })
  expect(asked).toHaveLength(1)
})

const dubbed = { name: 'Filme Dublado 1080p' }

test('a 1080p that Real-Debrid may have is asked of it before a link, on a device with its own peers too', async () => {
  const { device, asked } = await casa(useFixture(), [link('one.mp4')], {
    held: [['a', dubbed]],
  })
  expect(await device()).toMatchObject({
    status: 200,
    url: 'https://cdn.example/a1.mkv',
  })
  expect(asked).toEqual([])
})

test('what Real-Debrid refuses with 451 file_restricted gives way to a link', async () => {
  const { device, download, rd } = await casa(useFixture(), [link('one.mp4')], {
    held: [['b', { ...dubbed, refused: true }]],
  })
  const step = await device()
  expect(step).toMatchObject({
    status: 202,
    advance: { reason: 'file_restricted', remaining: 1 },
  })
  const { fileId } = (step as unknown as { advance: { fileId: string } })
    .advance
  expect(await device({ failedFiles: [fileId] })).toMatchObject({
    status: 200,
    url: at('one.mp4'),
  })
  // The refusal is remembered: the next play goes straight to the link.
  expect(await device()).toMatchObject({ status: 200, url: at('one.mp4') })
  expect(await download()).toMatchObject({ status: 200, url: at('one.mp4') })
  expect(rd!.log.filter((path) => path === 'torrents/addMagnet')).toHaveLength(
    1,
  )
})

test('a file the debrid refused goes after a link in another language in the next play (#5011)', async () => {
  const { device } = await casa(
    useFixture(),
    [link('en.mp4', { title: 'Film English' })],
    {
      key: 'fake-key-direct-refused',
      held: [['b', { ...dubbed, refused: true }]],
    },
  )
  const alone = { torrents: undefined }
  expect(await device(alone)).toMatchObject({
    advance: { reason: 'file_restricted' },
  })
  expect(await device(alone)).toMatchObject({ status: 200, url: at('en.mp4') })
})

/** One play that goes on past `refused` files of the title; how it ended. */
async function pastRefusals(
  fixture: Fixture,
  refused: number,
  links: object[],
) {
  const letters = ['a', 'b', 'c', 'd'].slice(0, refused)
  const { device, rd } = await casa(fixture, links, {
    key: `fake-key-direct-title-${refused}-${links.length}`,
    held: [
      ...letters.map((l): [string, Listed] => [
        l,
        { ...dubbed, refused: true },
      ]),
      ['e', dubbed],
    ],
  })
  const failedFiles: string[] = []
  // Files of the same rank come in the order the addon lists them.
  for (const _ of letters) {
    const step = (await device({ torrents: undefined, failedFiles })) as Answer
    expect(step).toMatchObject({ advance: { reason: 'file_restricted' } })
    failedFiles.push(step.advance!.fileId)
  }
  const added = () => rd!.log.filter((p) => p === 'torrents/addMagnet').length
  expect(added()).toBe(refused)
  return { ended: await device({ torrents: undefined, failedFiles }), added }
}

test('after three refusals of a title, a link goes before the files Real-Debrid was not asked for (#5112)', async () => {
  const { ended, added } = await pastRefusals(useFixture(), 3, [
    link('one.mp4'),
  ])
  expect(ended).toMatchObject({ status: 200, url: at('one.mp4') })
  expect(added()).toBe(3)
})

test.each([
  [
    'whose add was not answered in time',
    'torrents/addMagnet',
    () => {
      throw new DOMException('late', 'TimeoutError')
    },
  ],
  [
    'whose link met an outage',
    'unrestrict/link',
    () => Response.json({ error_code: 25 }, { status: 503 }),
  ],
])(
  'files of a title %s are no refusals of it, and the next play asks for them before a link (#4669, #5112)',
  async (_, path, fails) => {
    const letters = ['a', 'b', 'c', 'd']
    const { device, rd } = await casa(useFixture(), [link('one.mp4')], {
      key: `fake-key-direct-late-${path.length}`,
      held: letters.map((l): [string, Listed] => [l, dubbed]),
    })
    rd!.hooks.set(path, fails)
    const ids = letters.map((l) => playbackFile({ hash: hashOf(l), index: 0 }))
    for (const at of ids.keys()) {
      await device({ torrents: undefined, failedFiles: ids.slice(0, at) })
      // How the key rests after an outage is another rule.
      forgetKeyFailures()
    }
    expect(rd!.log.filter((one) => one === path).length).toBeGreaterThan(2)
    rd!.hooks.clear()
    expect(await device({ torrents: undefined })).toMatchObject({
      status: 200,
      url: 'https://cdn.example/a1.mkv',
    })
  },
)

test('two refusals say nothing of the title, and neither do three without a link in her language', async () => {
  const opened = { status: 200, url: 'https://cdn.example/e1.mkv' }
  const two = await pastRefusals(useFixture(), 2, [link('one.mp4')])
  expect(two.ended).toMatchObject(opened)
  const other = link('en.mp4', { title: 'Film English' })
  const three = await pastRefusals(useFixture(), 3, [other, other])
  expect(three.ended).toMatchObject(opened)
})

test("a file Real-Debrid still has to fetch gives way to a link, and to the device's own peers without one", async () => {
  const { device, asked } = await casa(
    useFixture(),
    [link('one.mp4'), link('en.mp4', { title: 'Film English' })],
    { held: [['c', { ...dubbed, neverReady: true }]] },
  )
  const played = await device()
  expect(played).toMatchObject({ status: 200, url: at('one.mp4') })
  // The player failed on it. One in another language stays behind her peers.
  expect(await device({ failedFiles: [played.fileId] })).toMatchObject({
    torrent: { infoHash: hashOf('c') },
  })
  expect(asked.map(({ url }) => url)).toEqual([at('one.mp4')])
})

test('a link in another language leaves the file to the peers, which bring it sooner', async () => {
  const { device, rd } = await casa(
    useFixture(),
    [link('en.mp4', { title: 'Film English' })],
    { held: [['d', dubbed]] },
  )
  expect(await device()).toMatchObject({ torrent: { infoHash: hashOf('d') } })
  expect(rd!.log).toEqual(['torrents'])
})

test('a link goes ahead of a 1080p the debrid refused, for a client that does not go file by file too', async () => {
  const { download } = await casa(useFixture(), [link('one.mp4')], {
    files: [
      [
        'a',
        {
          cached: true,
          name: 'Filme Dublado 1080p',
          files: { 0: 'readme.txt', 1: 'other.txt' },
        },
      ],
      [
        'b',
        {
          cached: true,
          name: 'Filme Dublado 1080p',
          files: { 0: 'readme.txt', 1: 'other.txt' },
        },
      ],
    ],
  })
  expect(await download()).toMatchObject({ status: 200, url: at('one.mp4') })
})

test('a dead link is skipped before the player, and not asked for again for 15 minutes', async () => {
  const { device, asked, hooks } = await casa(
    useFixture(),
    [
      link('gone.mp4'),
      link('page.mp4'),
      link('down.mp4'),
      link('one.mp4'),
      torrent('a'),
    ],
    {
      probe: ({ url }) => {
        if (url.endsWith('gone.mp4')) return found({ status: 404 })
        if (url.endsWith('page.mp4'))
          return found({ headers: { 'content-type': 'Text/HTML; charset=x' } })
        if (url.endsWith('down.mp4')) throw new TypeError('SECRET refused')
        return video()
      },
    },
  )
  const played = await device()
  expect(played).toMatchObject({ url: at('one.mp4') })
  expect(played.rejectedFiles).toHaveLength(3)
  expect(asked).toHaveLength(4)
  expect(logged.filter((line) => line.includes('resolver direct'))).toEqual([
    'Finder resolver direct status 404',
    'Finder resolver direct page',
    'Finder resolver direct unreachable TypeError',
  ])
  hooks.probe = video
  later(14 * 60_000)
  expect(await device()).toMatchObject({ url: at('one.mp4') })
  expect(asked).toHaveLength(5)
  later(2 * 60_000)
  expect(await device()).toMatchObject({ url: at('gone.mp4') })
})

test('a server that refuses HEAD is asked for the first byte', async () => {
  const { device, asked } = await casa(useFixture(), [link('one.mp4')], {
    probe: ({ method }) =>
      method === 'HEAD' ? found({ status: 405 }) : found({ status: 206 }),
  })
  expect(await device()).toMatchObject({ url: at('one.mp4') })
  expect(asked.map(({ method, headers }) => [method, headers.range])).toEqual([
    ['HEAD', undefined],
    ['GET', 'bytes=0-0'],
  ])
})

test('a link that does not answer in 2.5 s gives way to the next', async () => {
  const { device } = await casa(
    useFixture(),
    [link('slow.mp4'), link('one.mp4')],
    {
      probe: ({ url }, signal) =>
        url.endsWith('one.mp4')
          ? video()
          : new Promise((_, reject) => {
              signal.addEventListener('abort', () => reject(signal.reason))
            }),
    },
  )
  const began = performance.now()
  expect(await device()).toMatchObject({ url: at('one.mp4') })
  expect(performance.now() - began).toBeGreaterThan(2400)
  expect(logged).toContain('Finder resolver direct timeout')
})

const silent: Probe = (_, signal) =>
  new Promise((_resolve, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason)),
  )

test('silent links in a row take little more than one, and the best that answers plays (failure 76)', async () => {
  const { device, asked } = await casa(
    useFixture(),
    ['1', '2', '3', '4'].map((n) => link(`${n}.mp4`)),
    {
      probe: (one, signal) =>
        /[12]\.mp4$/.test(one.url) ? silent(one, signal) : video(),
    },
  )
  const started = performance.now()
  // The fourth answers long before the first two are over, and waits its turn.
  expect(await device()).toMatchObject({ status: 200, url: at('3.mp4') })
  // One after the other they took over 5 s.
  expect(performance.now() - started).toBeLessThan(4200)
  expect(asked.map(({ url }) => url)).toEqual(
    ['1', '2', '3', '4'].map((n) => at(`${n}.mp4`)),
  )
})

test('a slow link that answers still plays, and the ones asked for beside it count for nothing (failure 76)', async () => {
  const { device, asked, hooks } = await casa(
    useFixture(),
    ['1', '2', '3', '4', '5', '6'].map((n) => link(`${n}.mp4`)),
    {
      probe: async (one, signal) => {
        if (!one.url.endsWith('1.mp4')) return silent(one, signal)
        await new Promise((resolve) => setTimeout(resolve, 1300))
        return video()
      },
    },
  )
  const play = 'p'.repeat(16)
  const played = await device({ play })
  expect(played).toMatchObject({ status: 200, url: at('1.mp4') })
  expect(asked).toHaveLength(3)
  // They were stopped, and not found dead: the play may still open four.
  hooks.probe = video
  const failedFiles = [played.fileId]
  for (const n of ['2', '3', '4', '5']) {
    const next = await device({ play, failedFiles })
    expect(next).toMatchObject({ status: 200, url: at(`${n}.mp4`) })
    failedFiles.push(next.fileId)
  }
})

test('one play asks for at most five links, over all its requests', async () => {
  const links = Array.from({ length: 7 }, (_, i) => link(`${i}.mp4`))
  const { device, asked, hooks } = await casa(
    useFixture(),
    [...links, torrent('a')],
    {
      probe: () => found({ status: 503 }),
    },
  )
  const peers = { torrent: { infoHash: hashOf('a') } }
  expect(await device({ play: 'play-number-1' })).toMatchObject(peers)
  expect(asked).toHaveLength(5)
  hooks.probe = video
  expect(await device({ play: 'play-number-1' })).toMatchObject(peers)
  expect(asked).toHaveLength(5)
  expect(await device({ play: 'play-number-2' })).toMatchObject({
    url: at('5.mp4'),
  })
})

test('the redirects are followed, at most three, and what plays is where they end', async () => {
  const hop = (url: string) => /(\d)\.mp4$/.exec(url)![1]!
  const { device } = await casa(useFixture(), [link('4.mp4'), link('3.mp4')], {
    probe: ({ url }) =>
      hop(url) === '0'
        ? video()
        : redirect(`/SECRET/${Number(hop(url)) - 1}.mp4`),
  })
  expect(await device()).toMatchObject({ url: at('0.mp4') })
  expect(logged).toContain('Finder resolver direct redirects')
})

test('no address that is unsafe is asked for: the listed one, what its name resolves to, or a redirect', async () => {
  const unsafe = [
    'http://vod.example/SECRET.mp4',
    'https://user:SECRET@vod.example/a.mp4',
    'https://localhost/SECRET.mp4',
    'https://127.0.0.1/SECRET.mp4',
    'https://2130706433/SECRET.mp4',
    'https://10.0.0.8/SECRET.mp4',
    'https://192.168.0.1/SECRET.mp4',
    'https://169.254.169.254/SECRET.mp4',
    'https://[::1]/SECRET.mp4',
    'https://[fd00::1]/SECRET.mp4',
    'https://[::ffff:10.0.0.1]/SECRET.mp4',
    'https://torrentio.test./SECRET.mp4',
    'file:///SECRET.mp4',
  ]
  names.set('inside.example', ['93.184.215.14', '10.1.2.3'])
  names.set('inside6.example', ['fe80::1'])
  names.set('nowhere.example', [])
  const { device, asked, hooks } = await casa(
    useFixture(),
    [
      ...unsafe.map((url) => link('', { url })),
      link('', { url: 'https://inside.example/SECRET.mp4' }),
      link('', { url: 'https://inside6.example/SECRET.mp4' }),
      link('', { url: 'https://nowhere.example/SECRET.mp4' }),
      link('hop.mp4'),
      torrent('a'),
    ],
    { probe: () => redirect('https://192.168.0.1/SECRET.mp4') },
  )
  const played = await device()
  expect(played.torrent?.infoHash).toBe(hashOf('a'))
  // Only the ones whose address says nothing are listed at all.
  expect(played.sourceDetails).toHaveLength(5)
  expect(asked.map(({ url }) => url)).toEqual([at('hop.mp4')])
  for (const target of [
    'http://vod.example/SECRET.mp4',
    'https://user:SECRET@vod.example/b.mp4',
    'https://inside.example/SECRET.mp4',
  ]) {
    forgetDirectLinks()
    asked.length = 0
    hooks.probe = () => redirect(target)
    expect((await device()).torrent?.infoHash).toBe(hashOf('a'))
    expect(asked.map(({ url }) => url)).toEqual([at('hop.mp4')])
  }
})

test('the app gets the headers a link asks for, and none that is not on the list', async () => {
  const { device, asked } = await casa(useFixture(), [
    link('one.m3u8', {
      headers: {
        referer: 'https://site.example/',
        Origin: 'https://site.example',
        'User-Agent': 'Player',
        Authorization: 'Bearer SECRET',
        Cookie: 'SECRET',
        'X-Key': 'SECRET',
      },
    }),
  ])
  const sent = {
    Referer: 'https://site.example/',
    Origin: 'https://site.example',
    'User-Agent': 'Player',
  }
  const { url, headers } = await device()
  expect({ url, headers }).toEqual({ url: at('one.m3u8'), headers: sent })
  expect(asked[0]!.headers).toEqual({
    referer: sent.Referer,
    origin: sent.Origin,
    'user-agent': sent['User-Agent'],
  })
})

test('a Download, and an app that sends no headers, take one file that asks for none', async () => {
  const headers = { Referer: 'https://site.example/' }
  const { download, asked } = await casa(
    useFixture(),
    [
      link('gated.mp4', { headers }),
      link('key.mp4', { headers: { Authorization: 'Bearer SECRET' } }),
      link('list.m3u8'),
      link('hidden'),
      link('one.mp4'),
    ],
    {
      probe: ({ url }) =>
        url.endsWith('hidden')
          ? found({
              headers: { 'content-type': 'application/vnd.apple.mpegurl' },
            })
          : video(),
    },
  )
  const { status, url, headers: sent } = await download({ quality: 1080 })
  expect({ status, url, sent }).toEqual({
    status: 200,
    url: at('one.mp4'),
    sent: undefined,
  })
  expect(asked.map((one) => one.url)).toEqual([at('hidden'), at('one.mp4')])
})

test('the website takes only a link its browser opens as it is', async () => {
  const { site } = await casa(
    useFixture(),
    [
      link('gated.mp4', { headers: { Referer: 'https://site.example/' } }),
      link('list.m3u8'),
      link('film.mkv'),
      link('not-ready.mp4', { hints: { notWebReady: true } }),
      link('unknown'),
      link('dts.mp4', { title: 'Filme Dublado DTS' }),
      link('one.mp4'),
      torrent('a'),
    ],
    {
      probe: ({ url }) =>
        url.endsWith('unknown')
          ? found({ headers: { 'content-type': 'video/x-matroska' } })
          : video(),
    },
  )
  const capabilities = {
    video: ['H.264'],
    audio: [],
    nativeContainers: ['mp4', 'webm'],
  }
  const played = await site({ capabilities })
  expect(played).toMatchObject({ status: 200, url: at('one.mp4') })
  expect(played.headers).toBeUndefined()
  // With no other left, the torrent goes to the app: no link in its list.
  const none = await site({
    capabilities,
    failedFiles: played.sourceDetails.map(({ fileId }) => fileId),
  })
  expect(none).toMatchObject({ status: 422, error: 'torrent_only' })
  expect(JSON.stringify(none)).not.toContain('SECRET')
})

test('a link under the address of the addon, which may carry a key, is left out', async () => {
  const base = 'https://addon.example/SECRET-key/'
  vi.stubGlobal('fetch', async () =>
    Response.json({
      streams: [
        link('', { url: base + 'play/one.mp4' }),
        link('', { url: 'https://addon.example/play/two.mp4' }),
        link('', { url: 'https://addon.example/proxy/SECRET%2Dkey/3.mp4' }),
        link('', { url: 'https://addon.example/4.mp4?k=SECRET-key' }),
      ],
    }),
  )
  const streams = await stremioAddon('one', base).streams(
    { film: 'tt9000102', from: 0 },
    new AbortController().signal,
  )
  expect(streams.map(({ direct }) => direct?.url)).toEqual([
    'https://addon.example/play/two.mp4',
  ])
  expect(logged).toEqual(['Addon one: links left out: addon address, 3'])
})

test('the key alone, out of the settings in the address of the addon, is found too', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({
      streams: [link('', { url: 'https://addon.example/get/SECRETKEY/1.mp4' })],
    }),
  )
  const streams = await stremioAddon(
    'one',
    'https://addon.example/sort=size%7Cdebrid=SECRETKEY/',
  ).streams({ film: 'tt9000102', from: 0 }, new AbortController().signal)
  expect(streams).toEqual([])
})

test('a link that ends at the address of its addon is dead, and the log names the addon', async () => {
  const { device } = await casa(useFixture(), [torrent('a')], {
    theirs: [link('one.mp4')],
    probe: ({ url }) =>
      url === at('one.mp4')
        ? redirect('https://mediafusion.test/public/SECRET/one.mp4')
        : video(),
  })
  const played = await device()
  expect(played).toMatchObject({ torrent: { infoHash: hashOf('a') } })
  expect(JSON.stringify(played)).not.toContain('SECRET')
  expect(logged).toContain('Finder resolver direct addon mediafusion')
})

test('a play that goes file by file hears that links are left after the last file of the debrid', async () => {
  const { device } = await casa(useFixture(), [link('one.mp4')], {
    files: [
      [
        'a',
        {
          cached: true,
          name: 'Filme Dublado 1080p',
          files: { 0: 'readme.txt', 1: 'b.txt' },
        },
      ],
    ],
  })
  // No peers of its own: it has only the debrid and the links.
  const step = await device({ torrents: undefined })
  expect(step).toMatchObject({
    status: 202,
    advance: { reason: 'no_source', remaining: 1 },
  })
  const { fileId } = (step as unknown as { advance: { fileId: string } })
    .advance
  expect(
    await device({ torrents: undefined, failedFiles: [fileId] }),
  ).toMatchObject({
    url: at('one.mp4'),
  })
})

test('a client that does not go file by file still gets her peers after the debrid, past dead links too', async () => {
  const files: [string, TorBoxFile][] = [
    [
      'a',
      {
        cached: true,
        name: 'Filme Dublado 1080p',
        files: { 0: 'readme.txt', 1: 'b.txt' },
      },
    ],
    ['b', { name: 'Filme Dublado 720p' }],
  ]
  const older = { step: undefined, failedFiles: undefined }
  const peers = { torrent: { infoHash: hashOf('b') } }
  const without = await casa(useFixture(), [], { files })
  expect(await without.device(older)).toMatchObject(peers)
  forgetAddonAnswers()
  const dead = await casa(useFixture(), [link('one.mp4')], {
    files,
    probe: () => found({ status: 410 }),
  })
  expect(await dead.device(older)).toMatchObject(peers)
})

const inMkv = (...languages: (string | undefined)[]) =>
  matroska([
    videoTrack('V_MPEG4/ISO/AVC', 1920, 1080),
    ...languages.map((language) => audioTrack({ codec: 'A_AAC', language })),
  ])
/** Answers for MKV files by the end of their path; any other is an MP4. */
const mkvs =
  (
    files: Record<string, Uint8Array<ArrayBuffer>>,
    type = 'video/x-matroska',
  ): Probe =>
  ({ method, url }) => {
    const bytes = files[url.split('/').at(-1)!]
    if (!bytes) return video()
    const headers = { 'content-type': type }
    if (method === 'HEAD') return new Response(null, { headers })
    return new Response(bytes, {
      status: 206,
      headers: {
        ...headers,
        'content-range': `bytes 0-${bytes.length - 1}/${bytes.length}`,
      },
    })
  }
test('Japanese and English are both advertised on dual links and torrents (#5347)', async () => {
  const { device } = await casa(useFixture(), [
    link('first.mp4', { name: '2160p' }),
    link('dual.mp4', { title: 'Dual Audio Japanese English' }),
    { ...torrent('a'), title: 'Dual.Audio.JPN-ENG 👤 40' },
  ])
  const { sourceDetails } = await device()
  expect(sourceDetails.slice(1)).toMatchObject([
    { audio: ['en', 'ja'], ambiguousAudio: true, audioEvidence: 'advertised' },
    { audio: ['en', 'ja'], ambiguousAudio: true, audioEvidence: 'advertised' },
  ])
})

test.each([
  'English Audio | Subtitles: JPN / 🇯🇵',
  'ENG Dub • Japanese Signs & Songs',
  'Audio: 🇬🇧 • Signs: 🇯🇵',
  'ENG [Japanese Subs]',
  'Audio: English | Signs & Songs: JPN',
  'Audio: English | Subs: JPN-ENG',
  'Audio: English | Subs: 🇯🇵🇬🇧',
  'English Audio • JPNfans • NonJapanese',
])('only English is advertised for %s (#5347)', async (title) => {
  const { device } = await casa(useFixture(), [
    link('first.mp4', { name: '2160p' }),
    link('other.mp4', { title }),
    { ...torrent('a'), title },
  ])
  const { sourceDetails } = await device()
  expect(sourceDetails.slice(1).map(({ audio }) => audio)).toEqual([
    ['en'],
    ['en'],
  ])
})

test('Japanese inspection skips a dub and exhausts unreadable audio (#5347)', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [
      link('dub.mkv', { title: 'Dual Audio Japanese English' }),
      link('original.mkv', { title: 'Dual Audio 🇯🇵 🇺🇸' }),
      multi('unknown.mp4'),
    ],
    { probe: mkvs({ 'dub.mkv': inMkv('eng'), 'original.mkv': inMkv('jpn') }) },
  )
  const request = { film: 'tt9115502', requestedAudio: 'ja' }
  const played = await device(request)
  expect(played).toMatchObject({ url: at('original.mkv'), audio: ['ja'] })
  expect(headersRead(asked)).toEqual([at('dub.mkv'), at('original.mkv')])
  expect(
    await device({ ...request, failedFiles: [played.fileId] }),
  ).toMatchObject({
    status: 404,
    error: 'no_source',
  })
})

const multi = (path: string) => link(path, { title: 'Filme Multi' })
const headersRead = (asked: Asked[]) =>
  asked.filter(({ method }) => method === 'GET').map(({ url }) => url)

test('a "Multi" MKV without the original language gives way to the next one, which comes with its tracks (#3661)', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [multi('en.mkv'), multi('pt.mkv')],
    { probe: mkvs({ 'en.mkv': inMkv('eng'), 'pt.mkv': inMkv('hin', 'por') }) },
  )
  const played = await device({ audio: 'original' })
  expect(played).toMatchObject({
    status: 200,
    url: at('pt.mkv'),
    originalAudio: ['pt'],
    audio: ['hi', 'pt'],
    tracks: [
      { language: 'hi', codec: 'aac', role: 'main' },
      { language: 'pt', codec: 'aac', role: 'main' },
    ],
  })
  // It works, and only speaks another language.
  expect(played.rejectedFiles).toBeUndefined()
  expect(
    asked
      .filter(({ method }) => method === 'GET')
      .map(({ url, headers }) => [url, headers.range]),
  ).toEqual([
    [at('en.mkv'), 'bytes=0-262143'],
    [at('pt.mkv'), 'bytes=0-262143'],
  ])
})

test('the list tells what a link was found to have, and not what its addon says (#3661)', async () => {
  const { device } = await casa(
    useFixture(),
    [multi('en.mkv'), link('pt.mkv'), link('other.mp4')],
    { probe: mkvs({ 'pt.mkv': inMkv('hin', 'por') }) },
  )
  const { sourceDetails } = await device()
  expect(
    sourceDetails.map(({ audio, audioEvidence }) => [audio, audioEvidence]),
  ).toEqual([
    [['hi', 'pt'], 'confirmed'],
    [['pt-BR'], 'advertised'],
    // It names no language, and the film is not in English (#3778).
    [[], undefined],
  ])
})

test('a second play asks whether the link is there, and does not read its header again for two hours', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [multi('en.mkv'), multi('pt.mkv')],
    { probe: mkvs({ 'en.mkv': inMkv('eng'), 'pt.mkv': inMkv('por') }) },
  )
  await device()
  asked.length = 0
  expect(await device()).toMatchObject({
    url: at('pt.mkv'),
    tracks: [{ language: 'pt' }],
  })
  // The one known to be in English is not even asked for.
  expect(asked.map(({ method, url }) => [method, url])).toEqual([
    ['HEAD', at('pt.mkv')],
  ])
  later(121 * 60_000)
  await device()
  expect(headersRead(asked)).toEqual([at('en.mkv'), at('pt.mkv')])
})

test('a link without her language still plays when nothing has it, before the peers that do not either', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [
      multi('en.mkv'),
      multi('fr.mkv'),
      { ...torrent('a'), title: 'Film English 👤 40' },
    ],
    { probe: mkvs({ 'en.mkv': inMkv('eng'), 'fr.mkv': inMkv('fre') }) },
  )
  expect(await device()).toMatchObject({
    url: at('en.mkv'),
    audio: ['en'],
  })
  expect(headersRead(asked)).toEqual([at('en.mkv'), at('fr.mkv')])
})

test('a link without her language waits behind the peers that have it, and is there once they fail', async () => {
  const { device } = await casa(
    useFixture(),
    [link('en.mkv', { title: 'Filme Dublado Multi' }), torrent('a')],
    { probe: mkvs({ 'en.mkv': inMkv('eng') }) },
  )
  const peers = await device()
  expect(peers.torrent?.infoHash).toBe(hashOf('a'))
  expect(peers.rejectedFiles).toBeUndefined()
  expect(await device({ failedFiles: [peers.fileId] })).toMatchObject({
    url: at('en.mkv'),
  })
})

test('with a debrid, a link without her language leaves the file to the peers that have it', async () => {
  const { device } = await casa(
    useFixture(),
    [link('en.mkv', { title: 'Filme Dublado Multi' })],
    {
      held: [['c', { ...dubbed, neverReady: true }]],
      probe: mkvs({ 'en.mkv': inMkv('eng') }),
    },
  )
  expect(await device()).toMatchObject({ torrent: { infoHash: hashOf('c') } })
})

test('with the language she picked in the player, no link without it plays; one she picks by hand does', async () => {
  const { device } = await casa(
    useFixture(),
    [link('en.mkv', { title: 'Filme Dublado Multi' })],
    { probe: mkvs({ 'en.mkv': inMkv('eng') }) },
  )
  expect(await device({ requestedAudio: 'pt' })).toMatchObject({
    status: 404,
    error: 'no_source',
  })
  expect(
    await device({ step: undefined, failedFiles: undefined, manual: true }),
  ).toMatchObject({ url: at('en.mkv'), audio: ['en'] })
})

test('a "Multi" link is read for the language she picked, and only one found to have it plays (#3660)', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [multi('en.mkv'), multi('unread.mp4'), multi('de.mkv')],
    { probe: mkvs({ 'en.mkv': inMkv('eng'), 'de.mkv': inMkv('eng', 'ger') }) },
  )
  const played = await device({ requestedAudio: 'de' })
  expect(played).toMatchObject({
    status: 200,
    url: at('de.mkv'),
    audio: ['en', 'de'],
  })
  // They work, and only do not prove to have it.
  expect(played.rejectedFiles).toBeUndefined()
  expect(headersRead(asked)).toEqual([at('en.mkv'), at('de.mkv')])
  expect(
    await device({ requestedAudio: 'de', failedFiles: [played.fileId] }),
  ).toMatchObject({ status: 404, error: 'no_source' })
})

test('a link found to have the language she picked plays, whatever its title names (#3660)', async () => {
  const { device } = await casa(useFixture(), [link('one.mkv')], {
    probe: mkvs({ 'one.mkv': inMkv('por', 'ger') }),
  })
  expect(await device({ requestedAudio: 'de' })).toMatchObject({ status: 404 })
  await device()
  expect(await device({ requestedAudio: 'de' })).toMatchObject({
    url: at('one.mkv'),
    audio: ['pt', 'de'],
  })
})

test('with a debrid, a "Multi" link is read for the language she picked too (#3660)', async () => {
  const { device } = await casa(
    useFixture(),
    [multi('en.mkv'), multi('de.mkv')],
    {
      held: [['c', dubbed]],
      probe: mkvs({ 'en.mkv': inMkv('eng'), 'de.mkv': inMkv('ger') }),
    },
  )
  expect(await device({ requestedAudio: 'de' })).toMatchObject({
    url: at('de.mkv'),
  })
})

test('a link that is only bytes is read as an MKV, unless its name says another format (#3660)', async () => {
  const bytes = 'application/octet-stream'
  const { device, asked } = await casa(
    useFixture(),
    [
      multi('opaque'),
      link('named', { title: 'Filme Multi', filename: 'Filme.mp4' }),
      multi('pt'),
    ],
    {
      probe: mkvs(
        { opaque: inMkv('eng'), named: inMkv('eng'), pt: inMkv('por') },
        bytes,
      ),
    },
  )
  expect(await device()).toMatchObject({ url: at('pt') })
  expect(headersRead(asked)).toEqual([at('opaque'), at('pt')])
  forgetAddonAnswers()
  const other = await casa(useFixture(), [link('text')], {
    probe: ({ method }) =>
      new Response(method === 'HEAD' ? null : 'no Matroska', {
        headers: { 'content-type': bytes },
      }),
  })
  expect(await other.device()).toMatchObject({ url: at('text') })
})

test('audio the server confirmed is no longer called ambiguous (#3660)', async () => {
  const { device } = await casa(
    useFixture(),
    [multi('pt.mkv'), multi('other.mp4')],
    { probe: mkvs({ 'pt.mkv': inMkv('por') }) },
  )
  const { sourceDetails } = await device()
  expect(
    sourceDetails.map(({ audioEvidence, ambiguousAudio }) => [
      audioEvidence,
      ambiguousAudio,
    ]),
  ).toEqual([
    ['confirmed', undefined],
    [undefined, true],
  ])
})

test('a link in European Portuguese gives way to one in Brazilian; Portuguese alone may be either (#3660)', async () => {
  const { device } = await casa(
    useFixture(),
    [link('pt-pt.mkv'), link('pt.mkv')],
    { probe: mkvs({ 'pt-pt.mkv': inMkv('pt-PT'), 'pt.mkv': inMkv('por') }) },
  )
  expect(await device()).toMatchObject({ url: at('pt.mkv') })
  expect(await device({ audio: 'original' })).toMatchObject({
    url: at('pt-pt.mkv'),
  })
})

test('a track without a language, or a commentary in another, proves nothing against a link', async () => {
  const unstated = await casa(useFixture(), [link('one.mkv')], {
    probe: mkvs({ 'one.mkv': inMkv('eng', undefined) }),
  })
  expect(await unstated.device()).toMatchObject({ url: at('one.mkv') })
  const commentary = matroska([
    audioTrack({ codec: 'A_AAC', language: 'eng' }),
    audioTrack({ codec: 'A_AAC', language: 'por', commentary: true }),
  ])
  forgetAddonAnswers()
  const { device } = await casa(
    useFixture(),
    [link('two.mkv'), link('three.mkv')],
    { probe: mkvs({ 'two.mkv': commentary, 'three.mkv': inMkv('por') }) },
  )
  expect(await device()).toMatchObject({ url: at('three.mkv') })
})

test('a header nobody can read leaves the link to play, and the log says only how it failed', async () => {
  const names = ['status', 'fails', 'moved', 'broken', 'page', 'later']
  const probe: Probe = ({ method, url }) => {
    if (method === 'HEAD') return video()
    if (url.endsWith('status.mkv')) return found({ status: 403 })
    if (url.endsWith('fails.mkv')) throw new TypeError('SECRET refused')
    if (url.endsWith('moved.mkv'))
      return redirect('https://192.168.0.1/SECRET.mkv')
    if (url.endsWith('later.mkv'))
      return new Response('x', {
        status: 206,
        headers: { 'content-range': 'bytes 5-5/9' },
      })
    return new Response('SECRET, no Matroska')
  }
  const lines: string[] = []
  for (const name of names) {
    forgetAddonAnswers()
    logged.length = 0
    const { device, asked } = await casa(useFixture(), [link(name + '.mkv')], {
      probe,
    })
    const played = await device()
    expect(played).toMatchObject({ status: 200, url: at(name + '.mkv') })
    expect(played).not.toHaveProperty('tracks')
    expect(asked.map(({ url }) => url)).toEqual(
      Array.from({ length: 2 }, () => at(name + '.mkv')),
    )
    lines.push(...logged.filter((line) => line.includes('direct tracks')))
  }
  expect(lines).toEqual([
    'Finder resolver direct tracks status 403',
    'Finder resolver direct tracks unreachable TypeError',
    'Finder resolver direct tracks unsafe',
    'Finder resolver direct tracks unreadable',
    'Finder resolver direct tracks unreadable',
    'Finder resolver direct tracks status 206',
  ])
})

test('no more than 256 KB of a file is read, with only the headers that may be sent, and none of an MP4', async () => {
  let sent = 0
  let left = false
  const { device, asked } = await casa(
    useFixture(),
    [
      link('one.mkv', {
        headers: { Referer: 'https://site.example/', Cookie: 'SECRET' },
      }),
      link('two.mp4'),
    ],
    {
      // A host that ignores the range and sends the whole file.
      probe: ({ method }) =>
        method === 'HEAD'
          ? video()
          : new Response(
              new ReadableStream({
                pull(controller) {
                  sent += 65_536
                  controller.enqueue(new Uint8Array(65_536))
                },
                cancel() {
                  left = true
                },
              }),
            ),
    },
  )
  const { fileId } = await device()
  expect(left).toBe(true)
  expect(sent).toBeLessThanOrEqual(6 * 65_536)
  expect(asked[1]).toEqual({
    method: 'GET',
    url: at('one.mkv'),
    headers: {
      referer: 'https://site.example/',
      range: 'bytes=0-262143',
      'accept-encoding': 'identity',
    },
  })
  asked.length = 0
  expect(await device({ failedFiles: [fileId] })).toMatchObject({
    url: at('two.mp4'),
  })
  expect(asked.map(({ method }) => method)).toEqual(['HEAD'])
})

test('a browser that would play another track first has the page read the file; one that starts in her language plays it alone', async () => {
  const { site } = await casa(
    useFixture(),
    [multi('second.mkv'), multi('first.mkv')],
    {
      probe: mkvs({
        'second.mkv': inMkv('hin', 'por'),
        'first.mkv': inMkv('por', 'hin'),
      }),
    },
  )
  const capabilities = {
    video: ['H.264'],
    audio: [],
    nativeContainers: ['mp4', 'webm', 'mkv'],
    repackage: ['mkv'],
    proxy: true,
  }
  const second = await site({ capabilities })
  expect(second).toMatchObject({ url: at('second.mkv'), remux: true })
  expect(second).not.toHaveProperty('selfSufficient')
  const first = await site({ capabilities, failedFiles: [second.fileId] })
  expect(first).toMatchObject({ url: at('first.mkv'), selfSufficient: true })
  expect(first).not.toHaveProperty('remux')
})

const master = (...declared: string[]) =>
  [
    '#EXTM3U',
    ...declared.map(
      (attributes) =>
        `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="1, main",${attributes}`,
    ),
    '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="Sub",LANGUAGE="pt"',
    '#EXT-X-STREAM-INF:BANDWIDTH=5000000,AUDIO="a"',
    'https://vod.example/SECRET/1080p.m3u8',
  ].join('\r\n')
const spoken = (language: string) => `LANGUAGE="${language}",URI="a.m3u8"`
/** Answers for playlists by the end of their path; any other is an MP4. */
const playlists =
  (files: Record<string, string>): Probe =>
  ({ method, url }) => {
    const body = files[url.split('/').at(-1)!]
    if (body === undefined) return video()
    return new Response(method === 'HEAD' ? null : body, {
      headers: { 'content-type': 'application/vnd.apple.mpegurl' },
    })
  }

const pieces = (count: number, end = '#EXT-X-ENDLIST') =>
  [
    '#EXTM3U',
    '#EXT-X-TARGETDURATION:6',
    ...Array.from({ length: count }, (_, i) => `#EXTINF:6.0,\n${i}.ts`),
    end,
  ].join('\n')

test("an addon's one-minute notice in place of the title gives way to the next link (#5130)", async () => {
  const { device } = await casa(
    useFixture(),
    [link('notice.m3u8'), link('title.m3u8')],
    {
      probe: playlists({
        'notice.m3u8': pieces(10),
        'title.m3u8': pieces(400),
      }),
    },
  )
  const played = await device({})
  expect(played).toMatchObject({ status: 200, url: at('title.m3u8') })
})

test('a short list that goes on is not a notice (#5130)', async () => {
  const { device } = await casa(useFixture(), [link('open.m3u8')], {
    probe: playlists({ 'open.m3u8': pieces(3, '') }),
  })
  expect(await device({})).toMatchObject({ status: 200, url: at('open.m3u8') })
})

test('a playlist that does not declare the original language gives way to one that does (#3662)', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [link('en.m3u8'), multi('none.m3u8'), multi('pt.m3u8')],
    {
      probe: playlists({
        'en.m3u8': master(spoken('eng'), spoken('de-DE')),
        'none.m3u8': master(),
        'pt.m3u8': master(spoken('en'), spoken('por')),
      }),
    },
  )
  const played = await device({ audio: 'original' })
  expect(played).toMatchObject({
    status: 200,
    url: at('pt.m3u8'),
    audio: ['en', 'pt'],
    tracks: [{ language: 'en' }, { language: 'pt' }],
  })
  // They work, and only speak another language.
  expect(played.rejectedFiles).toBeUndefined()
  expect(headersRead(asked).toSorted()).toEqual([
    at('en.m3u8'),
    at('none.m3u8'),
    at('pt.m3u8'),
  ])
})

test('a playlist is read once in two hours, and one without her language plays when nothing has it', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [multi('none.m3u8'), link('en.m3u8')],
    {
      probe: playlists({
        'none.m3u8': master(),
        'en.m3u8': master(spoken('en')),
      }),
    },
  )
  const first = await device()
  expect(first.status).toBe(200)
  expect(headersRead(asked)).toHaveLength(2)
  asked.length = 0
  expect((await device()).url).toBe(first.url)
  expect(asked.map(({ method, url }) => [method, url])).toEqual([
    ['HEAD', first.url],
  ])
  later(121 * 60_000)
  await device()
  expect(headersRead(asked)).toHaveLength(2)
})

test('only a "Multi" playlist is doubted for declaring no language; dialogue alone counts as one', async () => {
  const pieces = '#EXTM3U\n#EXTINF:6,\none.ts\n'
  const bodies = [
    pieces,
    pieces + '#EXTINF:6,\ntwo.ts\n'.repeat(5000),
    master(),
    master('DEFAULT=YES'),
    master(spoken('und')),
  ]
  for (const [i, body] of bodies.entries()) {
    const list = `list${i}.m3u8`
    const probe = playlists({ [list]: body })
    forgetAddonAnswers()
    const named = await casa(useFixture(), [link(list), link('b.mp4')], {
      probe,
    })
    expect((await named.device()).url).toBe(at(list))
    forgetAddonAnswers()
    const doubted = await casa(
      useFixture(),
      [link(list, { title: 'Filme Dublado Multi' }), link('b.mp4')],
      { probe },
    )
    expect((await doubted.device()).url).toBe(at('b.mp4'))
  }
  forgetAddonAnswers()
  const plain = await casa(
    useFixture(),
    [link('plain.m3u8', { title: 'Film' })],
    { probe: playlists({ 'plain.m3u8': master() }) },
  )
  expect(await plain.device({ requestedAudio: 'en' })).toMatchObject({
    url: at('plain.m3u8'),
  })
  forgetAddonAnswers()
  const { device } = await casa(
    useFixture(),
    [link('described.m3u8'), link('b.mp4')],
    {
      probe: playlists({
        'described.m3u8': master(
          spoken('en'),
          spoken('pt') +
            ',CHARACTERISTICS="public.accessibility.describes-video"',
        ),
      }),
    },
  )
  expect((await device()).url).toBe(at('b.mp4'))
})

test('no more than 64 KB of a playlist is read, with only the headers that may be sent', async () => {
  let sent = 0
  let left = false
  const { device, asked } = await casa(
    useFixture(),
    [
      multi('gone.mp4'),
      link('long.m3u8', {
        title: 'Filme Dublado Multi',
        headers: { Referer: 'https://site.example/', Cookie: 'SECRET' },
      }),
    ],
    {
      probe: ({ method, url }) => {
        if (url.endsWith('gone.mp4')) return found({ status: 404 })
        if (method === 'HEAD') return video()
        const line = new TextEncoder().encode(
          (master(spoken('en')) + '\n').padEnd(16_384, '#'),
        )
        return new Response(
          new ReadableStream({
            pull(controller) {
              sent += line.length
              controller.enqueue(line)
            },
            cancel() {
              left = true
            },
          }),
        )
      },
    },
  )
  // What was cut short proves nothing.
  expect(await device()).toMatchObject({ status: 200, url: at('long.m3u8') })
  expect(left).toBe(true)
  expect(sent).toBeLessThanOrEqual(6 * 16_384)
  expect(asked.find(({ method }) => method === 'GET')).toEqual({
    method: 'GET',
    url: at('long.m3u8'),
    headers: {
      referer: 'https://site.example/',
      'accept-encoding': 'identity',
    },
  })
  // Neither is it read again.
  asked.length = 0
  await device()
  expect(headersRead(asked)).toEqual([])
})

test('a playlist nobody can read leaves the link to play, and the log says only how it failed', async () => {
  names.set('inside.example', ['10.0.0.1'])
  const answers: [string, () => Response][] = [
    ['status 403', () => found({ status: 403 })],
    ['unsafe', () => redirect('https://192.168.0.1/SECRET.m3u8')],
    ['unsafe', () => redirect('https://inside.example/SECRET.m3u8')],
    [
      'unreachable TypeError',
      () => {
        throw new TypeError('SECRET refused')
      },
    ],
    ['unreadable', () => new Response('SECRET, no playlist')],
  ]
  for (const [i, [line, answer]] of answers.entries()) {
    forgetAddonAnswers()
    logged.length = 0
    const { device } = await casa(useFixture(), [multi(`list${i}.m3u8`)], {
      probe: ({ method }) => (method === 'HEAD' ? video() : answer()),
    })
    const played = await device()
    expect(played).toMatchObject({ status: 200, url: at(`list${i}.m3u8`) })
    expect(played).not.toHaveProperty('tracks')
    expect(logged.filter((one) => one.includes('direct tracks'))).toEqual([
      'Finder resolver direct tracks ' + line,
    ])
  }
})

const reader = {
  video: ['H.264'],
  audio: [],
  nativeContainers: ['mp4', 'webm', 'mkv'],
  repackage: ['mkv'],
}
/** The files the account of `rd` has, ready to open. */
const holds = (
  { torrents }: ReturnType<typeof realDebrid>,
  letters: string,
) => {
  for (const letter of letters)
    torrents.set('H' + letter, {
      hash: hashOf(letter),
      status: 'downloaded',
      selected: [1],
    })
}
const opensOf = ({ log }: ReturnType<typeof realDebrid>) =>
  log.filter((path) => path === 'unrestrict/link').length
const cdn = (letter: string) => `https://cdn.example/${letter}1.mkv`
// The server remembers what an account did with a torrent, so each test has
// torrents of its own.
const dual = { name: 'Filme Dublado Dual' }

test('a 1080p debrid file and a 1080p link both go ahead of a 720p the debrid holds in a browser (#3660, #3735)', async () => {
  const { site, rd } = await casa(useFixture(), [link('one.mp4')], {
    held: [
      ['1', { name: 'Filme Dublado', quality: '720p' }],
      ['2', dubbed],
    ],
  })
  holds(rd!, '1')
  const order: string[] = []
  const failedFiles: string[] = []
  for (let i = 0; i < 3; i++) {
    const { url, fileId } = await site({ capabilities: reader, failedFiles })
    order.push(url!)
    failedFiles.push(fileId)
  }
  expect(order).toEqual([cdn('2'), at('one.mp4'), cdn('1')])
})

test('a "Dual" file of the debrid without her language gives way to a link that has it, and is not opened again (#3660)', async () => {
  const { device, rd } = await casa(useFixture(), [link('pt.mkv')], {
    held: [['3', { ...dual, language: 'hin' }]],
    probe: mkvs({ 'pt.mkv': inMkv('por') }),
  })
  const played = await device({ audio: 'original' })
  expect(played).toMatchObject({ status: 200, url: at('pt.mkv') })
  // It works, and only speaks another language.
  expect(played.rejectedFiles).toBeUndefined()
  expect(opensOf(rd!)).toBe(1)
  expect(await device()).toMatchObject({ url: at('pt.mkv') })
  expect(opensOf(rd!)).toBe(1)
  // Once the player failed on the link, it is what is left.
  expect(await device({ failedFiles: [played.fileId] })).toMatchObject({
    url: cdn('3'),
  })
})

test('a "Dual" file of the debrid gives way to the next one it holds, after a failure and for a client that does not go file by file too (#3660)', async () => {
  const held: [string, Listed][] = [
    ['4', { ...dual, language: 'hin' }],
    ['5', { ...dual, language: 'eng' }],
    ['6', { ...dual, language: 'por' }],
  ]
  const older = await casa(useFixture(), [], { held })
  expect(await older.download()).toMatchObject({ url: cdn('6') })
  closeFileTracks()
  const { device, rd } = await casa(useFixture(), [], { held })
  holds(rd!, '456')
  expect(await device({ failedFiles: ['f'.repeat(64)] })).toMatchObject({
    url: cdn('6'),
  })
})

test('a "Dual" file without her language still plays when nothing has it, opened once, before what does not either (#3660)', async () => {
  const { device, rd } = await casa(
    useFixture(),
    [link('gone.mp4'), link('en.mp4', { title: 'Film English' })],
    {
      held: [['7', { ...dual, language: 'hin' }]],
      probe: ({ url }) =>
        url.endsWith('gone.mp4') ? found({ status: 404 }) : video(),
    },
  )
  const played = await device()
  expect(played).toMatchObject({ status: 200, url: cdn('7') })
  expect(played.rejectedFiles).toHaveLength(1)
  expect(opensOf(rd!)).toBe(1)
})

test('with the language she picked in the player, no "Dual" file without it plays; one she picks by hand does (#3660)', async () => {
  const { device } = await casa(useFixture(), [], {
    held: [['8', { ...dual, language: 'hin' }]],
  })
  // No peers of its own: it has only the debrid.
  const only = { torrents: undefined }
  for (let i = 0; i < 2; i++)
    expect(await device({ ...only, requestedAudio: 'pt' })).toMatchObject({
      status: 404,
      error: 'no_source',
    })
  const byHand = await device({
    ...only,
    step: undefined,
    failedFiles: undefined,
    manual: true,
    requestedAudio: 'pt',
  })
  expect(byHand).toMatchObject({ status: 200, url: cdn('8') })
  // Her last file, picked by hand, too.
  const again = { preferredFile: byHand.sourceDetails[0]!.fileId }
  expect(await device({ ...only, ...again, pickedFile: true })).toMatchObject({
    url: cdn('8'),
  })
})

test('a "Dual" file whose tracks do not prove it lacks her language plays (#3660)', async () => {
  const unstated = await casa(useFixture(), [link('one.mp4')], {
    held: [['9', dual]],
  })
  expect(await unstated.device()).toMatchObject({ url: cdn('9') })
  closeFileTracks()
  const { device, rd } = await casa(useFixture(), [link('one.mp4')], {
    held: [['0', { ...dual, language: 'hin' }]],
  })
  rd!.hooks.set('read', () => new Response(null, { status: 503 }))
  expect(await device()).toMatchObject({ url: cdn('0') })
})

test('a file of the debrid that does not say "Dual" is not waited for by a play (#3660)', async () => {
  const { device, rd } = await casa(useFixture(), [link('one.mp4')], {
    held: [['e', { ...dubbed, language: 'hin' }]],
  })
  // It is read beside the answer, which does not wait (#5010).
  const release = rd!.hold('read')
  expect(await device()).toMatchObject({ url: cdn('e') })
  expect(rd!.reads).toEqual(['e'])
  release()
})

test("Real-Debrid's own list of tracks proves it too, when the start of the file cannot be read (#3660)", async () => {
  const { device, rd } = await casa(useFixture(), [link('one.mp4')], {
    held: [['f', dual]],
  })
  rd!.repeats = true
  rd!.hooks.set('read', () => new Response(null, { status: 503 }))
  rd!.hooks.set('streaming/mediaInfos/DOWNLOADf1', () =>
    Response.json({
      details: {
        video: { und1: { codec: 'h264' } },
        audio: {
          hin1: { lang_iso: 'hin', codec: 'aac', channels: 2 },
          eng1: { lang_iso: 'eng', codec: 'aac', channels: 2 },
        },
      },
    }),
  )
  expect(await device()).toMatchObject({ url: at('one.mp4') })
})

test('a 1080p "Multi" link goes ahead of a 720p "Dual" debrid file that claims her language (#3660)', async () => {
  const { site, rd } = await casa(useFixture(), [multi('hdhub.mkv')], {
    held: [
      ['a', { name: 'Filme Dublado Dual', quality: '720p', language: 'hin' }],
    ],
    probe: mkvs({ 'hdhub.mkv': inMkv('hin', 'eng', 'por') }),
  })
  holds(rd!, 'a')
  const first = await site({ capabilities: reader, audio: 'pt-BR' })
  expect(first).toMatchObject({ status: 200, url: at('hdhub.mkv'), next: 1 })
  expect(opensOf(rd!)).toBe(0)
  // Once its tracks are learned, it still ranks ahead of the 720p torrent.
  const second = await site({ capabilities: reader, audio: 'pt-BR' })
  expect(second).toMatchObject({ status: 200, url: at('hdhub.mkv'), next: 1 })
})

test('a "Dual" debrid file without fileIdx still has its tracks checked before playing (#3660)', async () => {
  const { device, rd } = await casa(useFixture(), [multi('pt.mkv')], {
    held: [['b', { ...dual, language: 'hin' }]],
    probe: mkvs({ 'pt.mkv': inMkv('por') }),
  })
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const reply = await inner(input, init)
    if (new URL(input).host !== 'torrentio.test') return reply
    const data = (await reply.json()) as { streams: Record<string, unknown>[] }
    return Response.json({
      streams: data.streams.map((stream) => ({
        ...stream,
        fileIdx: undefined,
      })),
    })
  })
  holds(rd!, 'b')
  expect(await device({ audio: 'pt-BR' })).toMatchObject({
    status: 200,
    url: at('pt.mkv'),
  })
})

test('up to six "Dual" debrid files without her language are inspected and skipped (#3736)', async () => {
  const { device, rd } = await casa(useFixture(), [link('pt.mkv')], {
    key: 'fake-key-dual-four',
    held: [
      ['1', { ...dual, language: 'hin' }],
      ['2', { ...dual, language: 'eng' }],
      ['3', { ...dual, language: 'fre' }],
      ['4', { ...dual, language: 'spa' }],
    ],
    probe: mkvs({ 'pt.mkv': inMkv('por') }),
  })
  const played = await device({ audio: 'original' })
  expect(played).toMatchObject({ status: 200, url: at('pt.mkv') })
  expect(rd!.reads).toEqual(['1', '2', '3', '4'])
  closeFileTracks()
  const capped = await casa(useFixture(), [link('pt.mkv')], {
    key: 'fake-key-dual-cap',
    held: [
      ['1', { ...dual, language: 'hin' }],
      ['2', { ...dual, language: 'eng' }],
      ['3', { ...dual, language: 'fre' }],
      ['4', { ...dual, language: 'spa' }],
      ['5', { ...dual, language: 'ita' }],
      ['6', { ...dual, language: 'jpn' }],
      ['7', { ...dual, language: 'kor' }],
    ],
    probe: mkvs({ 'pt.mkv': inMkv('por') }),
  })
  expect(await capped.device({ audio: 'original' })).toMatchObject({
    status: 200,
    url: cdn('7'),
  })
  // The seventh is read only beside the answer.
  expect(capped.rd!.reads).toEqual(['1', '2', '3', '4', '5', '6', '7'])
  closeFileTracks()
  const none = await casa(
    useFixture(),
    [link('en.mp4', { title: 'Film English' })],
    {
      key: 'fake-key-dual-none',
      held: [
        ['1', { ...dual, language: 'hin' }],
        ['2', { ...dual, language: 'eng' }],
        ['3', { ...dual, language: 'fre' }],
        ['4', { ...dual, language: 'spa' }],
      ],
    },
  )
  expect(
    await none.device({ audio: 'original', torrents: undefined }),
  ).toMatchObject({
    status: 200,
    url: cdn('4'),
  })
})

/** A release that names no language, on a film made in Portuguese. */
const unstated = (language?: string, quality = '2160p'): Listed => ({
  name: 'Filme ' + quality,
  quality,
  language,
})

const lower: Listed = { name: 'Filme Dublado', quality: '720p' }

test.each(['device', 'site'] as const)(
  'a late addon returning 503 cannot end a confirmed download on the %s',
  async (client) => {
    const player = await casa(useFixture(), [], {
      held: [
        ['a', { ...dubbed, neverReady: true }],
        ['b', { name: 'Film English', quality: '720p' }],
      ],
    })
    holds(player.rd!, 'b')
    const serve = fetch
    const delayed = player.rd!.gate()
    const unavailable = vi.fn<() => Promise<Response>>(async () => {
      await delayed.promise
      return new Response(null, { status: 503 })
    })
    vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) =>
      new URL(input).host === 'brazuca.test'
        ? unavailable()
        : serve(input, init),
    )
    const play = {
      torrents: false,
      play: 'second-addon',
      audio: 'pt-BR',
      capabilities: reader,
    }
    const preparing = {
      status: 202,
      advance: { reason: 'preparing', remaining: 0 },
    }
    expect(await player[client](play)).toMatchObject(preparing)
    expect(unavailable).toHaveBeenCalled()
    delayed.release()
    expect(await player[client]({ ...play, waiting: true })).toMatchObject(
      preparing,
    )
  },
)

test('a ready dub from the late addon plays on the next preparation check', async () => {
  const { rd, site } = await casa(useFixture(), [], {
    held: [
      ['a', { ...dubbed, neverReady: true }],
      ['c', lower],
    ],
  })
  holds(rd!, 'c')
  const delayed = rd!.gate()
  const serve = fetch
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const { host } = new URL(input)
    if (host !== 'brazuca.test' && host !== 'torrentio.test')
      return serve(input, init)
    if (host === 'brazuca.test') await delayed.promise
    const response = await serve('https://torrentio.test/stream', init)
    const { streams } = (await response.json()) as { streams: object[] }
    const index = host === 'brazuca.test' ? 1 : 0
    return Response.json({ streams: [streams[index]] })
  })
  const play = { play: 'late-dub', audio: 'pt-BR', capabilities: reader }
  expect(await site(play)).toMatchObject({
    advance: { reason: 'preparing', remaining: 0 },
  })
  delayed.release()
  expect(await site({ ...play, waiting: true })).toMatchObject({
    url: cdn('c'),
  })
})

/** What the list says of the audio of each file, by its letter. */
const audioListed = ({ sourceDetails }: Answer) =>
  sourceDetails.map(({ audio, audioEvidence, ambiguousAudio, assumedAudio }) =>
    [audio.join(), audioEvidence, ambiguousAudio, assumedAudio].filter(
      (said) => said !== undefined,
    ),
  )

test('an unstated 4K file of the debrid is read before it plays: with her language it plays ahead of a 720p that names it (#3778)', async () => {
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-has',
    held: [
      ['1', unstated('por')],
      ['2', lower],
    ],
  })
  // As the app asks on every play of its own.
  for (const body of [{ requestedAudio: 'pt-BR' }, {}]) {
    const played = await device({ ...body, title: true })
    expect(played).toMatchObject({ url: cdn('1'), audio: ['pt'] })
    expect(audioListed(played)).toEqual([
      ['pt', 'confirmed'],
      ['pt-BR', 'advertised'],
    ])
  }
  expect(rd!.reads).toEqual(['1'])
})

test('the website plays the unstated 4K file found to have her language, and skips the one found not to (#3778)', async () => {
  const { site, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-site',
    held: [
      ['1', unstated('eng')],
      ['2', unstated('por')],
      ['3', lower],
    ],
  })
  // The debrid has the lower one ready.
  holds(rd!, '3')
  const played = await site({ capabilities: reader })
  expect(played).toMatchObject({ url: cdn('2'), audio: ['pt'] })
  expect(audioListed(played)).toEqual([
    ['en', 'confirmed'],
    ['pt', 'confirmed'],
    ['pt-BR', 'advertised'],
  ])
})

test('of two files the debrid has ready, the unstated 4K is read before the 1080p that names her language (#3778)', async () => {
  for (const [i, language] of ['por', 'eng'].entries()) {
    const { device, site, rd } = await casa(useFixture(), [], {
      key: 'fake-key-unstated-ready' + i,
      held: [
        ['1', unstated(language)],
        ['2', dubbed],
      ],
    })
    holds(rd!, '12')
    const plays = { url: cdn(i ? '2' : '1') }
    expect(await device()).toMatchObject(plays)
    // The one that plays unread is read beside the answer.
    expect(rd!.reads).toEqual(i ? ['1', '2'] : ['1'])
    closeFileTracks()
    expect(await site({ capabilities: reader })).toMatchObject(plays)
    closeFileTracks()
  }
})

test('an unstated 4K file without her language is skipped, and is not opened again (#3778)', async () => {
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-lacks',
    held: [
      ['1', unstated('eng')],
      ['2', lower],
    ],
  })
  holds(rd!, '2')
  const played = await device()
  expect(played).toMatchObject({ url: cdn('2') })
  // It works, and only speaks another language.
  expect(played.rejectedFiles).toBeUndefined()
  expect(audioListed(played)).toEqual([
    ['en', 'confirmed'],
    ['pt-BR', 'advertised'],
  ])
  expect(opensOf(rd!)).toBe(2)
  const again = await device({ requestedAudio: 'pt-BR' })
  expect(again).toMatchObject({ url: cdn('2') })
  // Now the 720p ranks first.
  expect(audioListed(again)[0]).toEqual(['pt-BR', 'advertised'])
  expect(opensOf(rd!)).toBe(3)
})

test('an unstated file that nobody can read waits behind the one that names her language, and plays when nothing else does (#3778)', async () => {
  // A track that states no language, and a start that does not come.
  for (const [i, reads] of [true, false].entries()) {
    const { device, rd } = await casa(useFixture(), [], {
      key: 'fake-key-unstated-unread' + i,
      held: [
        ['1', unstated()],
        ['2', lower],
      ],
    })
    holds(rd!, '12')
    if (!reads) rd!.hooks.set('read', () => new Response(null, { status: 503 }))
    for (const body of [{}, { requestedAudio: 'pt-BR' }]) {
      const played = await device(body)
      expect(played).toMatchObject({ url: cdn('2') })
      expect(played.rejectedFiles).toBeUndefined()
      expect(
        await device({ ...body, failedFiles: [played.fileId] }),
      ).toMatchObject({ url: cdn('1'), audio: [] })
    }
    closeFileTracks()
  }
})

test('after six unstated files are read, the one that names her language plays before the seventh (#3778)', async () => {
  const languages = ['hin', 'eng', 'fre', 'spa', 'ita', 'jpn']
  const read = languages.map((language, i): [string, Listed] => [
    String(i + 1),
    unstated(language),
  ])
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-seven',
    held: [...read, ['7', unstated('kor')], ['8', lower]],
  })
  holds(rd!, '8')
  const played = await device({ requestedAudio: 'pt-BR' })
  expect(played).toMatchObject({ url: cdn('8') })
  expect(rd!.reads).toEqual(['1', '2', '3', '4', '5', '6', '8'])
  // Without it, the one nobody read goes before those that lack hers.
  expect(await device({ failedFiles: [played.fileId] })).toMatchObject({
    url: cdn('7'),
  })
})

test('the time for unstated files ends before the search does: the one that names her language plays (#3778)', async () => {
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-slow',
    held: [
      ['1', unstated('por')],
      ['2', unstated('por')],
      ['3', lower],
    ],
  })
  holds(rd!, '3')
  const over = new AbortController()
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 9000 ? over.signal : timeout(ms),
  )
  const slow = rd!.gate()
  // The first one never gets to open.
  rd!.hooks.set('torrents/addMagnet', async () => {
    over.abort(new DOMException('', 'TimeoutError'))
    await slow.promise
  })
  const playing = device()
  await vi.waitFor(() => expect(rd!.log).toContain('torrents/addMagnet'))
  slow.release()
  expect(await playing).toMatchObject({ url: cdn('3') })
  expect(rd!.reads).toEqual(['3'])
  expect(rd!.log.filter((path) => path === 'torrents/addMagnet')).toHaveLength(
    1,
  )
})

test('among unstated files alone, the one found to have her language plays, else the best that nobody could tell (#3778)', async () => {
  const has = await casa(useFixture(), [], {
    key: 'fake-key-unstated-alone',
    held: [
      ['1', unstated('eng')],
      ['2', unstated()],
      ['3', unstated('por', '1080p')],
    ],
  })
  expect(await has.device()).toMatchObject({ url: cdn('3'), audio: ['pt'] })
  closeFileTracks()
  const none = await casa(useFixture(), [], {
    key: 'fake-key-unstated-none',
    held: [
      ['1', unstated('eng')],
      ['2', unstated()],
      ['3', unstated('eng', '1080p')],
    ],
  })
  expect(await none.device()).toMatchObject({ url: cdn('2'), audio: [] })
})

test("an unstated file the debrid does not have ready goes to the device's own peers only behind the ones that name her language (#3778)", async () => {
  const unready = { ...unstated('eng'), neverReady: true }
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-peers',
    held: [
      ['1', unready],
      ['2', lower],
    ],
  })
  holds(rd!, '2')
  const played = await device()
  expect(played).toMatchObject({ url: cdn('2') })
  expect(played.rejectedFiles).toBeUndefined()
  const rest = { failedFiles: [played.fileId] }
  expect(await device(rest)).toMatchObject({
    torrent: { infoHash: hashOf('1') },
  })
  // Nobody can tell that it has the language she asked for.
  expect(await device({ ...rest, requestedAudio: 'pt-BR' })).toMatchObject({
    status: 404,
    error: 'no_source',
  })
})

test('a title opened again goes back to its unstated file or link while nobody can tell its language, and not once its tracks lack hers (#3778, #2705)', async () => {
  const debrid = await casa(useFixture(), [], {
    key: 'fake-key-unstated-last',
    held: [
      ['1', unstated()],
      ['2', unstated('eng')],
      ['3', lower],
    ],
  })
  holds(debrid.rd!, '123')
  const { sourceDetails } = await debrid.device({ list: true })
  const fileOf = (n: number) => sourceDetails[n]!.fileId
  for (let i = 0; i < 2; i++)
    expect(await debrid.device({ preferredFile: fileOf(0) })).toMatchObject({
      url: cdn('1'),
    })
  expect(await debrid.device({ preferredFile: fileOf(1) })).toMatchObject({
    url: cdn('3'),
  })
  forgetAddonAnswers()
  const links = await casa(useFixture(), [
    link('unstated.mp4', { name: '2160p', title: 'Filme' }),
    link('pt.mp4', { name: '720p' }),
  ])
  const listed = await links.device({ list: true })
  expect(
    await links.device({ preferredFile: listed.sourceDetails[0]!.fileId }),
  ).toMatchObject({ url: at('unstated.mp4') })
})

test('a play asks the debrid for no more than six unstated files, ready or not (#3778)', async () => {
  const unready = [1, 2, 3, 4, 5, 6, 7, 8].map((n): [string, Listed] => [
    String(n),
    { ...unstated('eng'), neverReady: true },
  ])
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-unready',
    held: [...unready, ['9', lower]],
  })
  holds(rd!, '9')
  expect(await device()).toMatchObject({ url: cdn('9') })
  expect(rd!.log.filter((path) => path === 'torrents/addMagnet')).toHaveLength(
    6,
  )
})

/** What the log says of `one`, tried before a 720p that names her language. */
async function leaves(
  fixture: Fixture,
  name: string,
  one: Listed,
  stage: (rd: ReturnType<typeof realDebrid>) => void = () => undefined,
) {
  logged.length = 0
  closeFileTracks()
  const { device, rd } = await casa(fixture, [], {
    key: 'fake-key-unstated-log-' + name,
    held: [
      ['1', one],
      ['2', lower],
    ],
  })
  holds(rd!, '2')
  stage(rd!)
  expect(await device()).toMatchObject({ url: cdn('2') })
  return logged.filter((line) => line.includes('debrid tracks'))
}

test('the log says why an unstated file was left: what its tracks do not say, a start that did not come, one not ready or refused, or the time (#3778)', async () => {
  const left = 'Finder resolver debrid tracks '
  expect(await leaves(useFixture(), 'unsaid', unstated())).toEqual([
    left + 'no language',
  ])
  expect(
    await leaves(useFixture(), 'unread', unstated(), (rd) =>
      rd.hooks.set('read', () => new Response(null, { status: 503 })),
    ),
  ).toEqual([left + 'unread'])
  expect(
    await leaves(useFixture(), 'unready', { ...unstated(), neverReady: true }),
  ).toEqual([left + 'not ready'])
  // The time for such files is over while Real-Debrid still answers.
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  let over = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 9000 ? over.signal : timeout(ms),
  )
  const end = () => over.abort(new DOMException('', 'TimeoutError'))
  expect(
    await leaves(useFixture(), 'late', unstated(), (rd) =>
      rd.hooks.set('torrents/addMagnet', end),
    ),
  ).toEqual([left + 'time over'])
  over = new AbortController()
  const refusal = new ReadableStream<Uint8Array>(
    {
      pull(stream) {
        end()
        stream.enqueue(new TextEncoder().encode('{"error_code":35}'))
        stream.close()
      },
    },
    { highWaterMark: 0 },
  )
  expect(
    await leaves(useFixture(), 'refused', unstated(), (rd) =>
      rd.hooks.set(
        'torrents/addMagnet',
        () => new Response(refusal, { status: 451 }),
      ),
    ),
  ).toEqual([left + 'refused, status 451 code 35'])
})

test('the six unstated files are those of the whole play, however many requests the browser makes of it (#3778)', async () => {
  const unready = [1, 2, 3, 4, 5, 6, 7, 8].map((n): [string, Listed] => [
    String(n),
    { ...unstated('eng'), neverReady: true },
  ])
  const { site, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-requests',
    held: [...unready, ['9', lower]],
  })
  const failedFiles: string[] = []
  const play = {
    play: 'unstated-requests',
    waits: true,
    capabilities: reader,
    failedFiles,
  }
  /** Goes on from each file that the debrid does not have ready. */
  async function untilOneOpens() {
    for (;;) {
      const answer = await site(play)
      if (!answer.advance) return answer
      failedFiles.push(answer.advance.fileId)
    }
  }
  // A background check that discarded its entry cannot promise a download.
  const ready = await site(play)
  expect(ready).toMatchObject({ url: cdn('9') })
  expect(ready.advance).toBeUndefined()
  expect(adds({ rd })).toBe(7)
  failedFiles.push(ready.fileId)
  const afterFailure = await site(play)
  expect(afterFailure.advance).toMatchObject({
    reason: 'preparing',
    remaining: 1,
  })
  expect(adds({ rd })).toBe(8)
  failedFiles.push(afterFailure.advance!.fileId)
  const wait = await site(play)
  expect(wait.advance).toMatchObject({ reason: 'preparing', remaining: 0 })
  expect(adds({ rd })).toBe(9)
  failedFiles.push(wait.advance!.fileId)
  // Only a caller that skips every download reaches the six discarded checks.
  expect(await untilOneOpens()).toMatchObject({ status: 404 })
  expect(new Set(failedFiles).size).toBe(9)
  expect(adds({ rd })).toBe(6 + 9)
})

/** Real-Debrid refuses each unstated file, and an English one is ready. */
const refusing = (letters: string): [string, Listed][] => [
  ...Array.from(letters, (letter): [string, Listed] => [
    letter,
    { ...unstated(), refused: true },
  ]),
  ['f', { name: 'Film English', quality: '1080p' }],
]
type Casa = Awaited<ReturnType<typeof casa>>
const adds = ({ rd }: Pick<Casa, 'rd'>) =>
  rd!.log.filter((path) => path === 'torrents/addMagnet').length

/** Goes on from each file that did not open, as every player does. */
async function untilAnswered(
  ask: Casa['device'],
  body: { failedFiles: string[] } & Record<string, unknown>,
) {
  for (let asked = 1; ; asked++) {
    const answer = await ask(body)
    body.failedFiles.push(...Object.keys(answer.failures ?? {}))
    if (!answer.advance) return { ...answer, asked }
    body.failedFiles.push(answer.advance.fileId)
  }
}

/** Time that only passes when told: the limits end with it. */
function clock() {
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  const limits: { until: number; end: AbortController }[] = []
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    if (ms > 9000 || ms === 2500) return timeout(ms)
    const end = new AbortController()
    limits.push({ until: Date.now() + ms, end })
    return end.signal
  })
  return (ms: number) => {
    later(ms)
    for (const { until, end } of limits)
      if (until <= Date.now()) end.abort(new DOMException('', 'TimeoutError'))
  }
}

test.each([
  ['no file set aside', false],
  ['the only file said to have it set aside', true],
])(
  'the app stops looking for her language after six unstated files that Real-Debrid refuses, with %s, and the next language plays (#4864)',
  async (_, remembers) => {
    const letters = '0123456789ab'
    const watched = await casa(useFixture(), [], {
      key: 'fake-key-bound-' + String(remembers),
      held: [
        ...(remembers ? [['e', dubbed] as [string, Listed]] : []),
        ...refusing(letters),
      ],
    })
    holds(watched.rd!, 'ef')
    const failedFiles: string[] = []
    if (remembers) {
      const { sourceDetails } = await watched.device({ list: true })
      failedFiles.push(
        sourceDetails.find(({ audio }) => audio.includes('pt-BR'))!.fileId,
      )
    }
    const play = { play: 'bound-' + String(remembers), failedFiles }
    const over = await untilAnswered(watched.device, {
      ...play,
      requestedAudio: 'pt-BR',
    })
    expect(over).toMatchObject({ status: 404, error: 'no_source' })
    expect(adds(watched)).toBe(6)
    // What the app asks once her language ran out.
    const next = await untilAnswered(watched.device, play)
    expect(next).toMatchObject({ url: cdn('f'), asked: 1 })
    expect(adds(watched)).toBe(6)
  },
)

test('the website stops at six unstated files too, with "Só estes" and without, and the next language plays (#4864)', async () => {
  for (const [i, more] of [{}, { acceptedAudio: ['pt-BR', 'en'] }].entries()) {
    const watched = await casa(useFixture(), [], {
      key: 'fake-key-bound-site' + i,
      held: refusing('0123456789ab'),
    })
    holds(watched.rd!, 'f')
    const played = await untilAnswered(watched.site, {
      play: 'bound-site-' + i,
      capabilities: reader,
      failedFiles: [],
      ...more,
    })
    expect(played).toMatchObject({ url: cdn('f') })
    expect(adds(watched)).toBe(6)
  }
})

test('with nothing else in the title, the unstated files left are still tried once her language ran out (#4864)', async () => {
  const watched = await casa(useFixture(), [], {
    key: 'fake-key-bound-only',
    held: [...refusing('0123456').slice(0, -1), ['8', unstated('por')]],
  })
  const play = { play: 'bound-only', failedFiles: [] }
  expect(
    await untilAnswered(watched.device, { ...play, requestedAudio: 'pt-BR' }),
  ).toMatchObject({ status: 404 })
  expect(await untilAnswered(watched.device, play)).toMatchObject({
    url: cdn('8'),
  })
})

test('an unstated file with her language still plays as the sixth, and one she picks by hand after the end (#4864)', async () => {
  const watched = await casa(useFixture(), [], {
    key: 'fake-key-bound-sixth',
    held: [
      ...refusing('01234').slice(0, -1),
      ['5', unstated('por')],
      ['6', unstated('por')],
    ],
  })
  const play = {
    play: 'bound-sixth',
    requestedAudio: 'pt-BR',
    failedFiles: [] as string[],
  }
  const sixth = await untilAnswered(watched.device, play)
  expect(sixth).toMatchObject({ url: cdn('5'), audio: ['pt'] })
  play.failedFiles.push(sixth.fileId)
  const { fileId, next } = sixth.sourceDetails.find(
    (file) => !play.failedFiles.includes(file.fileId),
  )!
  expect(await watched.device(play)).toMatchObject({ status: 404 })
  expect(
    await watched.device({
      ...play,
      manual: true,
      from: next - 1,
      expectedFile: fileId,
      failedFiles: undefined,
      requestedAudio: undefined,
    }),
  ).toMatchObject({ url: cdn('6') })
})

test('the entries of an account that cannot be read count too, after a failure (#4864)', async () => {
  const letters = '0123456789'
  const watched = await casa(useFixture(), [], {
    key: 'fake-key-bound-held',
    held: refusing(letters),
  })
  holds(watched.rd!, letters + 'f')
  for (const letter of letters)
    watched.rd!.hooks.set('torrents/info/H' + letter, () =>
      Response.json({ status: 'dead' }),
    )
  const play = { play: 'bound-held', failedFiles: ['e'.repeat(64)] }
  expect(
    await untilAnswered(watched.device, { ...play, requestedAudio: 'pt-BR' }),
  ).toMatchObject({ status: 404 })
  const looked = watched.rd!.log.filter((path) => path.startsWith('torrents/i'))
  expect(new Set(looked).size).toBe(6)
  expect(await watched.device(play)).toMatchObject({ url: cdn('f') })
})

test('the 9 seconds for unstated files are those of the whole play (#4864)', async () => {
  const watched = await casa(useFixture(), [], {
    key: 'fake-key-bound-time',
    held: refusing('0123456789ab'),
  })
  holds(watched.rd!, 'f')
  const pass = clock()
  watched.rd!.hooks.set('torrents/addMagnet', () => pass(5000))
  const play = { play: 'bound-time', failedFiles: [] }
  expect(
    await untilAnswered(watched.device, { ...play, requestedAudio: 'pt-BR' }),
  ).toMatchObject({ status: 404, error: 'no_source' })
  expect(adds(watched)).toBe(2)
  expect(await untilAnswered(watched.device, play)).toMatchObject({
    url: cdn('f'),
  })
  expect(adds(watched)).toBe(2)
})

test.each([
  ['an add', 'torrents/addMagnet', { status: 404, error: 'no_source' }],
  [
    'an entry it has',
    'torrents/info/H1',
    { status: 202, advance: { remaining: 0 } },
  ],
])(
  'an answer does not wait past the 9 seconds for a debrid that says nothing on %s (#4864)',
  async (name, path, says) => {
    const watched = await casa(useFixture(), [], {
      key: 'fake-key-bound-silent ' + name,
      held: [['1', unstated('por')], ...refusing('')],
    })
    if (path.endsWith('H1')) holds(watched.rd!, '1')
    const pass = clock()
    const silent = watched.rd!.gate()
    watched.rd!.hooks.set(path, () => {
      setTimeout(() => pass(9000), 5)
      return silent.promise
    })
    const answer = await watched.device({
      play: 'bound-silent-' + path.length,
      requestedAudio: 'pt-BR',
      // After a failure, the entries it has are looked at first.
      failedFiles: ['f'.repeat(64)],
      torrents: undefined,
    })
    silent.release()
    expect(answer).toMatchObject(says)
    expect(logged).toContain('Finder resolver debrid tracks time over')
  },
)

// "Continua tentando o idioma que pediu até esgotar as opções" (#4669): the end
// of #4864 is for a play by itself.
test.each([
  { ends: '6 files', ms: 0, anyAudio: false, tried: 6 },
  { ends: '6 files', ms: 0, anyAudio: true, tried: 12 },
  { ends: '9 seconds', ms: 5000, anyAudio: false, tried: 2 },
  { ends: '9 seconds', ms: 5000, anyAudio: true, tried: 12 },
])(
  'the end of $ends holds for a quality kept from another title, and not for one she picks: $anyAudio, $tried files before English',
  async ({ ms, anyAudio, tried }) => {
    const watched = await casa(useFixture(), [], {
      key: `fake-key-bound-picked-${ms}-${anyAudio}`,
      held: refusing('0123456789ab'),
    })
    holds(watched.rd!, 'f')
    const pass = clock()
    watched.rd!.hooks.set('torrents/addMagnet', () => pass(ms))
    const played = await untilAnswered(watched.device, {
      play: `bound-picked-${ms}-${anyAudio}`,
      exactQuality: 2160,
      anyAudio,
      marksAudio: anyAudio,
      failedFiles: [],
    })
    expect(played).toMatchObject({ url: cdn('f') })
    expect(adds(watched)).toBe(tried)
  },
)

test('the looks at a download, 10 s apart, take none of the 9 seconds (#4669)', async () => {
  const watched = await casa(useFixture(), [], {
    key: 'fake-key-bound-looks',
    held: [
      ['e', { ...dubbed, neverReady: true }],
      ['1', { ...unstated(), quality: '480p', refused: true }],
      ['2', { ...unstated('por'), quality: '480p' }],
    ],
  })
  const pass = clock()
  const { sourceDetails } = await watched.device({ list: true })
  const [hers, first, second] = sourceDetails.map(({ fileId }) => fileId)
  const ask = (...failedFiles: (string | undefined)[]) =>
    watched.device({
      play: 'bound-looks',
      requestedAudio: 'pt-BR',
      failedFiles,
      torrents: undefined,
    })
  // The search began.
  expect(await ask(hers, second)).toMatchObject({ advance: { fileId: first } })
  for (let look = 0; look < 4; look++) {
    expect(await ask(first, second)).toMatchObject({
      advance: { fileId: hers, reason: 'preparing' },
    })
    pass(10_000)
  }
  expect(await ask(hers, first)).toMatchObject({ url: cdn('2') })
})

test('an unstated file that TorBox still has to fetch waits behind a 720p in her language (#3778)', async () => {
  const { device } = await casa(useFixture(), [], {
    // No other test had a file refused to this account.
    key: 'fake-key-direct-unstated',
    files: [
      ['a', { name: 'Filme 2160p' }],
      ['b', { name: 'Filme Dublado 720p' }],
    ],
  })
  const only = { torrents: undefined }
  const { sourceDetails } = await device({ ...only, list: true })
  expect(sourceDetails.map(({ audio }) => audio)).toEqual([['pt-BR'], []])
})

test('on a film in English an unstated file is still a guess, until its tracks are known (#3778)', async () => {
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-english',
    held: [
      ['1', unstated('eng')],
      ['2', { ...dual, quality: '1080p', language: 'por' }],
      ['3', lower],
    ],
  })
  holds(rd!, '123')
  const film = 'tt9000201'
  const guess = ['en', 'advertised', true, true]
  const first = await device({ film })
  expect(first).toMatchObject({ url: cdn('2'), audio: ['pt'] })
  // What only the addon called "Dual" is told by its tracks as well.
  expect(audioListed(first)).toEqual([
    ['pt', 'confirmed'],
    ['pt-BR', 'advertised'],
    guess,
  ])
  expect(rd!.reads).toEqual(['2'])
  expect(await device({ film, audio: 'original' })).toMatchObject({
    url: cdn('1'),
    audio: ['en'],
  })
})

test('an unstated link is read too: it plays ahead of a lower one that names her language, and gives way without it or unread (#3778)', async () => {
  const lowerLink = link('pt.mp4', { name: '720p' })
  const probe = mkvs({ 'has.mkv': inMkv('por'), 'lacks.mkv': inMkv('eng') })
  const links: [path: string, plays: string, told: string[]][] = [
    ['has.mkv', 'has.mkv', ['pt', 'confirmed']],
    ['lacks.mkv', 'pt.mp4', ['en', 'confirmed']],
    ['unread.mp4', 'pt.mp4', ['']],
  ]
  for (const [path, plays, told] of links)
    for (const body of [{}, { requestedAudio: 'pt-BR' }]) {
      forgetAddonAnswers()
      forgetDirectLinks()
      const best = link(path, { name: '2160p', title: 'Filme' })
      const { device } = await casa(useFixture(), [lowerLink, best], { probe })
      const played = await device(body)
      expect(played).toMatchObject({ url: at(plays) })
      expect(audioListed(played)[0]).toEqual(told)
    }
})

test('unstated links leave enough of what a play asks for to the one that names her language, and the best of them plays without it (#3778)', async () => {
  const unstatedLinks = [1, 2, 3, 4, 5].map((n) =>
    link(`unstated${n}.mp4`, { name: '2160p', title: 'Filme' }),
  )
  const { device, hooks } = await casa(
    useFixture(),
    [...unstatedLinks, link('pt.mp4', { name: '720p' })],
    {},
  )
  expect(await device({ play: 'unstated-links' })).toMatchObject({
    url: at('pt.mp4'),
  })
  hooks.probe = ({ url }) =>
    url.endsWith('/pt.mp4') ? found({ status: 404 }) : video()
  expect(await device()).toMatchObject({ url: at('unstated1.mp4') })
})

test('a link that names her language goes ahead of an unstated file of the same height, and behind an unstated 4K (#3778)', async () => {
  for (const [quality, plays] of [
    ['1080p', at('pt.mp4')],
    ['2160p', cdn('1')],
  ]) {
    const { device } = await casa(useFixture(), [link('pt.mp4')], {
      key: 'fake-key-unstated-' + quality,
      held: [['1', unstated('por', quality)]],
    })
    expect(await device()).toMatchObject({ url: plays })
    closeFileTracks()
  }
})

test('a browser that repackages MKV through the proxy plays a nameless Matroska link (#4140)', async () => {
  const { site } = await casa(
    useFixture(),
    [
      link('pixeldrain-id', {
        name: '2160p',
        title: 'Filme Multi 2160p H.264',
        hints: { notWebReady: true },
      }),
      link('fallback.mp4', { name: '720p' }),
    ],
    {
      probe: ({ method, url }) =>
        url.endsWith('pixeldrain-id')
          ? new Response(method === 'HEAD' ? null : inMkv('hin', 'por'), {
              headers: { 'content-type': 'video/x-matroska' },
            })
          : video(),
    },
  )
  const capabilities = {
    video: ['H.264'],
    audio: [],
    nativeContainers: ['mp4', 'webm'],
    repackage: ['mkv'],
    proxy: true,
  }
  const played = await site({ capabilities })
  expect(played).toMatchObject({
    status: 200,
    url: at('pixeldrain-id'),
    audio: ['hi', 'pt'],
    remux: true,
    proxy: expect.stringMatching(/^\/api\/video\//),
  })
})

const hevc = () =>
  matroska([
    videoTrack('V_MPEGH/ISO/HEVC', 1920, 1080),
    audioTrack({ codec: 'A_AAC', language: 'por' }),
  ])

test('a header overrides the listing for this decoder only, without a second read (#4774)', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [
      link('first.mkv', { title: 'Filme Dublado H.264' }),
      link('second.mp4', { name: '720p' }),
    ],
    { probe: mkvs({ 'first.mkv': hevc() }) },
  )
  const capabilities = { video: ['H.264'], skipUnplayable: true }
  await device({ capabilities, list: true })
  expect(asked).toEqual([])
  expect(await device({ capabilities })).toMatchObject({
    url: at('second.mp4'),
  })
  expect(
    await device({ capabilities: { ...capabilities, video: ['HEVC'] } }),
  ).toMatchObject({ url: at('first.mkv') })
  expect(await device({ capabilities, manual: true })).toMatchObject({
    url: at('first.mkv'),
  })
  expect(headersRead(asked)).toEqual([at('first.mkv')])
})

test('a link the device has no decoder for goes after the ones it shows, by its listing or once it was read, and is the last resort (#5014)', async () => {
  const deep = matroska([
    videoTrack('V_MPEGH/ISO/HEVC', 1920, 1080, hevcSetup(10)),
    audioTrack({ codec: 'A_AAC', language: 'por' }),
  ])
  const { device } = await casa(
    useFixture(),
    [
      link('says.mkv', { title: 'Filme Dublado x265 10bit' }),
      link('read.mkv', { title: 'Filme Dublado' }),
      link('shown.mp4', { name: '720p', title: 'Filme Dublado H.264' }),
    ],
    { probe: mkvs({ 'says.mkv': deep, 'read.mkv': deep }) },
  )
  const capabilities = {
    video: ['H.264', 'HEVC'],
    tenBits: [] as string[],
    skipUnplayable: true,
  }
  const shown = await device({ capabilities })
  expect(shown).toMatchObject({ url: at('shown.mp4') })
  expect(await device({ capabilities })).toMatchObject({
    url: at('shown.mp4'),
  })
  const left = await device({ capabilities, failedFiles: [shown.fileId] })
  expect([at('says.mkv'), at('read.mkv')]).toContain(left.url)
  expect(
    await device({ capabilities: { ...capabilities, tenBits: ['HEVC'] } }),
  ).toMatchObject({ url: at('says.mkv') })
})

const eightBits = {
  video: ['H.264', 'HEVC'],
  tenBits: [] as string[],
  skipUnplayable: true,
}
const track = (language: string, bits?: 8 | 10) =>
  matroska([
    bits
      ? videoTrack('V_MPEGH/ISO/HEVC', 1920, 1080, hevcSetup(bits))
      : videoTrack('V_MPEG4/ISO/AVC', 1920, 1080),
    audioTrack({ codec: 'A_AAC', language }),
  ])

test('a link the device cannot show goes after one in another language (#5014)', async () => {
  const { device } = await casa(
    useFixture(),
    [link('other.mkv'), link('dark.mkv')],
    {
      probe: mkvs({
        'other.mkv': track('eng'),
        'dark.mkv': track('por', 10),
      }),
    },
  )
  const other = await device({ capabilities: eightBits, audio: 'pt-BR' })
  expect(other).toMatchObject({ url: at('other.mkv') })
  expect(
    await device({
      capabilities: eightBits,
      audio: 'pt-BR',
      failedFiles: [other.fileId],
    }),
  ).toMatchObject({ url: at('dark.mkv') })
  expect(
    await device({
      capabilities: { ...eightBits, tenBits: ['HEVC'] },
      audio: 'pt-BR',
    }),
  ).toMatchObject({ url: at('dark.mkv') })
})

test('a torrent the device cannot show goes after a link in another language (#5014)', async () => {
  const deep = { ...torrent('a'), title: 'Filme Dublado x265 10bit 👤 40' }
  const { device } = await casa(useFixture(), [link('other.mkv'), deep], {
    probe: mkvs({ 'other.mkv': track('eng') }),
  })
  expect(
    await device({ capabilities: eightBits, audio: 'pt-BR' }),
  ).toMatchObject({ url: at('other.mkv') })
})

test('a link whose picture nobody knows does not give way to one the device cannot show (#5014)', async () => {
  const { device } = await casa(useFixture(), [
    link('unknown.mp4'),
    link('dark.mp4', { title: 'Filme Dublado x265 10bit' }),
  ])
  expect(await device({ capabilities: eightBits })).toMatchObject({
    url: at('unknown.mp4'),
  })
})

test('a browser can still convert the video discovered without a language request (#4774)', async () => {
  const { site, asked } = await casa(useFixture(), [link('movie.mkv')], {
    probe: mkvs({ 'movie.mkv': hevc() }),
  })
  const capabilities = {
    video: ['H.264'],
    nativeContainers: ['mkv'],
    convertVideo: ['HEVC'],
    repackage: ['mkv'],
    proxy: true,
    skipUnplayable: true,
  }
  const played = await site({ capabilities, avoidAudio: 'en' })
  expect(played).toMatchObject({ url: at('movie.mkv'), remux: true })
  expect(headersRead(asked)).toEqual([at('movie.mkv')])
})

test('debrid reuses the language probe and cached video for each decoder before opening again (#4774)', async () => {
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-decoders',
    held: [
      ['1', unstated('por')],
      ['2', { ...lower, name: 'Filme Dublado H.264' }],
    ],
  })
  holds(rd!, '12')
  // Only the first is HEVC.
  rd!.hooks.set('read', () =>
    rd!.reads.at(-1) === '1' ? new Response(hevc()) : undefined,
  )
  const limited = { capabilities: { video: ['H.264'], skipUnplayable: true } }
  const played = await device(limited)
  expect(played).toMatchObject({
    url: cdn('2'),
    sourceDetails: [{ unplayable: true }, { fileId: played.fileId }],
  })
  expect(
    await device({ ...limited, failedFiles: [played.fileId] }),
  ).toMatchObject({ error: 'no_source' })
  expect(opensOf(rd!)).toBe(2)
  expect(await device(limited)).toMatchObject({ url: cdn('2') })
  expect(opensOf(rd!)).toBe(3)
  expect(
    await device({ capabilities: { video: ['HEVC'], skipUnplayable: true } }),
  ).toMatchObject({ url: cdn('1') })
  expect(rd!.reads).toEqual(['1', '2'])
})

test('an unreadable debrid header is tried just once before the web answer and leaves the file available (#4774)', async () => {
  const { site, rd } = await casa(useFixture(), [], {
    key: 'fake-key-inconclusive',
    held: [
      ['1', dubbed],
      ['2', lower],
    ],
  })
  holds(rd!, '12')
  rd!.hooks.set('read', () => new Response('not Matroska'))
  const played = await site({
    capabilities: { ...reader, skipUnplayable: true },
  })
  expect(played).toMatchObject({ url: cdn('1') })
  expect(played.rejectedFiles).toBeUndefined()
  expect(opensOf(rd!)).toBe(1)
  expect(rd!.reads).toEqual(['1'])
  expect(logged.some((line) => line.includes('unreadable'))).toBe(true)
})

test('a held file whose picture nobody knows does not give way to one the device cannot show (#5014)', async () => {
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unknown-dark',
    held: [
      ['1', dubbed],
      ['2', { ...dubbed, name: 'Filme Dublado 1080p x265 10bit' }],
    ],
  })
  holds(rd!, '12')
  rd!.hooks.set('read', () => new Response('not Matroska'))
  expect(
    await device({ capabilities: eightBits, avoidAudio: 'en' }),
  ).toMatchObject({ url: cdn('1') })
  expect(
    await device({
      capabilities: { ...eightBits, tenBits: ['HEVC'] },
      avoidAudio: 'en',
    }),
  ).toMatchObject({ url: cdn('2') })
})

function nextHeaderDeadline() {
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  const limit = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 2500 && !limit.signal.aborted ? limit.signal : timeout(ms),
  )
  return limit
}

test('a metadata timeout yields to a ready link without resting or rejecting the slow one (#4774)', async () => {
  const limit = nextHeaderDeadline()
  const { device, asked } = await casa(
    useFixture(),
    [link('slow.mkv'), link('ready.mp4', { title: 'Filme Dublado H.264 AAC' })],
    {
      probe: ({ method }, signal) => {
        if (method === 'HEAD') return video()
        limit.abort()
        signal.throwIfAborted()
        return video()
      },
    },
  )
  const capabilities = { skipUnplayable: true, video: ['H.264'] }
  const played = await device({ capabilities })
  expect(played).toMatchObject({ url: at('ready.mp4') })
  expect(played.rejectedFiles).toBeUndefined()
  expect(headersRead(asked)).toEqual([at('slow.mkv')])
  expect(
    await device({ capabilities, failedFiles: [played.fileId] }),
  ).toMatchObject({ url: at('slow.mkv') })
})

test('a stalled debrid header uses the same deadline and yields to a known held file (#4774)', async () => {
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-stalled',
    held: [
      ['1', dubbed],
      ['2', { name: 'Filme Dublado H.264 AAC' }],
    ],
  })
  holds(rd!, '12')
  const limit = nextHeaderDeadline()
  rd!.hooks.set('read', () => {
    limit.abort()
    return Promise.reject(limit.signal.reason)
  })
  const played = await device({
    capabilities: { video: ['H.264'], skipUnplayable: true },
  })
  expect(played).toMatchObject({ url: cdn('2') })
  expect(played.rejectedFiles).toBeUndefined()
  expect(rd!.reads).toEqual(['1', '2'])
  expect(opensOf(rd!)).toBe(2)
  expect(logged).toContain('Finder resolver debrid tracks timeout')
})

test('a direct MP4 wins before opening an equal conversion and leaves it for recovery', async () => {
  const {
    site,
    device: native,
    rd,
  } = await casa(
    useFixture(),
    [link('film.mp4', { title: 'Filme Dublado x264 AAC' })],
    {
      key: 'fake-ready-direct',
      held: [
        ['a', { name: 'Filme Dublado x265', videoCodec: 'V_MPEGH/ISO/HEVC' }],
      ],
    },
  )
  holds(rd!, 'a')
  const capabilities = {
    video: ['H.264'],
    audio: [],
    nativeContainers: ['mp4'],
    skipUnplayable: true,
    convertLinks: true,
  }
  for (const device of ['phone', 'desktop', 'tv']) {
    const request = { capabilities, context: { device, network: 'unknown' } }
    const before = opensOf(rd!)
    const first = await site(request)
    expect(first.url).toBe(at('film.mp4'))
    expect(opensOf(rd!)).toBe(before)
    expect(
      await site({ ...request, failedFiles: [first.fileId] }),
    ).toMatchObject({
      url: cdn('a'),
      download: expect.any(String),
    })
  }
  // Android TV and Fire TV share the TV device class and report their decoders.
  for (const device of ['phone', 'tv']) {
    const context = { device, network: 'wifi' }
    const appCapabilities = {
      linkHeaders: true,
      skipUnplayable: true,
      audio: [],
    }
    const play = (video: string[]) =>
      native({ context, capabilities: { ...appCapabilities, video } })
    expect((await play(['H.264'])).url).toBe(at('film.mp4'))
    expect((await play(['H.264', 'HEVC'])).url).toBe(cdn('a'))
  }
})

test('a browser prefers the direct link over an equal link needing local conversion', async () => {
  const { site, asked } = await casa(useFixture(), [
    link('packed.mkv', { title: 'Filme Dublado x264' }),
    link('plain.mp4', { title: 'Filme Dublado x264' }),
  ])
  const capabilities = {
    ...reader,
    nativeContainers: ['mp4'],
    proxy: true,
    skipUnplayable: true,
  }
  const first = await site({ capabilities })
  expect(first.url).toBe(at('plain.mp4'))
  expect(asked.map((one) => one.url)).not.toContain(at('packed.mkv'))
  expect(
    await site({ capabilities, failedFiles: [first.fileId] }),
  ).toMatchObject({ url: at('packed.mkv') })
})

test.each(['link', 'debrid'])(
  'a known codec cannot displace declared German on an equal %s (#3778)',
  async (kind) => {
    const direct = kind === 'link'
    const { device, rd, asked } = await casa(
      useFixture(),
      direct
        ? [
            link('named.mp4', { title: 'Film German' }),
            link('other.mp4', { title: 'Film H.264' }),
          ]
        : [],
      direct
        ? {}
        : {
            held: [
              ['1', { name: 'Film German 1080p' }],
              ['2', { name: 'Film H.264 1080p' }],
            ],
          },
    )
    if (rd) {
      holds(rd, '12')
      rd.hooks.set('read', () => new Response('unreadable'))
    }
    const played = await device({
      audio: 'de',
      capabilities: { video: ['H.264'], skipUnplayable: true },
    })
    expect(played.url).toBe(direct ? at('named.mp4') : cdn('1'))
    const opens = rd
      ? opensOf(rd)
      : asked.filter(({ method }) => method === 'HEAD').length
    expect(opens).toBe(1)
  },
)

test.each([
  ['hvc1.1.6.L93.B0', 'hev1.1.6.L93.B0', 'other.mp4'],
  ['hvc1.1.6.L93.B0', 'avc1.4d401f', 'list.m3u8'],
  ['hvc1.1.6.L93.B0', '', 'list.m3u8'],
  ['hvc1.1.6.L93.B0', 'unknown', 'list.m3u8'],
])(
  'an HLS master with %s and %s is checked once after intent without an audio request',
  async (first, second, winner) => {
    const variant = (codec: string) =>
      '#EXT-X-STREAM-INF:BANDWIDTH=500000' +
      (codec ? ',CODECS="' + codec + ',mp4a.40.2"' : '') +
      '\nchild.m3u8'
    const { device, asked } = await casa(
      useFixture(),
      [link('list.m3u8'), link('other.mp4', { name: '720p' })],
      {
        probe: playlists({
          'list.m3u8': ['#EXTM3U', variant(first), variant(second)].join('\n'),
        }),
      },
    )
    const request = {
      avoidAudio: 'en',
      capabilities: {
        linkHeaders: true,
        video: ['H.264'],
        skipUnplayable: true,
      },
    }
    await device({ ...request, list: true })
    expect(asked).toEqual([])
    expect((await device(request)).url).toBe(at(winner))
    expect(
      (
        await device({
          ...request,
          capabilities: { ...request.capabilities, video: ['HEVC'] },
        })
      ).url,
    ).toBe(at('list.m3u8'))
    expect(
      asked.filter(({ method }) => method === 'GET').map(({ url }) => url),
    ).toEqual([at('list.m3u8')])
  },
)

test('an original-only play cancels a slow probe and takes a verified direct file once', async () => {
  const limit = nextHeaderDeadline()
  const probe = mkvs({ 'original.mkv': inMkv('eng', 'por') })
  const { device, asked } = await casa(
    useFixture(),
    [
      link('slow.mkv'),
      link('slow.mkv'),
      link('original.mkv', { title: 'Filme', name: '720p' }),
    ],
    {
      probe: (request, signal) => {
        if (request.method === 'GET' && request.url === at('slow.mkv')) {
          limit.abort()
          signal.throwIfAborted()
        }
        return probe(request, signal)
      },
    },
  )
  const only = { audio: 'original', acceptedAudio: ['original'] }
  expect(await device(only)).toMatchObject({
    url: at('original.mkv'),
    audio: ['en', 'pt'],
  })
  expect(headersRead(asked)).toEqual([at('slow.mkv'), at('original.mkv')])
})
