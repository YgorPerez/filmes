import { join } from 'node:path'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  orderHouseholdDebrid,
  removeHouseholdDebrid,
  setHouseholdPlatformKey,
  setPlatformKey,
} from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { asAdmin } from '../../../packages/engine/test/data/accounts.ts'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'
import { forgetKeptLists } from '../../server/kept-list'
import { closeCheckEntries } from '../../server/check-entries'
import { closeFileTracks, knownTracks } from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { forgetOutsideFailures } from '../../server/outside-failure'
import { playbackFile } from '../../server/playback-file'
import {
  pairedDevice,
  saveDebrid,
  tvCasa,
  tvOrigin,
  tvOwner,
} from '../../test/finder'
import {
  hashOf,
  realDebrid,
  rejected,
  type Listed,
} from '../../test/real-debrid'
import {
  fakeTorBox,
  nzbHashOf,
  refusedBy,
  type TorBoxFile,
} from '../../test/torbox'
import { tvPairing, tvRequest } from './households'
import { playbackHouseholdsPage } from './operations'

// A Casa with Real-Debrid and TorBox (#3455, ADR 0020): one ranking over what
// both hold, and each file through a key that has it.

const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
/** What the players send: one file at a time. */
const stepped = { step: true, failedFiles: [] as string[] }
const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const nzb = (letter: string) =>
  playbackFile({ hash: nzbHashOf(letter), index: 0 })
/** The link of the first file of each torrent, by who opened it. */
const viaTorBox = (letter: string) => `https://cdn.example/${letter}/film/0`
const viaRealDebrid = (letter: string) => `https://cdn.example/${letter}1.mkv`

type Answer = {
  status: number
  url?: string
  error?: string
  fileId?: string
  torrent?: { infoHash: string }
  debridRef?: string
  download?: string
  advance?: { fileId: string; reason: string }
}

let logged: string[]
/** Keys of their own for each test: the server remembers what it added. */
let made = 0
beforeEach(() => {
  forgetKeptLists()
  logged = []
  made++
  forgetKeyFailures()
  forgetOutsideFailures()
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 20, 12) })
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  onTestFinished(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    closeCheckEntries()
    closeFileTracks()
    if (logged.some((line) => /fake-|SECRET|Filme/.test(line)))
      throw new Error('a key, a title or a message in the log')
  })
})

const MINUTE = 60_000
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

type Service = 'real-debrid' | 'torbox'
/** A file as the addon lists it, and which service has it. */
type File = TorBoxFile & Listed & { held?: boolean }

/** Bruno's Casa with a key of each service, in the order of `services`. */
async function casa(
  fixture: Fixture,
  services: Service[],
  files: [string, File][],
) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  const keys = {
    'real-debrid': `fake-rd-${made}`,
    torbox: `fake-tb-${made}`,
  }
  for (const service of services)
    await saveDebrid(engine, service, keys[service])
  const box = fakeTorBox(files)
  const toTorBox = fetch
  const rd = realDebrid(files)
  const toRealDebrid = fetch
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
    const { host } = new URL(input)
    const real = host === 'api.real-debrid.com' || host === 'cdn.example'
    return (real ? toRealDebrid : toTorBox)(input, init)
  })
  for (const [letter, { held }] of files)
    if (held)
      rd.torrents.set(`KEPT${letter}`, {
        hash: hashOf(letter),
        status: 'downloaded',
        selected: [1],
      })
  const read = async (answer: Response): Promise<Answer> => {
    const body = await answer.text()
    expect(body + JSON.stringify([...answer.headers])).not.toMatch(
      /fake-|SECRET|requestdl|api\.torbox/,
    )
    return {
      status: answer.status,
      ...(body ? (JSON.parse(body) as object) : {}),
    }
  }
  return {
    box,
    rd,
    engine,
    keys,
    /** An admin lets the Casa use a Chave do Finder. */
    lend: async (service: Service = 'real-debrid') => {
      const as = await asAdmin(fixture)
      const lent = `fake-lent-${made}`
      const saved = await engine.run(setPlatformKey({ service, key: lent }), as)
      const allowed = await engine.run(
        setHouseholdPlatformKey({ household: tvCasa, enabled: true }),
        as,
      )
      expect([saved.exitCode, allowed.exitCode]).toEqual([0, 0])
      return lent
    },
    /** What Operações shows of the Chave do Finder of the Casa. */
    opens: async () => {
      const as = await asAdmin(fixture)
      const households = await playbackHouseholdsPage({
        run: (action) => engine.run(action, as),
      })
      return households!.find((c) => c.household === tvCasa)!.platformOpens
    },
    /** Which services were asked for anything by `play`. */
    asking: async (play: () => Promise<Answer>) => {
      rd.keys.clear()
      box.keys.clear()
      const answer = await play()
      return { answer, keys: [...rd.keys, ...box.keys] }
    },
    reorder: (...order: Service[]) =>
      engine.run(orderHouseholdDebrid({ household: tvCasa, services: order }), {
        owner: 'bruno',
      }),
    /** The phone or the TV. */
    device: async (body: object = stepped) =>
      read(await api('resolver', deviceToken, { ...film, ...body })),
    /** Bruno's browser. */
    site: async (body: object = stepped, action = 'resolver') =>
      read(
        await tvRequest(
          new Request(`${tvOrigin}/api/tv/${action}`, {
            method: 'POST',
            headers: { origin: tvOrigin },
            body: JSON.stringify({ ...film, browser: true, ...body }),
          }),
          action,
          engine,
          tvPairing(),
          tvOrigin,
          tvOwner,
        ),
      ),
  }
}
const BOTH: Service[] = ['real-debrid', 'torbox']

test('a better file only the second key holds beats a worse one the first holds', async () => {
  const { rd, device } = await casa(useFixture(), BOTH, [
    ['a', { name: 'Filme Dublado 720p', held: true }],
    ['b', { name: 'Filme Dublado 1080p', cached: true }],
  ])
  expect(await device()).toMatchObject({
    fileId: idOf('b'),
    url: viaTorBox('b'),
  })
  expect(rd.log).toEqual(['torrents'])
})

