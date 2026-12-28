import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import type { Addon, Stream } from './addons/stremio'
import { stremioAddon } from './addons/stremio'
import { PUBLIC_TRACKERS, resetLiveSeeds } from './live-seeds'
import { playbackFile } from './playback-file'
import {
  refreshAddon,
  resolveAddon,
  torrentSources,
  type SourceOptions,
} from './real-debrid'
import { forgetNumbers } from './source-numbers'
import { forgetAddonAnswers } from './sources'
import type { Transport } from './tracker-scrape'

const OPENTRACKR = 'tracker.opentrackr.org'
const film = { film: 'tt9000102', from: 0 }
const app = { language: 'en', torrents: true }
const [a, b, c] = ['a', 'b', 'c'].map((digit) => digit.repeat(40))

/** Trackers in memory that speak BEP 15: `counts` is what each host says of
 * each torrent (0 of one it does not know), a host that is not in it never
 * answers. Every name has a public address unless `addresses` says others. */
function trackers(
  counts: Record<string, Record<string, number>>,
  addresses: Record<string, string[]> = {},
) {
  const hosts = new Map<string, string>()
  const scrapes: { host: string; port: number; hashes: string[] }[] = []
  const sent: string[] = []
  let closed = 0
  const { promise: opened, resolve: open } = Promise.withResolvers<void>()

  function answer(host: string, port: number, packet: Buffer) {
    const action = packet.readUInt32BE(8)
    const head = Buffer.alloc(8)
    head.writeUInt32BE(action, 0)
    packet.copy(head, 4, 12, 16)
    if (action === 0) {
      expect(packet.readBigUInt64BE(0)).toBe(0x41727101980n)
      return Buffer.concat([head, Buffer.from('connect!')])
    }
    expect(packet.subarray(0, 8).toString()).toBe('connect!')
    const hashes = packet.subarray(16).toString('hex').match(/.{40}/g) ?? []
    scrapes.push({ host, port, hashes })
    const rows = hashes.map((hash) => {
      const row = Buffer.alloc(12)
      row.writeUInt32BE(counts[host]?.[hash] ?? 0, 0)
      return row
    })
    return Buffer.concat([head, ...rows])
  }
  const transport: Transport = {
    async resolve(host) {
      const found = addresses[host] ?? [`93.184.0.${hosts.size + 1}`]
      for (const address of found) hosts.set(address, host)
      return found
    },
    open(heard) {
      open()
      return {
        send(packet, port, address) {
          const host = hosts.get(address) ?? address
          sent.push(host)
          if (host in counts)
            queueMicrotask(() =>
              heard(answer(host, port, packet), port, address),
            )
        },
        close: () => closed++,
      }
    },
  }
  forgetAddonAnswers()
  resetLiveSeeds(transport)
  return { scrapes, sent, opened, closed: () => closed }
}

beforeEach(() => {
  forgetAddonAnswers()
  vi.useFakeTimers()
  onTestFinished(() => {
    vi.useRealTimers()
    resetLiveSeeds()
  })
})

const stream = (hash: string, seeds?: number, more: Partial<Stream> = {}) =>
  ({
    hash,
    seeds,
    filename: hash[0] + '.mp4',
    resolution: 1080,
    audio: ['en'],
    addons: ['torrentio'],
    ...more,
  }) as Stream
const listing = (...streams: Stream[]): Addon[] => [
  { name: 'torrentio', streams: async () => streams },
]
/** The order of the list, `ms` after the trackers were asked. */
async function order(
  from: Addon[],
  asked: { opened: Promise<void> },
  ms: number,
) {
  const list = torrentSources(film, app, from)
  await asked.opened
  await vi.advanceTimersByTimeAsync(ms)
  return (await list).choices?.map(({ hash }) => hash)
}

test('Who shares a file now orders it, whatever its addon said, and the best informed tracker wins', async () => {
  const asked = trackers({
    [OPENTRACKR]: { [a]: 2, [b]: 40, [c]: 9 },
    'explodie.org': { [a]: 1, [b]: 0, [c]: 12 },
  })
  const from = listing(stream(a, 900), stream(b, 3), stream(c))
  expect(await order(from, asked, 200)).toEqual([b, c, a])
  expect(asked.closed()).toBe(1)
})

test('A torrent the trackers say 0 of goes behind its equals and stays in the list, after the whole second', async () => {
  const asked = trackers({ [OPENTRACKR]: { [b]: 1 } })
  const from = listing(stream(a, 900), stream(b, 1))
  let done = false
  const list = torrentSources(film, app, from).finally(() => (done = true))
  await asked.opened
  await vi.advanceTimersByTimeAsync(999)
  expect(done).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  expect((await list).choices?.map(({ hash }) => hash)).toEqual([b, a])
})

