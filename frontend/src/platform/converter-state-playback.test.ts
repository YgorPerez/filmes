import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { forgetConverterState } from '../../server/converter-state'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetKeptLists } from '../../server/kept-list'
import { forgetKeyFailures } from '../../server/key-rests'
import { forgetOutsideFailures } from '../../server/outside-failure'
import {
  pairedDevice,
  saveDebrid,
  tvCasa,
  tvOrigin,
  tvOwner,
} from '../../test/finder'
import { realDebrid } from '../../test/real-debrid'
import { tvPairing, tvRequest } from './households'

// The server knows whether Real-Debrid's converter works, for every Casa, and
// ranks the files of a play by it (#4917).

const SECOND = 1000
const MINUTE = 60 * SECOND
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

let logged: string[]
beforeEach(() => {
  logged = []
  forgetKeyFailures()
  forgetConverterState()
  forgetOutsideFailures()
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 20, 12) })
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  onTestFinished(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    closeFileTracks()
    const leaked = /fake-|https?:|\.example|OLDFILM|Antigo|bruno/
    if (logged.some((line) => leaked.test(line)))
      throw new Error('a key, an address, a file or a name in the log')
  })
})

const page = {
  browser: true,
  independent: true,
  audio: 'de',
  capabilities: {
    video: ['H.264'],
    audio: [],
    nativeContainers: ['mkv', 'mp4'],
    convertLinks: true,
    extension: false,
  } as object,
}

/** The 4K file only the converter opens, and the 1080p the browser does. */
const UHD = 'uhd'
const PLAIN = 'plain'

/** Bruno's Casa, whose account has two older films to ask the converter for. */
async function casa(fixture: Fixture) {
  const { engine, deviceToken } = await pairedDevice(fixture)
  await saveDebrid(engine, 'real-debrid', 'fake-own-key')
  const rd = realDebrid([
    [
      'a',
      {
        name: 'Filme 🇩🇪 x265 DTS',
        quality: '2160p',
        videoCodec: 'V_MPEGH/ISO/HEVC',
      },
    ],
    ['b', { name: 'Filme 🇩🇪 x264 AAC', quality: '1080p' }],
  ])
  rd.films = ['Antigo.1.mkv', 'Antigo.2.mkv']
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  const ask = async (action: string, body: object, token?: string) => {
    const reply = await tvRequest(
      new Request(`${tvOrigin}/api/tv/${action}`, {
        method: 'POST',
        headers: token
          ? { authorization: 'Bearer ' + token }
          : { origin: tvOrigin },
        body: JSON.stringify({
          household: tvCasa,
          film: 'tt9000102',
          attendees: ['bruno'],
          ...body,
        }),
      }),
      action,
      engine,
      tvPairing(),
      tvOrigin,
      token ? undefined : tvOwner,
    )
    return {
      status: reply.status,
      ...((await reply.json()) as {
        url?: string
        download?: string
        debridRef?: string
        converterDown?: boolean
        sourceDetails?: { resolution: number; next: number; fileId: string }[]
      }),
    }
  }
  const play = (body: object = {}, token?: string) => {
    // Nothing an earlier play left in the account leads this one.
    rd.torrents.clear()
    forgetKeptLists()
    return ask(
      'resolver',
      { ...page, step: true, failedFiles: [], sources: true, ...body },
      token,
    )
  }
  return {
    rd,
    play,
    /** Which file a play starts from. */
    starts: async (body?: object, token?: string) => {
      const { url } = await play(body, token)
      return url?.includes('/a') ? UHD : PLAIN
    },
    /** The page says how a conversion ended. */
    says: (gave: unknown) => ask('conversao', { download: 'DOWNLOAD1', gave }),
    deviceToken,
  }
}

const down = () => new Response(null, { status: 503 })

test('up, the best picture leads, and one check of 3 requests is worth 5 minutes for every play', async () => {
  const { rd, starts } = await casa(useFixture())
  expect(await starts()).toBe(UHD)
  expect(rd.pieces).toEqual(['OLDFILM0'])
  expect(
    rd.log.filter((path) => /^(?:downloads|streaming)/.test(path)),
  ).toEqual(['downloads', 'streaming/mediaInfos/OLDFILM0'])
  later(5 * MINUTE - 1)
  expect(await starts()).toBe(UHD)
  expect(rd.pieces).toHaveLength(1)
  later(1)
  await starts()
  expect(rd.pieces).toHaveLength(2)
  expect(logged.filter((line) => line.includes('converter'))).toEqual([])
})