test('a slow open gives way only to an equivalent the same key holds (#4960)', async () => {
  const filename = 'Filme.2021.1080p.H264.AAC.Dublado.mp4'
  const { site } = await casa(useFixture(), BOTH, [
    ['a', { name: filename, filename, held: true }],
    ['b', { name: filename, filename, cached: true }],
    ['c', { name: filename, filename, held: true }],
  ])
  // The equivalent TorBox holds comes first, and would open through its key.
  const answer = await site({
    ...stepped,
    context: { device: 'tv', network: 'unknown' },
    capabilities: {
      video: ['H.264'],
      nativeContainers: ['mp4'],
      extension: false,
      convertLinks: true,
      skipUnplayable: true,
    },
    observed: { [idOf('a')]: { slowDirect: true } },
  })
  expect(answer).toMatchObject({ fileId: idOf('c'), url: viaRealDebrid('c') })
})

test('a file both hold opens through the first in the order; one nobody holds is fetched by the first', async () => {
  const { box, rd, device, reorder } = await casa(useFixture(), BOTH, [
    ['a', { held: true, cached: true }],
    ['b', { name: 'Filme Dublado 720p' }],
  ])
  const nobodyHolds = { step: true, failedFiles: [idOf('a')] }
  const added = () => rd.log.filter((path) => path === 'torrents/addMagnet')
  expect(await device()).toMatchObject({ url: viaRealDebrid('a') })
  expect(await device(nobodyHolds)).toMatchObject({ url: viaRealDebrid('b') })
  expect(added()).toHaveLength(1)
  expect(box.fetched).toEqual([])
  await reorder('torbox', 'real-debrid')
  expect(await device()).toMatchObject({ url: viaTorBox('a') })
})

test('TorBox, first in the order, fetches what nobody holds, and only once nothing else plays', async () => {
  const { box, rd, device } = await casa(
    useFixture(),
    ['torbox', 'real-debrid'],
    [
      ['a', {}],
      ['b', { name: 'Filme Dublado 720p', held: true }],
    ],
  )
  // A worse file that Real-Debrid holds plays now.
  expect(await device()).toMatchObject({ url: viaRealDebrid('b') })
  expect(box.fetched).toEqual([])
  expect(await device({ step: true, failedFiles: [idOf('b')] })).toMatchObject({
    status: 202,
    advance: { fileId: idOf('a'), reason: 'preparing', remaining: 0 },
  })
  expect(box.fetched).toEqual(['a'])
  expect(rd.log).not.toContain('torrents/addMagnet')
})

test('after a failure, a file TorBox would have to fetch is still fetched once the held ones fail', async () => {
  const { box, rd, device } = await casa(
    useFixture(),
    ['torbox', 'real-debrid'],
    [
      ['a', {}],
      ['b', { name: 'Filme Dublado 720p', held: true }],
      ['c', { name: 'Filme Dublado 720p', held: true }],
    ],
  )
  // Real-Debrid holds the torrent, without the film.
  rd.hooks.set('torrents/info/KEPTb', () =>
    Response.json({
      hash: hashOf('b'),
      status: 'downloaded',
      files: [{ id: 1, path: '/leia.txt', selected: 1 }],
      links: ['https://real-debrid.com/d/b1'],
    }),
  )
  const failed = [idOf('c')]
  const next = await device({ step: true, failedFiles: failed })
  expect(next).toMatchObject({ advance: { fileId: idOf('b') } })
  expect(box.fetched).toEqual([])
  failed.push(idOf('b'))
  expect(await device({ step: true, failedFiles: failed })).toMatchObject({
    advance: { fileId: idOf('a'), reason: 'preparing' },
  })
  expect(box.fetched).toEqual(['a'])
})

test('beside the peers of the device, the key that holds a file opens it, and TorBox fetches none (#3245)', async () => {
  const { box, device } = await casa(
    useFixture(),
    ['torbox', 'real-debrid'],
    [
      ['a', {}],
      ['b', { held: true }],
    ],
  )
  const beside = (letter: string) =>
    device({
      ...stepped,
      torrents: true,
      readyDebrid: true,
      manual: true,
      from: 0,
      expectedFile: idOf(letter),
    })
  expect(await beside('b')).toMatchObject({ url: viaRealDebrid('b') })
  expect(await beside('a')).toMatchObject({ status: 404, error: 'no_source' })
  expect(box.fetched).toEqual([])
})

test('when TorBox has no room to fetch, the other key fetches at once, and TorBox does not rest', async () => {
  const { box, keys, device, asking } = await casa(
    useFixture(),
    ['torbox', 'real-debrid'],
    [['a', {}]],
  )
  box.hooks.set('torrents/createtorrent', refusedBy(403, 'ACTIVE_LIMIT'))
  expect(await device()).toMatchObject({ url: viaRealDebrid('a') })
  expect((await asking(device)).keys).toContain(keys.torbox)
})

test('a file the key that fetches refuses is not fetched by one that does not hold it', async () => {
  const { box, rd, device } = await casa(useFixture(), BOTH, [
    ['a', {}],
    ['b', { name: 'Filme Dublado 720p', cached: true }],
  ])
  rd.hooks.set('torrents/addMagnet', () => rejected(451, 35))
  expect(await device()).toMatchObject({
    advance: { fileId: idOf('a'), reason: 'file_restricted' },
  })
  expect(await device()).toMatchObject({ url: viaTorBox('b') })
  expect(box.fetched).toEqual([])
})

test('a file the first key refuses opens through the other that holds it, and is not asked for again for 6 hours', async () => {
  const { rd, device } = await casa(useFixture(), BOTH, [
    ['a', { held: true, cached: true }],
    ['b', { name: 'Filme Dublado 720p', held: true }],
  ])
  rd.hooks.set('unrestrict/link', () => rejected(451, 35))
  const asked = () => rd.log.filter((path) => path === 'unrestrict/link').length
  expect(await device()).toMatchObject({ url: viaTorBox('a') })
  expect(asked()).toBe(1)
  later(6 * 60 * MINUTE - 1)
  expect(await device()).toMatchObject({ url: viaTorBox('a') })
  expect(asked()).toBe(1)
  // Only that file: the key opens the others.
  rd.hooks.clear()
  expect(await device({ step: true, failedFiles: [idOf('a')] })).toMatchObject({
    url: viaRealDebrid('b'),
  })
  later(1)
  expect(await device()).toMatchObject({ url: viaRealDebrid('a') })
})

test.each([
  ['refuses', 403, 'ITEM_NOT_ALLOWED'],
  ['no longer has cached', 404, 'DOWNLOAD_NOT_CACHED'],
])(
  'a file TorBox %s opens through Real-Debrid, before the next file',
  async (_, status, code) => {
    const { box, device } = await casa(
      useFixture(),
      ['torbox', 'real-debrid'],
      [
        ['a', { held: true, cached: true }],
        ['b', { cached: true }],
      ],
    )
    box.hooks.set('torrents/createtorrent', refusedBy(status, code))
    // One at a time, after a failure, and in one request.
    for (const body of [stepped, { step: true, failedFiles: [idOf('b')] }, {}])
      expect(await device(body)).toMatchObject({ url: viaRealDebrid('a') })
  },
)