test('With no tracker answering, or no socket, the addons order the list', async () => {
  const from = listing(stream(a, 3), stream(b, 900))
  expect(await order(from, trackers({}), 1000)).toEqual([b, a])
  resetLiveSeeds({
    resolve: async () => [],
    open() {
      throw new Error('no socket')
    },
  })
  const list = await torrentSources(film, app, from)
  expect(list.choices?.map(({ hash }) => hash)).toEqual([b, a])
})

test('Plays at the same time share one scrape; a count lasts 15 minutes, a silence 5', async () => {
  const asked = trackers({ [OPENTRACKR]: { [a]: 5, [b]: 6 } })
  const from = listing(stream(a), stream(b))
  await Promise.all([order(from, asked, 200), order(from, asked, 0)])
  expect(asked.scrapes).toHaveLength(1)
  await vi.advanceTimersByTimeAsync(14 * 60_000)
  await torrentSources(film, app, from)
  expect(asked.scrapes).toHaveLength(1)
  await vi.advanceTimersByTimeAsync(60_000)
  await order(from, asked, 200)
  expect(asked.scrapes).toHaveLength(2)

  const silent = trackers({})
  await order(from, silent, 1000)
  const once = silent.sent.length
  await torrentSources(film, app, from)
  expect(silent.sent).toHaveLength(once)
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  await order(from, silent, 1000)
  expect(silent.sent).toHaveLength(2 * once)
})

test('A packet asks for at most 70 torrents', async () => {
  const hashes = Array.from({ length: 100 }, (_, i) =>
    (i + 1).toString(16).padStart(40, '0'),
  )
  const counts = Object.fromEntries(hashes.map((hash, i) => [hash, i + 1]))
  const asked = trackers({ [OPENTRACKR]: counts })
  const found = await order(
    listing(...hashes.map((hash) => stream(hash))),
    asked,
    200,
  )
  expect(asked.scrapes.map((s) => s.hashes.length)).toEqual([70, 30])
  expect(found).toEqual(hashes.toReversed())
})

test('Only a udp tracker with a port and nothing but public addresses is asked, and at most 20 of them', async () => {
  const refused = {
    'loopback.example': ['127.0.0.1'],
    'home.example': ['192.168.0.2'],
    'metadata.example': ['169.254.169.254'],
    'docker.example': ['172.18.0.3'],
    'mapped.example': ['::1'],
    'mixed.example': ['93.184.1.1', '10.0.0.1'],
  }
  const own = [
    ...Object.keys(refused).map((host) => `udp://${host}:80/announce`),
    'udp://10.0.0.9:80/announce',
    'udp://noport.example/announce',
    'udp://zero.example:0/announce',
    'http://web.example:80/announce',
    'udp://own.example:6969/announce',
  ]
  const asked = trackers(
    { [OPENTRACKR]: { [a]: 1 }, 'own.example': { [a]: 8 } },
    refused,
  )
  await order(listing(stream(a, 1, { trackers: own })), asked, 200)
  expect(new Set(asked.sent)).toEqual(
    new Set([
      'own.example',
      ...PUBLIC_TRACKERS.map((tracker) => new URL(tracker).hostname),
    ]),
  )
  expect(asked.scrapes).toContainEqual({
    host: 'own.example',
    port: 6969,
    hashes: [a],
  })

  const many = Array.from(
    { length: 40 },
    (_, i) => `udp://t${i}.example:80/announce`,
  )
  const crowd = trackers({})
  const from = listing(
    stream(b, 1, { trackers: many.slice(0, 20) }),
    stream(c, 1, { trackers: many.slice(20) }),
  )
  await order(from, crowd, 1000)
  expect(new Set(crowd.sent).size).toBe(20)
  // The public ones know most torrents: the cap never leaves them out.
  expect(crowd.sent).toContain(OPENTRACKR)
})

test('A torrent marked private is neither announced to nor asked of a tracker it does not list', async () => {
  const own = 'udp://members.example:80/announce'
  const passkey = 'https://members.example/' + '0f'.repeat(16) + '/announce'
  const full = Array.from(
    { length: 30 },
    (_, i) => `udp://t${i}.example:80/announce`,
  )
  const sources = (list: string[]) => list.map((t) => 'tracker:' + t)
  const streams = [
    { infoHash: a, private: true, sources: sources([own]) },
    { infoHash: b, sources: sources([passkey]) },
    { infoHash: c, sources: sources(full) },
  ]
  vi.stubGlobal('fetch', async () => Response.json({ streams }))
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const asked = trackers({ [OPENTRACKR]: { [c]: 1 }, 'members.example': {} })
  const list = torrentSources(film, app, [
    stremioAddon('torrentio', 'https://torrentio.test/'),
  ])
  await asked.opened
  await vi.advanceTimersByTimeAsync(1000)
  const { choices } = await list
  const given = (hash: string) => choices?.find((s) => s.hash === hash)
  expect(given(a)?.trackers).toEqual([own])
  expect(given(b)?.trackers).toEqual([passkey])
  // A full list makes room for the public ones.
  expect(given(c)?.trackers).toHaveLength(30)
  expect(given(c)?.trackers).toEqual(expect.arrayContaining(PUBLIC_TRACKERS))
  expect(asked.scrapes).toEqual(
    expect.arrayContaining([
      { host: OPENTRACKR, port: 1337, hashes: [c] },
      { host: 'members.example', port: 80, hashes: [a] },
    ]),
  )
  expect(asked.scrapes).toHaveLength(2)
})