test('down, the file the browser opens leads for 1 minute, the other stays in the list, and the log says why', async () => {
  const { rd, play, starts } = await casa(useFixture())
  rd.converter = down
  const found = await play()
  expect(found.url).toContain('/b')
  expect(found.converterDown).toBe(true)
  expect(found.sourceDetails?.map(({ resolution }) => resolution)).toEqual([
    1080, 2160,
  ])
  expect(rd.pieces).toEqual(['OLDFILM0', 'OLDFILM1'])
  expect(logged).toContain('outside: real-debrid converter check: status 503')
  later(MINUTE - 1)
  expect(await starts()).toBe(PLAIN)
  expect(rd.pieces).toHaveLength(2)
  rd.converter = undefined
  later(1)
  expect(await starts()).toBe(UHD)
})

test('down, a file and a quality picked by hand are obeyed', async () => {
  const { rd, play, starts } = await casa(useFixture())
  rd.converter = down
  const { sourceDetails = [] } = await play()
  const uhd = sourceDetails.find(({ resolution }) => resolution === 2160)!
  expect(
    await starts({
      manual: true,
      from: uhd.next - 1,
      expectedFile: uhd.fileId,
    }),
  ).toBe(UHD)
  expect(await starts({ exactQuality: 2160 })).toBe(UHD)
})

test('a play waits 2 s at most for a silent converter, plays at once share the check, and the next one has its answer', async () => {
  const { rd, starts } = await casa(useFixture())
  const { promise, release } = rd.gate()
  rd.converter = async () => {
    await promise
    return new Response('....moof')
  }
  const waits: number[] = []
  const wait = setTimeout
  vi.stubGlobal('setTimeout', (then: () => void, ms?: number) => {
    if (ms !== 2 * SECOND) return wait(then, ms)
    waits.push(ms)
    // The 2 s pass as soon as the converter was asked.
    void rd.when(() => rd.pieces.length > 0).then(then)
    return 0
  })
  expect(await Promise.all([starts(), starts()])).toEqual([PLAIN, PLAIN])
  expect(waits).toHaveLength(2)
  // Once those 2 s are over, a play that joins it waits no more.
  later(2 * SECOND)
  expect(await starts()).toBe(PLAIN)
  expect(waits).toHaveLength(2)
  expect(rd.pieces).toEqual(['OLDFILM0'])
  release()
  await vi.waitFor(async () => expect(await starts()).toBe(UHD))
  expect(rd.pieces).toEqual(['OLDFILM0'])
})

test('one file that fails, files it refuses, a refused server or a lost network are no outage', async () => {
  const { rd, starts } = await casa(useFixture())
  const cases: [string, (download: string) => Response][] = [
    ['one broken', (id) => (id === 'OLDFILM0' ? down() : new Response('moof'))],
    ['refused files', () => new Response(null, { status: 403 })],
    [
      'no network',
      () => {
        rd.hooks.set('read', () => {
          throw new TypeError('fetch failed')
        })
        throw new TypeError('fetch failed')
      },
    ],
    [
      'a refused server',
      () => {
        rd.hooks.set('read', () => new Response(null, { status: 403 }))
        return down()
      },
    ],
  ]
  for (const [name, answer] of cases) {
    forgetConverterState()
    rd.hooks.clear()
    rd.converter = answer
    expect([name, await starts()]).toEqual([name, UHD])
  }
})

test('a conversion that failed takes "up" away at once, and one that worked takes "down" away', async () => {
  const { rd, starts, says } = await casa(useFixture())
  await starts()
  rd.converter = down
  later(MINUTE)
  expect(await starts()).toBe(UHD)
  expect((await says(false)).status).toBe(200)
  expect(await starts()).toBe(PLAIN)

  rd.converter = undefined
  later(30 * SECOND)
  expect(await starts()).toBe(PLAIN)
  await says(true)
  expect(await starts()).toBe(UHD)
})

test('what a page says never sets the state: the server checks, and not at every word', async () => {
  const { rd, starts, says } = await casa(useFixture())
  await starts()
  later(MINUTE)
  await says(false)
  expect(await starts()).toBe(UHD)
  expect(rd.pieces).toHaveLength(2)
  for (let time = 0; time < 5; time++) await says(false)
  expect(rd.pieces).toHaveLength(2)
  expect((await says('yes')).status).toBe(400)
})

test('the page of a TV and the Cast receiver go by the same state, and the app, the Motor and the Extensão ask for no check', async () => {
  const { rd, starts, deviceToken } = await casa(useFixture())
  rd.converter = down
  const others = [
    { motor: true, remux: true, torrents: true },
    { capabilities: { ...page.capabilities, extension: true } },
  ]
  for (const other of others) await starts(other)
  await starts(
    { browser: undefined, capabilities: { video: ['H.264', 'HEVC'] } },
    deviceToken,
  )
  expect(rd.pieces).toEqual([])
  const tv = { ...page.capabilities, skipUnplayable: true }
  expect(await starts({ capabilities: tv })).toBe(PLAIN)
  expect(rd.pieces).toHaveLength(2)
  expect(
    await starts({ capabilities: { ...tv, cast: true, nativeContainers: [] } }),
  ).toBe(PLAIN)
  expect(rd.pieces).toHaveLength(2)
})