test('a file every key that holds it refuses gives way to the next', async () => {
  const { rd, box, device } = await casa(useFixture(), BOTH, [
    ['a', { held: true, cached: true }],
    ['b', { cached: true }],
  ])
  rd.hooks.set('unrestrict/link', () => rejected(451, 35))
  box.hooks.set('torrents/createtorrent', refusedBy(403, 'ITEM_NOT_ALLOWED'))
  for (let i = 0; i < 2; i++)
    expect(await device()).toMatchObject({
      status: 202,
      advance: { fileId: idOf('a'), reason: 'file_restricted' },
    })
  box.hooks.clear()
  expect(await device({ step: true, failedFiles: [idOf('a')] })).toMatchObject({
    url: viaTorBox('b'),
  })
})

const unreachable = () => {
  throw new TypeError('SECRET fetch failed')
}
test.each([
  ['asked for fewer requests', () => rejected(429, 34), MINUTE],
  ['refused', () => rejected(401, 8), 15 * MINUTE],
  ['without premium', () => rejected(403, 20), 15 * MINUTE],
  ['of a service that is down', () => rejected(503, 25), MINUTE],
  ['of a service nobody reaches', unreachable, MINUTE],
])(
  'a key %s gives way to the other without waiting, and rests',
  async (_, fails, rest) => {
    const { rd, keys, device, asking } = await casa(useFixture(), BOTH, [
      ['a', { cached: true }],
      ['b', { held: true, cached: true, name: 'Filme Dublado 720p' }],
    ])
    const both = [keys['real-debrid'], keys.torbox]
    // Wherever in the play it fails.
    for (const path of ['torrents', 'unrestrict/link']) {
      rd.hooks.set(path, fails)
      const body = {
        step: true,
        failedFiles: path === 'torrents' ? [] : [idOf('a')],
      }
      const url = viaTorBox(path === 'torrents' ? 'a' : 'b')
      const first = await asking(() => device(body))
      expect(first).toMatchObject({ answer: { url }, keys: both })
      later(rest - 1)
      const second = await asking(() => device(body))
      expect(second).toMatchObject({ answer: { url }, keys: [keys.torbox] })
      later(1)
      rd.hooks.clear()
      expect((await asking(device)).keys).toEqual(both)
    }
    expect(rd.waits).toEqual([])
  },
)

test('TorBox gives way the same way, for as long as it asks', async () => {
  const { box, rd, keys, device, asking } = await casa(
    useFixture(),
    ['torbox', 'real-debrid'],
    [['a', { held: true, cached: true }]],
  )
  box.hooks.set(
    'torrents/createtorrent',
    refusedBy(429, 'RATE_LIMIT_EXCEEDED', { 'retry-after': '90' }),
  )
  expect(await device()).toMatchObject({ url: viaRealDebrid('a') })
  expect(rd.waits).toEqual([])
  box.hooks.clear()
  later(1.5 * MINUTE - 1)
  expect((await asking(device)).keys).toEqual([keys['real-debrid']])
  later(1)
  expect(await device()).toMatchObject({ url: viaTorBox('a') })
})

test('the last key that works waits and asks again, as an only key does', async () => {
  const { rd, box, device } = await casa(useFixture(), BOTH, [['a', {}]])
  let limited = 0
  rd.hooks.set('torrents/addMagnet', () =>
    limited++ < 2 ? rejected(429, 34) : undefined,
  )
  box.hooks.set('torrents/checkcached', refusedBy(401, 'BAD_TOKEN'))
  expect(await device()).toMatchObject({ url: viaRealDebrid('a') })
  expect(rd.waits).toEqual([1000, 2000])
})

test('a key slow to say what it holds does not hold back a file the other has', async () => {
  const wait = setTimeout
  const { rd, device, reorder } = await casa(useFixture(), BOTH, [
    ['a', { cached: true, name: 'Filme 1080p Dublado' }],
    ['b', { name: 'Filme 2160p Dublado', held: true }],
  ])
  const quick = setTimeout
  let graces = 0
  vi.stubGlobal('setTimeout', (then: () => void, ms?: number) => {
    if (ms !== 1500) return quick(then, ms)
    graces++
    return wait(then, 0)
  })
  // Real-Debrid, first in the order, may still hold it, or a better one.
  const release = rd.hold('torrents')
  expect(await device()).toMatchObject({ url: viaTorBox('a') })
  expect(graces).toBe(1)
  // Nothing it says can change which file opens, or through which key.
  await reorder('torbox', 'real-debrid')
  const only = { maxResolution: 1080 }
  expect(await device({ ...stepped, ...only })).toMatchObject({
    url: viaTorBox('a'),
  })
  expect(graces).toBe(1)
  // One that has nothing to open waits for it.
  const waiting = device({ step: true, failedFiles: [idOf('a')] })
  release()
  expect(await waiting).toMatchObject({ url: viaRealDebrid('b') })
})

test('the Chave do Finder comes in only when every key of the Casa is failing', async () => {
  const { rd, box, keys, lend, device, asking } = await casa(
    useFixture(),
    BOTH,
    [['a', { cached: true }]],
  )
  const lent = await lend()
  const [own, other] = [keys['real-debrid'], keys.torbox]
  const plays = () => asking(device)
  rd.byKey.set(own, () => rejected(401, 8))
  expect(await plays()).toMatchObject({
    answer: { url: viaTorBox('a') },
    keys: [own, other],
  })
  // The other one only waits its turn.
  box.hooks.set('torrents/checkcached', refusedBy(429, 'RATE_LIMIT_EXCEEDED'))
  const limited = await plays()
  expect(limited.answer.status).toBe(502)
  expect(limited.keys).not.toContain(lent)
  // It fails too.
  later(MINUTE)
  box.hooks.set('torrents/checkcached', refusedBy(503, 'DATABASE_ERROR'))
  expect(await plays()).toMatchObject({
    answer: { url: viaRealDebrid('a') },
    keys: [lent, other],
  })
  expect((await plays()).keys).toEqual([lent])
  // One of them works again.
  later(MINUTE)
  box.hooks.clear()
  expect(await plays()).toMatchObject({
    answer: { url: viaTorBox('a') },
    keys: [other],
  })
})