test('With Real-Debrid, only what the device plays as a torrent is asked about, never a file it already holds', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json([{ hash: a, status: 'downloaded', id: 'RD1' }]),
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const play = (options: object) =>
    resolveAddon(
      film,
      'fake-key',
      { language: 'en', ...options },
      async () => new Response(),
      listing(stream(a, 1), stream(b, 9), stream(c, 1)),
    )
  const asked = trackers({ [OPENTRACKR]: { [b]: 1, [c]: 50 } })
  await play({})
  expect(asked.sent).toEqual([])
  const app = play({ independent: () => true })
  await asked.opened
  await vi.advanceTimersByTimeAsync(200)
  await app
  expect(asked.scrapes.map((s) => s.hashes)).toEqual([[b, c]])
})

/** A play in the app on a Casa whose Real-Debrid holds `a`. */
function appPlay(streams: Stream[], more: Partial<SourceOptions> = {}) {
  vi.stubGlobal('fetch', async (input: string) => {
    const path = new URL(input).pathname
    if (path.endsWith('/torrents'))
      return Response.json([{ hash: a, status: 'downloaded', id: 'RD1' }])
    if (path.endsWith('/addMagnet')) return Response.json({ id: 'RD1' })
    if (path.includes('/info/'))
      return Response.json({
        status: 'downloaded',
        files: [{ id: 1, path: '/film.mp4', selected: 1 }],
        links: ['https://real-debrid.com/d/FILM'],
      })
    return Response.json({ download: 'https://cdn.example/film.mp4' })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
    forgetNumbers()
  })
  const options = {
    language: 'en',
    step: true,
    play: 'play',
    failedFiles: new Set<string>(),
    independent: () => true,
    ...more,
  }
  const from = listing(...streams)
  const played = async () => {
    const asking: SourceOptions = options
    const found = await resolveAddon(film, 'k', asking, async () => null, from)
    if (found instanceof Response) throw new Error('refused')
    return found
  }
  return { played, rest: () => refreshAddon(film, 'k', options, from) }
}
const numbers = (found: { choices?: { hash: string; next: number }[] }) =>
  found.choices?.map(({ hash, next }) => [hash[0], next]).toSorted()

test('A file Real-Debrid holds that ranks first plays without waiting for the counts, which still come and move no number (#3239)', async () => {
  // Nobody answers: a wait would last the whole second, and no clock moves.
  const asked = trackers({ [OPENTRACKR]: { [c]: 50 } })
  const { played, rest } = appPlay([stream(a, 1), stream(b, 9), stream(c, 1)])
  const found = await played()
  expect(found).toMatchObject({ url: 'https://cdn.example/film.mp4', next: 1 })
  expect(numbers(found)).toEqual([
    ['a', 1],
    ['b', 2],
    ['c', 3],
  ])
  await asked.opened
  const list = rest()
  await vi.advanceTimersByTimeAsync(1000)
  const whole = await list
  expect(whole.choices?.map(({ hash }) => hash)).toEqual([a, c, b])
  expect(numbers(whole)).toEqual(numbers(found))
})

test('While a torrent ranks first, the counts choose which one, and the play waits for them', async () => {
  const asked = trackers({ [OPENTRACKR]: { [b]: 1, [c]: 50 } })
  const better = { resolution: 2160 }
  const { played } = appPlay([
    // Held, but too low to lead a better torrent (#3240).
    stream(a, 1, { resolution: 720 }),
    stream(b, 9, better),
    stream(c, 1, better),
  ])
  let done = false
  const found = played().finally(() => (done = true))
  await asked.opened
  await vi.advanceTimersByTimeAsync(199)
  expect(done).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  expect(await found).toMatchObject({ independent: { hash: c } })
})

test('The held file of the exact quality she picked plays without waiting for the counts, until it fails (#4807)', async () => {
  // Nobody answers: a wait would last the whole second, and no clock moves.
  trackers({})
  const at720 = { resolution: 720 }
  const files = [stream(b, 900, at720), stream(a, 1, at720)]
  const picked: Partial<SourceOptions> = {
    exactQuality: 720,
    anyAudio: true,
    // Torrents played better on such devices.
    history: (route) => () => (route === 'torrent' ? [-1, 0] : [0, 0]),
  }
  expect(await appPlay(files, picked).played()).toMatchObject({
    url: 'https://cdn.example/film.mp4',
    resolution: 720,
  })
  const failedFiles = new Set([playbackFile({ hash: a })])
  const next = appPlay(files, { ...picked, failedFiles }).played()
  await vi.advanceTimersByTimeAsync(1000)
  expect(await next).toMatchObject({ independent: { hash: b } })
})
