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
import { closeCheckEntries } from '../../server/check-entries'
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
import { fakeTorBox, refusedBy, type TorBoxFile } from '../../test/torbox'
import { tvPairing, tvRequest } from './households'

// A Casa with Real-Debrid and TorBox (#3455, ADR 0020): one ranking over what
// both hold, and each file through a key that has it.

const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
/** What the players send: one file at a time. */
const stepped = { step: true, failedFiles: [] as string[] }
const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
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
    /** An admin lets the Casa use a Chave do Finder of Real-Debrid. */
    lend: async () => {
      const as = await asAdmin(fixture)
      const lent = `fake-lent-${made}`
      const saved = await engine.run(
        setPlatformKey({ service: 'real-debrid', key: lent }),
        as,
      )
      const allowed = await engine.run(
        setHouseholdPlatformKey({ household: tvCasa, enabled: true }),
        as,
      )
      expect([saved.exitCode, allowed.exitCode]).toEqual([0, 0])
      return lent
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
    ['a', { name: 'Filme 720p', held: true }],
    ['b', { name: 'Filme 1080p', cached: true }],
  ])
  expect(await device()).toMatchObject({
    fileId: idOf('b'),
    url: viaTorBox('b'),
  })
  expect(rd.log).toEqual(['torrents'])
})

test('a file both hold opens through the first in the order; one nobody holds is fetched by the first', async () => {
  const { box, rd, device, reorder } = await casa(useFixture(), BOTH, [
    ['a', { held: true, cached: true }],
    ['b', { name: 'Filme 720p' }],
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
      ['b', { name: 'Filme 720p', held: true }],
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
      ['b', { name: 'Filme 720p', held: true }],
      ['c', { name: 'Filme 720p', held: true }],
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
    ['b', { name: 'Filme 720p', cached: true }],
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
    ['b', { name: 'Filme 720p', held: true }],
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
      ['b', { held: true, cached: true, name: 'Filme 720p' }],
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
    ['a', { name: 'Filme 1080p', cached }],
    ['b', { name: 'Filme 720p', held: true }],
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
      ['b', { cached: true, name: 'Filme 720p', filename: 'b.720p.mp4' }],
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