test('when every key fails, the answer is what the first in the order met', async () => {
  const { rd, box, device, reorder } = await casa(useFixture(), BOTH, [
    ['a', { cached: true }],
  ])
  rd.hooks.set('torrents', () => rejected(401, 8))
  box.hooks.set('torrents/checkcached', refusedBy(503, 'DATABASE_ERROR'))
  expect(await device()).toMatchObject({ status: 502, error: 'invalid_key' })
  await reorder('torbox', 'real-debrid')
  expect(await device()).toMatchObject({
    status: 502,
    error: 'provider_unavailable',
  })
})

test("the device's own peers play the better file, unless one of the keys holds it", async () => {
  const files = (cached: boolean): [string, File][] => [
    ['a', { name: 'Filme Dublado 1080p', cached }],
    ['b', { name: 'Filme Dublado 720p', held: true }],
  ]
  const peers = { ...stepped, torrents: true }
  const apart = await casa(useFixture(), BOTH, files(false))
  expect(await apart.device(peers)).toMatchObject({
    torrent: { infoHash: hashOf('a') },
  })
  const holding = await casa(useFixture(), BOTH, files(true))
  expect(await holding.device(peers)).toMatchObject({ url: viaTorBox('a') })
})

const media = {
  modelUrl:
    'https://1.stream.real-debrid.com/t/X/{audio}/{subtitles}/{audioCodec}/{quality}.{format}',
  duration: 60,
  details: { audio: { eng1: { lang_iso: 'eng', codec: 'aac', channels: 2 } } },
}
/** A page that opens no MKV by itself, and plays the converted version. */
const page = {
  capabilities: { video: ['H.264'], audio: [], convertLinks: true },
}

test('on the website, a file both hold opens through the one whose link the page plays, and its conversion goes to that key', async () => {
  const { rd, box, engine, site } = await casa(
    useFixture(),
    ['torbox', 'real-debrid'],
    [
      ['a', { held: true, cached: true }],
      [
        'b',
        { cached: true, name: 'Filme Dublado 720p', filename: 'b.720p.mp4' },
      ],
    ],
  )
  const played = await site({ ...stepped, ...page })
  expect(played).toMatchObject({ url: viaRealDebrid('a') })
  const { download, debridRef } = played
  rd.hooks.set(`streaming/mediaInfos/${download}`, () => Response.json(media))
  const converts = (ref?: string) =>
    site({ download, debridRef: ref }, 'conversao')
  // An older page names no key.
  for (const ref of [debridRef, undefined])
    expect(await converts(ref)).toMatchObject({
      status: 200,
      url: media.modelUrl,
    })
  // TorBox opens what the browser plays by itself, and converts nothing.
  const other = await site({ step: true, failedFiles: [idOf('a')], ...page })
  expect(other).toMatchObject({ url: viaTorBox('b') })
  expect(other.debridRef).not.toBe(debridRef)
  expect(await converts(other.debridRef)).toMatchObject({ status: 404 })
  box.log.length = 0
  await engine.run(
    removeHouseholdDebrid({ household: tvCasa, service: 'real-debrid' }),
    { owner: 'bruno' },
  )
  expect(await converts(debridRef)).toEqual({ status: 403 })
})

test('resuming a film and changing its source work when the key that opened it fails', async () => {
  const { rd, device } = await casa(useFixture(), BOTH, [
    ['a', { held: true, cached: true }],
    ['b', { held: true, cached: true }],
  ])
  const resumes = { ...stepped, preferredFile: idOf('b') }
  const changes = { manual: true, expectedFile: idOf('b'), next: 1 }
  for (const body of [resumes, changes])
    expect(await device(body)).toMatchObject({ url: viaRealDebrid('b') })
  rd.hooks.set('torrents', () => rejected(503, 25))
  forgetKeptLists()
  for (const body of [resumes, changes])
    expect(await device(body)).toMatchObject({ url: viaTorBox('b') })
})

test('a key taken out while it opens the file hands out nothing', async () => {
  const { box, engine, device } = await casa(useFixture(), BOTH, [
    ['a', { cached: true }],
  ])
  const { promise, resolve } = Promise.withResolvers<void>()
  box.hooks.set('torrents/requestdl', () => {
    void engine
      .run(removeHouseholdDebrid({ household: tvCasa, service: 'torbox' }), {
        owner: 'bruno',
      })
      .then(() => resolve())
    return undefined
  })
  const answer = device()
  await promise
  expect((await answer).status).toBe(403)
})

// The Conferência do arquivo through all the keys (#3456).

/** What a page without the Motor and the Extension says of its browser. */
const website = {
  audio: 'de',
  capabilities: {
    nativeContainers: ['mkv'],
    extension: false,
    video: ['H.264'],
    audio: [],
  },
}
type Casa = Awaited<ReturnType<typeof casa>>
const checks = ({ site }: Casa) => site(website, 'conferir')
/** Once both accounts have only `kept` entries, and no file is read. */
const cleaned = async ({ rd, box }: Casa, kept = 0) => {
  await rd.readsOver()
  await vi.waitFor(() =>
    expect([
      rd.torrents.size + box.torrents.size + box.nzbs.size,
      rd.downloads.size,
    ]).toEqual([kept, 0]),
  )
}
const german = { language: 'ger' }
const english = { language: 'eng' }

test('the check learns a file from its TorBox link, asks only for cached ones, and what it learned ranks the file for any key', async () => {
  const one = await casa(
    useFixture(),
    ['torbox'],
    [
      ['a', german],
      ['b', { ...english, cached: true }],
      ['c', { ...german, cached: true }],
    ],
  )
  expect(await checks(one)).toEqual({ status: 200, fileId: idOf('c') })
  expect(one.rd.reads.sort()).toEqual(['b', 'c'])
  await cleaned(one)
  expect(one.box.fetched).toEqual([])

  // The Casa changes to Real-Debrid, which ranks by what TorBox showed.
  await saveDebrid(one.engine, 'real-debrid', one.keys['real-debrid'])
  await one.engine.run(
    removeHouseholdDebrid({ household: tvCasa, service: 'torbox' }),
    { owner: 'bruno' },
  )
  expect(await one.site({ ...stepped, ...website })).toMatchObject({
    url: viaRealDebrid('c'),
    selfSufficient: true,
  })
})

test('with the Extensão, only the files TorBox opens are checked, and lead when they play by themselves', async () => {
  const both = await casa(useFixture(), BOTH, [
    ['a', { ...german, held: true }],
    ['b', { ...english, name: 'Filme 1080p German', cached: true }],
    ['c', { ...german, cached: true }],
  ])
  const extension = {
    ...website,
    capabilities: {
      ...website.capabilities,
      extension: true,
      repackage: ['mkv'],
      convertLinks: true,
    },
  }
  expect(await both.site(extension, 'conferir')).toEqual({
    status: 200,
    fileId: idOf('c'),
  })
  expect(both.rd.log).not.toContain('unrestrict/link')
  await cleaned(both, 1)
  expect(await both.site({ ...stepped, ...extension })).toMatchObject({
    url: viaTorBox('c'),
    selfSufficient: true,
  })
  // Without the Extensão, the check learns the file of Real-Debrid.
  const failedFiles = [idOf('c'), idOf('b')]
  expect(await both.site({ ...website, failedFiles }, 'conferir')).toEqual({
    status: 200,
    fileId: idOf('a'),
  })
  await cleaned(both, 2)
  // With it, the page reads that one itself: nothing is said of it.
  const read = await both.site({ step: true, ...extension, failedFiles })
  expect(read).toMatchObject({ url: viaRealDebrid('a') })
  expect(read).not.toHaveProperty('selfSufficient')
})

test('one check looks at no more than 5 files through all the keys', async () => {
  const both = await casa(useFixture(), BOTH, [
    ...['a', 'b', 'c', 'd'].map((l): [string, File] => [
      l,
      { ...english, held: true },
    ]),
    ...['e', 'f', '1', '2'].map((l): [string, File] => [
      l,
      { ...english, cached: true },
    ]),
  ])
  expect(await checks(both)).toEqual({ status: 200 })
  expect(both.rd.reads).toHaveLength(5)
  // Through both of them.
  expect(both.box.log).toContain('torrents/requestdl')
  expect(both.rd.log).toContain('unrestrict/link')
  await cleaned(both, 4)
  expect(both.box.torrents.size).toBe(0)
})

test("the Chave do Finder goes on with what the Casa's key left of the 5 files", async () => {
  const one = await casa(
    useFixture(),
    ['torbox'],
    ['a', 'b', 'c', 'd', 'e', 'f', '1'].map((l): [string, File] => [
      l,
      { ...english, cached: true },
    ]),
  )
  const lent = await one.lend()
  let links = 0
  one.box.hooks.set('torrents/requestdl', () =>
    ++links > 3 ? refusedBy(403, 'BAD_TOKEN')() : undefined,
  )
  expect(await checks(one)).toMatchObject({ status: 200 })
  expect([...one.rd.keys]).toEqual([lent])
  expect(one.rd.reads).toHaveLength(5)
  await cleaned(one)
})

test('the 20 seconds are of the whole check, and no other key gets more', async () => {
  const one = await casa(
    useFixture(),
    ['torbox'],
    [['a', { ...german, cached: true }]],
  )
  await one.lend()
  const end = new AbortController()
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  let clocks = 0
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    if (ms !== 20_000) return timeout(ms)
    clocks++
    return end.signal
  })
  const slow = one.rd.gate()
  one.box.hooks.set('torrents/requestdl', async () => {
    await slow.promise
    return refusedBy(403, 'BAD_TOKEN')()
  })
  const checking = checks(one)
  await vi.waitFor(() => expect(one.box.log).toContain('torrents/requestdl'))
  end.abort(new DOMException('', 'TimeoutError'))
  expect(await checking).toEqual({ status: 200 })
  expect(clocks).toBe(1)
  expect(one.rd.log).toEqual([])
  slow.release()
  await cleaned(one)
})

test('a check through one key goes on while a play opens through another, and waits on the one it uses', async () => {
  const both = await casa(useFixture(), BOTH, [
    ['a', { ...german, held: true }],
    ['b', { ...german, cached: true }],
  ])
  const open = both.rd.hold('unrestrict/link')
  const playing = both.device()
  await both.rd.when(() => both.rd.log.includes('unrestrict/link'))
  // TorBox is free: the check finds its file there.
  expect(await checks(both)).toEqual({ status: 200, fileId: idOf('b') })
  expect(both.rd.reads).toEqual(['b'])
  expect(both.rd.log.filter((path) => path !== 'torrents')).toEqual([
    'torrents/info/KEPTa',
    'unrestrict/link',
  ])
  open()
  expect(await playing).toMatchObject({ url: viaRealDebrid('a') })
})

test('a check through TorBox waits for the play that uses it', async () => {
  const both = await casa(useFixture(), BOTH, [
    ['a', { ...german, cached: true }],
  ])
  const play = both.rd.gate()
  both.box.hooks.set('torrents/requestdl', () => play.promise)
  const playing = both.device()
  await vi.waitFor(() => expect(both.box.log).toContain('torrents/requestdl'))
  const before = both.box.log.length
  const checking = checks(both)
  await vi.waitFor(() => expect(both.rd.log).toContain('downloads'))
  expect(both.box.log.slice(before)).toEqual(['torrents/checkcached'])
  both.box.log.push('the play has its link')
  play.release()
  expect(await playing).toMatchObject({ url: viaTorBox('a') })
  expect(await checking).toEqual({ status: 200, fileId: idOf('a') })
  expect(both.box.log[before + 1]).toBe('the play has its link')
  // The entry the play opened is the Casa's.
  await cleaned(both, 1)
})

test('what TorBox had stays, listed or not, and what a crash left there is removed later', async () => {
  const folder = tempFolder('several-keys')
  vi.stubEnv('FILMES_CHECK_ENTRIES', join(folder, 'check-entries.sqlite'))
  onTestFinished(() => {
    closeCheckEntries()
    vi.unstubAllEnvs()
  })
  const one = await casa(
    useFixture(),
    ['torbox'],
    [
      ['a', { ...english, cached: true }],
      ['b', { ...english, cached: true }],
      ['c', { ...english, cached: true }],
    ],
  )
  one.box.torrents.set(7, 'a')
  // She adds `b` after the list was read.
  let adds = 0
  one.box.hooks.set('torrents/createtorrent', () => {
    if (++adds > 1) return undefined
    one.box.torrents.set(8, 'b')
    return refusedBy(400, 'DUPLICATE_ITEM')()
  })
  one.box.hooks.set('torrents/controltorrent', refusedBy(503, 'DATABASE_ERROR'))
  await checks(one)
  await vi.waitFor(() =>
    expect(logged).toContainEqual(expect.stringContaining('entry left')),
  )
  expect([...one.box.torrents.values()]).toEqual(['a', 'b', 'c'])
  closeCheckEntries()
  one.box.hooks.clear()
  await checks(one)
  await vi.waitFor(() => expect([...one.box.torrents.keys()]).toEqual([7, 8]))
})

test('a list of TorBox that is not all there adds nothing', async () => {
  const one = await casa(
    useFixture(),
    ['torbox'],
    [['a', { ...german, cached: true }]],
  )
  one.box.hooks.set('torrents/mylist', () =>
    Response.json({
      success: true,
      data: Array.from({ length: 1000 }, (_, id) => ({
        id: id + 100,
        hash: hashOf('9'),
      })),
    }),
  )
  expect(await checks(one)).toEqual({ status: 200 })
  expect(one.box.log).not.toContain('torrents/createtorrent')
  expect(logged).toContain('track check: account not listed in full: torbox')
})

test.each([
  ['fails as a whole', () => refusedBy(403, 'BAD_TOKEN')()],
  ['refuses the file', () => refusedBy(400, 'ITEM_NOT_ALLOWED')()],
])(
  'when TorBox %s, the check goes on through the other key',
  async (_, refusal) => {
    const both = await casa(
      useFixture(),
      ['torbox', 'real-debrid'],
      [['a', { ...german, cached: true }]],
    )
    both.box.hooks.set('torrents/requestdl', refusal)
    expect(await checks(both)).toEqual({ status: 200, fileId: idOf('a') })
    await cleaned(both)
  },
)

// The same of the NZBs, through the Usenet of TorBox (#3604).

const cachedNzb = { usenet: true, cached: true } as const

test('the check looks at the cached NZBs beside the torrents, and what it learned ranks them for any key', async () => {
  const one = await casa(
    useFixture(),
    ['torbox'],
    [
      ['a', { ...german, usenet: true }],
      ['b', { ...english, cached: true }],
      ['c', { ...german, ...cachedNzb, unplaced: true }],
    ],
  )
  // A torrent of hers with the number the new NZB gets, and an NZB of hers.
  one.box.torrents.set(8, '9')
  one.box.nzbs.set(7, '9')
  expect(await checks(one)).toEqual({ status: 200, fileId: nzb('c') })
  expect(one.rd.reads.sort()).toEqual(['b', 'c'])
  await cleaned(one, 2)
  expect([...one.box.torrents.keys()]).toEqual([8])
  expect([...one.box.nzbs.keys()]).toEqual([7])
  expect(one.box.fetched).toEqual([])

  // The Casa goes on with the Chave do Finder, another account.
  const lent = await one.lend('torbox')
  await one.engine.run(
    removeHouseholdDebrid({ household: tvCasa, service: 'torbox' }),
    { owner: 'bruno' },
  )
  const { answer, keys } = await one.asking(() =>
    one.site({ ...stepped, ...website }),
  )
  expect(answer).toMatchObject({ url: viaTorBox('c'), selfSufficient: true })
  expect(keys).toEqual([lent])
})

test('an NZB with no file named is learned only when it has one video', async () => {
  const one = await casa(
    useFixture(),
    ['torbox'],
    [
      [
        'a',
        {
          ...german,
          ...cachedNzb,
          unplaced: true,
          files: { 0: 'a.1080p.mkv', 1: 'another-episode.mkv' },
        },
      ],
    ],
  )
  // Its id would stand for both of them.
  expect(await checks(one)).toEqual({ status: 200 })
  expect(one.rd.reads).toEqual([])
  await cleaned(one)
})

test('no NZB goes to Real-Debrid, cached at TorBox or not', async () => {
  const both = await casa(useFixture(), BOTH, [
    ['a', { ...german, usenet: true }],
    ['b', { ...german, ...cachedNzb }],
  ])
  both.box.hooks.set(
    'usenet/createusenetdownload',
    refusedBy(403, 'ITEM_NOT_ALLOWED'),
  )
  expect(await checks(both)).toEqual({ status: 200 })
  expect(both.rd.log.filter((path) => path.includes('addMagnet'))).toEqual([])
  await cleaned(both)
})

test('the 5 files of a check are of torrents and NZBs together', async () => {
  const one = await casa(
    useFixture(),
    ['torbox'],
    ['a', 'b', 'c', 'd', 'e', 'f', '1', '2'].map((l, i): [string, File] => [
      l,
      { ...english, cached: true, ...(i % 2 && cachedNzb) },
    ]),
  )
  expect(await checks(one)).toEqual({ status: 200 })
  expect(one.rd.reads.sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
  await cleaned(one)
})

test('after the 20 seconds, an NZB still being added is removed', async () => {
  const one = await casa(
    useFixture(),
    ['torbox'],
    [['a', { ...german, ...cachedNzb }]],
  )
  const end = new AbortController()
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 20_000 ? end.signal : timeout(ms),
  )
  const slow = one.rd.gate()
  one.box.hooks.set('usenet/createusenetdownload', async () => {
    await slow.promise
  })
  const checking = checks(one)
  await vi.waitFor(() =>
    expect(one.box.log).toContain('usenet/createusenetdownload'),
  )
  end.abort(new DOMException('', 'TimeoutError'))
  expect(await checking).toEqual({ status: 200 })
  slow.release()
  await vi.waitFor(() =>
    expect(one.box.log).toContain('usenet/controlusenetdownload'),
  )
  await cleaned(one)
  expect(one.rd.reads).toEqual([])
})

test('a check of an NZB waits for the play that uses the account', async () => {
  const one = await casa(
    useFixture(),
    ['torbox'],
    [['a', { ...german, ...cachedNzb }]],
  )
  const play = one.rd.gate()
  one.box.hooks.set('usenet/requestdl', () => play.promise)
  const playing = one.device()
  await vi.waitFor(() => expect(one.box.log).toContain('usenet/requestdl'))
  const before = one.box.log.length
  const checking = checks(one)
  await vi.waitFor(() =>
    expect(one.box.log.slice(before)).toEqual(['usenet/checkcached']),
  )
  await new Promise((resolve) => setImmediate(resolve))
  expect(one.box.log.slice(before)).toEqual(['usenet/checkcached'])
  one.box.log.push('the play has its link')
  play.release()
  expect(await playing).toMatchObject({ url: viaTorBox('a') })
  expect(await checking).toEqual({ status: 200, fileId: nzb('a') })
  expect(one.box.log[before + 1]).toBe('the play has its link')
  // The entry the play opened is the Casa's.
  await cleaned(one, 1)
})

test('the NZBs TorBox had stay, listed or not, and the one a crash left is removed later', async () => {
  const folder = tempFolder('several-keys')
  vi.stubEnv('FILMES_CHECK_ENTRIES', join(folder, 'check-entries.sqlite'))
  onTestFinished(() => {
    closeCheckEntries()
    vi.unstubAllEnvs()
  })
  const one = await casa(
    useFixture(),
    ['torbox'],
    ['a', 'b', 'c'].map((l): [string, File] => [
      l,
      { ...english, ...cachedNzb },
    ]),
  )
  one.box.nzbs.set(7, 'a')
  // A torrent of hers with the number of the one left behind.
  one.box.torrents.set(9, '9')
  // She adds `b` after the list was read.
  let adds = 0
  one.box.hooks.set('usenet/createusenetdownload', () => {
    if (++adds > 1) return undefined
    one.box.nzbs.set(8, 'b')
    return refusedBy(400, 'DUPLICATE_ITEM')()
  })
  one.box.hooks.set(
    'usenet/controlusenetdownload',
    refusedBy(503, 'DATABASE_ERROR'),
  )
  await checks(one)
  await vi.waitFor(() =>
    expect(logged).toContainEqual(expect.stringContaining('entry left')),
  )
  expect([...one.box.nzbs.values()]).toEqual(['a', 'b', 'c'])
  closeCheckEntries()
  one.box.hooks.clear()
  await checks(one)
  await vi.waitFor(() => expect([...one.box.nzbs.keys()]).toEqual([7, 8]))
  expect([...one.box.torrents.keys()]).toEqual([9])
})

test('a list of its Usenet that is not all there adds nothing, and is not asked for without an NZB to look at', async () => {
  const files: [string, File][] = [['a', { ...german, ...cachedNzb }]]
  const one = await casa(useFixture(), ['torbox'], files)
  one.box.hooks.set('usenet/mylist', () =>
    Response.json({
      success: true,
      data: Array.from({ length: 1000 }, (_, id) => ({
        id: id + 100,
        hash: nzbHashOf('9'),
      })),
    }),
  )
  expect(await checks(one)).toEqual({ status: 200 })
  expect(one.box.log).not.toContain('usenet/createusenetdownload')
  expect(logged).toContain('track check: account not listed in full: torbox')

  const other = await casa(
    useFixture(),
    ['torbox'],
    [['b', { ...german, cached: true }]],
  )
  expect(await checks(other)).toEqual({ status: 200, fileId: idOf('b') })
  expect(other.box.log).not.toContain('usenet/mylist')
  await cleaned(other)
})

test('a plan found without Usenet during the check leaves its torrents to be looked at', async () => {
  const one = await casa(
    useFixture(),
    ['torbox'],
    [
      ['a', { ...german, ...cachedNzb }],
      ['b', { ...german, cached: true }],
    ],
  )
  one.box.hooks.set('usenet/mylist', refusedBy(403, 'PLAN_RESTRICTED_FEATURE'))
  expect(await checks(one)).toEqual({ status: 200, fileId: idOf('b') })
  expect(one.box.log).not.toContain('usenet/createusenetdownload')
  await cleaned(one)
})

test('a check of torrents and NZBs through a Chave do Finder of TorBox counts once in Operações', async () => {
  const one = await casa(
    useFixture(),
    [],
    [
      ['a', { ...english, ...cachedNzb }],
      ['b', { ...english, cached: true }],
    ],
  )
  const lent = await one.lend('torbox')
  expect(await checks(one)).toEqual({ status: 200 })
  expect(one.rd.reads.sort()).toEqual(['a', 'b'])
  expect([...one.box.keys]).toEqual([lent])
  const today = [{ day: '2026-11-20', opens: 0, checks: 1 }]
  expect(await one.opens()).toEqual(today)
  await cleaned(one)
  // What there is to know of both is known.
  await checks(one)
  expect(await one.opens()).toEqual(today)

  const nzbAlone = await casa(
    useFixture(),
    [],
    [['c', { ...english, ...cachedNzb }]],
  )
  await nzbAlone.lend('torbox')
  await checks(nzbAlone)
  expect(await nzbAlone.opens()).toEqual(today)
  await cleaned(nzbAlone)
})

async function expectHeader(fileId: string, codec: string) {
  await vi.waitFor(() =>
    expect(knownTracks([fileId]).get(fileId)).toMatchObject({
      source: 'header',
      video: { codec },
    }),
  )
}

test('a failed first file leaves no automatic request for a file with no playable route', async () => {
  const { site, device, box } = await casa(
    useFixture(),
    ['torbox'],
    [
      ['a', { cached: true, filename: 'a.1080p.x264.mp4' }],
      [
        'b',
        {
          cached: true,
          filename: 'b.1080p.x265.mkv',
          videoCodec: 'V_MPEGH/ISO/HEVC',
        },
      ],
    ],
  )
  const failed = { step: true, failedFiles: [idOf('a')] }
  const limited = {
    ...failed,
    capabilities: { video: ['H.264'], audio: [], skipUnplayable: true },
  }
  for (const play of [site, device]) {
    expect(await play(limited)).toMatchObject({
      status: 404,
      error: 'no_source',
    })
  }
  expect(box.log).not.toContain('torrents/requestdl')
  expect(box.log).not.toContain('torrents/createtorrent')
  const manual = { ...limited, manual: true, expectedFile: idOf('b') }
  expect(await site(manual)).toMatchObject({ url: viaTorBox('b') })
  await expectHeader(idOf('b'), 'hevc')
  expect(await device(failed)).toMatchObject({ url: viaTorBox('b') })
  expect(
    await device({
      ...failed,
      capabilities: { video: ['HEVC'], skipUnplayable: true },
    }),
  ).toMatchObject({ url: viaTorBox('b') })
})

test('an AVC header overrides an x265 label for an HEVC-only device after manual web playback', async () => {
  const { site, device, box } = await casa(
    useFixture(),
    ['torbox'],
    [
      [
        'b',
        {
          cached: true,
          filename: 'b.1080p.x265.mkv',
          videoCodec: 'V_MPEG4/ISO/AVC',
        },
      ],
    ],
  )
  const request = {
    ...stepped,
    capabilities: { video: ['HEVC'], skipUnplayable: true },
  }
  expect(
    await site({ ...request, manual: true, expectedFile: idOf('b') }),
  ).toMatchObject({ url: viaTorBox('b') })
  await expectHeader(idOf('b'), 'h264')
  const before = box.log.length
  expect(await device(request)).toMatchObject({
    status: 404,
    error: 'no_source',
  })
  expect(box.log.slice(before)).not.toContain('torrents/requestdl')
})

test('a receiver that opens no MKV still gets its conversion, including older TV pages', async () => {
  const { site } = await casa(
    useFixture(),
    ['real-debrid'],
    [['a', { held: true, filename: 'a.1080p.x265.mkv' }]],
  )
  const capabilities = {
    video: ['H.264'],
    audio: [],
    nativeContainers: ['mp4'],
    extension: false,
  }
  const tv = {
    ...stepped,
    sources: true,
    context: { device: 'tv', network: 'unknown' },
  }
  for (const client of [
    capabilities,
    { ...capabilities, convertLinks: true, skipUnplayable: true },
  ]) {
    const answer = await site({ ...tv, capabilities: client })
    expect(answer).toMatchObject({
      url: viaRealDebrid('a'),
      sourceDetails: [{ next: 1 }],
    })
    expect(answer.download).toBeTruthy()
  }
})

test('each TV choice reports its own conversion route even when the first key cannot convert', async () => {
  const { site } = await casa(
    useFixture(),
    ['torbox', 'real-debrid'],
    [
      ['a', { cached: true, filename: 'a.1080p.x264.mp4' }],
      ['b', { held: true, filename: 'b.720p.av1.mkv', name: '720p' }],
    ],
  )
  const tv = {
    ...stepped,
    sources: true,
    context: { device: 'tv', network: 'unknown' },
    capabilities: {
      video: ['H.264', 'HEVC'],
      audio: [],
      nativeContainers: ['mp4'],
      convertLinks: true,
      skipUnplayable: true,
    },
  }
  expect(await site(tv)).toMatchObject({
    url: viaTorBox('a'),
    sourceDetails: [
      { fileId: idOf('a'), converts: false },
      { fileId: idOf('b'), converts: true },
    ],
  })
  expect(await site({ ...tv, failedFiles: [idOf('a')] })).toMatchObject({
    url: viaRealDebrid('b'),
  })
})

test('Cast prefers stereo over surround while native phone and TV keep the first playable MP4', async () => {
  const { site, device, rd } = await casa(
    useFixture(),
    ['real-debrid'],
    [
      [
        'a',
        {
          held: true,
          filename: 'a.1080p.mp4',
          name: 'Filme Dublado 1080p x264 AAC 5.1',
        },
      ],
      [
        'b',
        {
          held: true,
          filename: 'b.1080p.mp4',
          name: 'Filme Dublado 1080p x264 AAC 2.0',
        },
      ],
    ],
  )
  const capabilities = { video: ['H.264'], audio: [], skipUnplayable: true }
  const request = {
    ...stepped,
    sources: true,
    context: { device: 'tv', network: 'unknown' },
  }
  const receiver = {
    ...request,
    capabilities: {
      ...capabilities,
      cast: true,
      nativeContainers: ['mp4'],
      convertLinks: true,
    },
  }
  expect(await site(receiver)).toMatchObject({ fileId: idOf('b') })
  expect(rd.log.filter((path) => path === 'unrestrict/link')).toHaveLength(1)
  expect(await site({ ...receiver, failedFiles: [idOf('b')] })).toMatchObject({
    fileId: idOf('a'),
    download: expect.any(String),
  })
  for (const kind of ['phone', 'tv']) {
    expect(
      await device({
        ...request,
        context: { device: kind, network: 'wifi' },
        capabilities,
      }),
    ).toMatchObject({ fileId: idOf('a') })
  }
})

test('a TV browser that opens Matroska prefers the file it decodes over a conversion', async () => {
  const { site } = await casa(
    useFixture(),
    ['real-debrid'],
    [
      ['a', { held: true, name: 'Filme Dublado 1080p x265 AAC' }],
      ['b', { held: true, name: 'Filme Dublado 1080p x264 AAC' }],
    ],
  )
  const capabilities = {
    video: ['H.264'],
    audio: [],
    skipUnplayable: true,
    nativeContainers: ['mp4', 'mkv'],
    convertLinks: true,
  }
  const request = {
    ...stepped,
    context: { device: 'tv', network: 'unknown' },
    capabilities,
  }
  expect(await site(request)).toMatchObject({ fileId: idOf('b') })
  expect(
    await site({ ...request, manual: true, expectedFile: idOf('a') }),
  ).toMatchObject({ fileId: idOf('a') })
})

test('an HEVC header moves the same MP4 from TorBox to the key that converts it', async () => {
  const { site, rd, box } = await casa(
    useFixture(),
    ['torbox', 'real-debrid'],
    [
      [
        'a',
        {
          cached: true,
          held: true,
          filename: 'a.1080p.mp4',
          videoCodec: 'V_MPEGH/ISO/HEVC',
        },
      ],
      ['b', { cached: true, filename: 'b.720p.x264.mp4', name: '720p' }],
    ],
  )
  const played = await site({
    ...stepped,
    sources: true,
    context: { device: 'tv', network: 'unknown' },
    capabilities: {
      video: ['H.264'],
      audio: [],
      nativeContainers: ['mp4'],
      convertLinks: true,
      skipUnplayable: true,
    },
  })
  expect(played.url).toBe(viaRealDebrid('a'))
  expect(played.download).toBeTruthy()
  expect(played).toMatchObject({
    sourceDetails: [
      { fileId: idOf('a'), converts: true },
      { fileId: idOf('b') },
    ],
  })
  expect(box.log.filter((call) => call === 'torrents/requestdl')).toHaveLength(
    1,
  )
  expect(rd.reads).toEqual(['a'])
})

test('web recovery skips a newly proven dead end but a manual selection still opens it', async () => {
  const { site, box } = await casa(
    useFixture(),
    ['torbox'],
    [
      [
        'a',
        {
          cached: true,
          filename: 'a.1080p.mp4',
          videoCodec: 'V_MPEGH/ISO/HEVC',
        },
      ],
      ['b', { cached: true, filename: 'b.720p.x264.mp4', name: '720p' }],
    ],
  )
  const request = {
    ...stepped,
    sources: true,
    capabilities: {
      video: ['H.264'],
      audio: [],
      nativeContainers: ['mp4'],
      skipUnplayable: true,
    },
  }
  const played = await site(request)
  expect(played).toMatchObject({
    url: viaTorBox('b'),
    sourceDetails: [
      { fileId: idOf('a'), unplayable: true },
      { fileId: idOf('b') },
    ],
  })
  const recovery = { ...request, failedFiles: [idOf('b')] }
  const before = box.log.length
  expect(await site(recovery)).toMatchObject({ error: 'no_source' })
  expect(box.log.slice(before)).not.toContain('torrents/requestdl')
  expect(
    await site({ ...recovery, manual: true, expectedFile: idOf('a') }),
  ).toMatchObject({ url: viaTorBox('a') })
})
