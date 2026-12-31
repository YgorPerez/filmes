import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { forgetConverterFiles } from '../../server/converter-files'
import {
  converterDiagnosis,
  forgetConverterState,
} from '../../server/converter-state'
import { tracksFile } from '../../server/playback-file'
import { closeFileTracks, recordTracks } from '../../server/file-tracks'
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
import { hashOf, realDebrid } from '../../test/real-debrid'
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
  forgetConverterFiles()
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
async function casa(fixture: Fixture, mp4 = false) {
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
    [
      'b',
      {
        name: 'Filme 🇩🇪 x264 AAC',
        quality: '1080p',
        ...(mp4 && { filename: 'b1.mp4', mp4: true as const }),
      },
    ],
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
      discovery: JSON.parse(reply.headers.get('Finder-Discovery') ?? '{}') as {
        converterMs?: number
      },
      ...((await reply.json()) as {
        url?: string
        download?: string
        debridRef?: string
        remux?: boolean
        conversionMessage?: string
        converterDown?: boolean
        converterFailedFile?: boolean
        converterLast?: boolean
        asks?: { message: string }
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
    /** The Casa plays through another account from now on. */
    otherAccount: () => saveDebrid(engine, 'real-debrid', 'fake-other-key'),
    /** Which file a play starts from. */
    starts: async (body?: object, token?: string) => {
      const { url } = await play(body, token)
      return url?.includes('/a') ? UHD : PLAIN
    },
    /** The page says how a conversion ended. */
    says: (gave: unknown, download = 'DOWNLOAD1') =>
      ask('conversao', { download, gave }),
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
  expect(logged.filter((line) => line.includes('converter check'))).toEqual([])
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
  // The answer that ended still orders the play that asks for a new one.
  expect(await starts()).toBe(PLAIN)
  await vi.waitFor(async () => expect(await starts()).toBe(UHD))
  expect(rd.pieces).toHaveLength(3)
})

test('in an outage that goes on, no play waits for the next check, until the last answer is too old (#5921)', async () => {
  const { rd, starts } = await casa(useFixture())
  rd.converter = down
  expect(await starts()).toBe(PLAIN)
  const { promise, release } = rd.gate()
  rd.converter = async () => {
    await promise
    return down()
  }
  const waits: number[] = []
  const wait = setTimeout
  vi.stubGlobal('setTimeout', (then: () => void, ms?: number) => {
    if (ms !== 2 * SECOND) return wait(then, ms)
    waits.push(ms)
    return wait(then, 0)
  })
  later(MINUTE)
  expect(await starts()).toBe(PLAIN)
  expect(await starts()).toBe(PLAIN)
  expect(waits).toEqual([])
  await rd.when(() => rd.pieces.length === 3)
  release()
  await vi.waitFor(() => expect(converterDiagnosis()).toBe('down'))
  later(31 * MINUTE + 1)
  await starts()
  expect(waits).toHaveLength(1)
})

test('down, the page hears it of a file that only the converter opens too, to ask for it last (#5111)', async () => {
  const { rd, play } = await casa(useFixture())
  const up = await play()
  expect(up.url).toContain('/a')
  expect(up.converterLast).toBeUndefined()
  later(5 * MINUTE)
  rd.converter = down
  const plain = await play()
  expect(plain.converterLast).toBeUndefined()
  const file = plain.sourceDetails!.find((one) => one.resolution === 1080)!
  const found = await play({ failedFiles: [file.fileId] })
  expect(found.url).toContain('/a')
  expect(found.converterDown).toBeUndefined()
  expect(found.converterLast).toBe(true)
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
  const { rd, starts, play } = await casa(useFixture())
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
  const prompt = async () =>
    (await play({ acceptedAudio: ['ko'], askOnly: true, failedFiles: ['x'] }))
      .asks
  const waiting = await prompt()
  expect(waiting?.message).toContain('Ainda estamos verificando')
  expect(waiting?.message).not.toContain('fora do ar')
  release()
  await vi.waitFor(async () => expect(await starts()).toBe(UHD))
  const recovered = await prompt()
  expect(recovered?.message).not.toContain('verificando')
  expect(recovered?.message).toContain('Quer assistir em outro idioma')
  expect(rd.pieces).toEqual(['OLDFILM0'])
})

test('the wait for the check is timed apart, and only where the converter counts (#5921)', async () => {
  vi.unstubAllGlobals()
  const clock = setTimeout
  const { rd, play } = await casa(useFixture())
  // The account's own makes the 2 s pass at once.
  vi.stubGlobal('setTimeout', clock)
  rd.converter = () =>
    new Promise((resolve) =>
      setTimeout(() => resolve(new Response('....moof')), 80),
    )
  expect((await play()).discovery.converterMs).toBeGreaterThanOrEqual(75)
  expect(logged.join()).toMatch(/resolver: .*converter-check \d+ms/)
  // Known by then: nothing is waited for.
  expect((await play()).discovery.converterMs).toBeLessThan(75)
  const extension = { ...page.capabilities, extension: true }
  expect(
    (await play({ capabilities: extension })).discovery,
  ).not.toHaveProperty('converterMs')
})

const cast = {
  capabilities: {
    ...page.capabilities,
    cast: true,
    skipUnplayable: true,
    nativeContainers: ['mp4'],
  },
}

test('Cast gets a confirmed outage even without an alternative language', async () => {
  const { rd, play } = await casa(useFixture())
  rd.converter = down
  await play()
  const limited = await play({ ...cast, askOnly: true })
  expect(limited.status).toBe(404)
  expect(limited.asks).toBeUndefined()
  expect(limited.conversionMessage).toContain('fora do ar')
  expect(await play({ ...cast, from: 99 })).toMatchObject({
    status: 404,
    conversionMessage: expect.stringContaining('fora do ar'),
  })
})

test('Cast keeps a conversion when the first track contradicts the advertised AAC stereo (#5496)', async () => {
  const { play } = await casa(useFixture(), true)
  recordTracks(tracksFile({ hash: hashOf('b'), index: 0 }), {
    source: 'provider',
    video: { codec: 'h264', width: 1920, height: 1080 },
    audio: [
      {
        codec: 'aac',
        channels: 6,
        language: 'de',
        role: 'main',
        default: true,
      },
      {
        codec: 'aac',
        channels: 2,
        language: 'de',
        role: 'main',
        default: false,
      },
    ],
  })
  expect(await play({ ...cast, exactQuality: 1080 })).toMatchObject({
    url: expect.stringContaining('/b'),
    remux: true,
    download: expect.any(String),
  })
})

test('Cast opens a direct MP4 without waiting for the converter check (#5496)', async () => {
  const { rd, play } = await casa(useFixture(), true)
  const { promise, release } = rd.gate()
  rd.converter = async () => {
    await promise
    return new Response('....moof')
  }
  const wait = setTimeout
  vi.stubGlobal('setTimeout', (then: () => void, ms?: number) => {
    if (ms !== 2 * SECOND) return wait(then, ms)
    void promise.then(then)
    return 0
  })
  const opening = play(cast)
  await rd.when(() => rd.pieces.length > 0)
  const found = await opening
  const pending = await play({ ...cast, from: 99 })
  release()
  expect(pending.conversionMessage).toContain('Ainda estamos verificando')
  expect(pending.conversionMessage).not.toContain('fora do ar')
  expect(found.url).toContain('/b1.mp4')
  expect(found.remux).toBeUndefined()
  expect(found.converterDown).toBeUndefined()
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

test('a network error on conversions is inconclusive even if direct links work', async () => {
  const { rd, play } = await casa(useFixture())
  rd.converter = lost
  const stopped = { acceptedAudio: ['ko'], askOnly: true, failedFiles: ['x'] }
  const { asks } = await play(stopped)
  expect(asks?.message).toContain('Não conseguimos verificar')
  expect((await play({ ...cast, from: 99 })).conversionMessage).toContain(
    'Não conseguimos verificar',
  )
  expect(asks?.message).not.toContain('fora do ar')
  expect((await play()).url).toContain('/a')
  expect((await play({ ...stopped, motor: true })).asks?.message).not.toContain(
    'verificar',
  )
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
  const { rd, starts, deviceToken } = await casa(useFixture(), true)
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

/** The converter gives film of everything but what a play opened. */
const failsOne =
  (answer: () => Promise<Response> | Response = down) =>
  (download: string) =>
    download.startsWith('OLDFILM') ? new Response('....moof') : answer()

/** Bruno's page plays a file, the 4K one unless it `asks` for another, and says that the converter gave none of
 * it. */
async function failedFile(
  fixture: Fixture,
  answer?: Parameters<typeof failsOne>[0],
  asks: object = {},
  mp4 = false,
) {
  const at = await casa(fixture, mp4)
  const { rd, play, says } = at
  const { download } = await play(asks)
  rd.converter = failsOne(answer)
  rd.converts = true
  later(10 * SECOND)
  await says(false, download)
  await rd.when(() => rd.pieces.includes(download!))
  // What the check found is kept once its answer was read.
  await new Promise((resolve) => setTimeout(resolve, 0))
  rd.converts = false
  return { ...at, download: download! }
}

test('a file the converter failed goes last for 1 hour through any account, and stays in the list', async () => {
  const { play, starts, otherAccount } = await failedFile(useFixture())
  expect(await starts()).toBe(PLAIN)
  await otherAccount()
  const found = await play()
  expect(found.url).toContain('/b')
  expect(found.sourceDetails?.map(({ resolution }) => resolution)).toEqual([
    1080, 2160,
  ])
  later(60 * MINUTE - 1)
  expect(await starts()).toBe(PLAIN)
  later(1)
  expect(await starts()).toBe(UHD)
})

const lost = () => {
  throw new TypeError('fetch failed')
}
const silent = () => {
  throw new DOMException('silent', 'TimeoutError')
}

test.each([
  ['an error', down],
  ['silence', silent],
  ['an empty answer', () => new Response('')],
])('%s of the converter for one file puts it last', async (_, answer) => {
  const { starts } = await failedFile(useFixture(), answer)
  expect(await starts()).toBe(PLAIN)
})

test.each([
  ['a refusal of the file', () => new Response(null, { status: 451 })],
  ['a lost network', lost],
  ['a page that lies', () => new Response('....moof')],
])('%s does not put it last', async (_, answer) => {
  const { starts } = await failedFile(useFixture(), answer)
  expect(await starts()).toBe(UHD)
})

test('with "Só estes" the question about another language says that the converter is down (#5131)', async () => {
  const { rd, play } = await casa(useFixture())
  const korean = { acceptedAudio: ['ko'], askOnly: true }
  const message = async (body: object) => (await play(body)).asks?.message
  const stopped = { ...korean, failedFiles: ['x', 'y'] }
  const outage = 'O conversor do Real-Debrid está fora do ar'
  expect(await message(stopped)).toMatch(/^Tentamos 2 fontes/)
  expect(await message(stopped)).not.toContain(outage)
  rd.converter = down
  later(6 * MINUTE)
  expect(await message(stopped)).toContain(outage)
  // With nothing tried, or beside the Motor, it is not what is missing.
  expect(await message(korean)).not.toContain(outage)
  expect(await message({ ...stopped, motor: true })).not.toContain(outage)
})

test('an outage marks no file, and the file is not even asked for', async () => {
  const { rd, play, starts, says } = await casa(useFixture())
  const { download } = await play()
  rd.converter = down
  rd.converts = true
  // Seconds after a check that found it up: the next one waits its turn.
  const waits: (() => void)[] = []
  const wait = setTimeout
  vi.stubGlobal('setTimeout', (then: () => void, ms?: number) => {
    if (ms !== 7 * SECOND) return wait(then, ms)
    waits.push(then)
    return { unref: () => {} }
  })
  later(3 * SECOND)
  await says(false, download)
  expect(waits).toHaveLength(1)
  expect(rd.pieces).toHaveLength(1)
  later(7 * SECOND)
  waits[0]!()
  await vi.waitFor(async () => expect(await starts()).toBe(PLAIN))
  expect(rd.pieces).toEqual(['OLDFILM0', 'OLDFILM0', 'OLDFILM1'])
  expect(rd.pieces).not.toContain(download)
  rd.converter = undefined
  rd.converts = false
  later(MINUTE)
  await vi.waitFor(async () => expect(await starts()).toBe(UHD))
})

test('a file known to fail is no sign of an outage: the check asks for the next one, and with too few it cannot tell', async () => {
  const { rd, play } = await failedFile(useFixture())
  rd.listsOpened = rd.converts = true
  rd.films = ['Antigo.1.mkv']
  rd.converter = down
  rd.pieces.length = 0
  later(5 * MINUTE)
  expect((await play()).converterDown).toBeUndefined()
  expect(rd.pieces).toEqual(['OLDFILM0'])
})

test('with two others that fail beside it, the converter is down', async () => {
  const { rd, play, download } = await failedFile(useFixture())
  rd.listsOpened = rd.converts = true
  rd.converter = down
  rd.pieces.length = 0
  later(5 * MINUTE)
  expect((await play()).converterDown).toBe(true)
  expect(rd.pieces).toEqual(['OLDFILM0', 'OLDFILM1'])
  expect(rd.pieces).not.toContain(download)
})

test('one more failure of a file known to fail says nothing of the converter', async () => {
  const { rd, says, download } = await failedFile(useFixture())
  // Long enough after the last check for a page to cause another.
  later(MINUTE)
  rd.pieces.length = 0
  await says(false, download)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(rd.pieces).toEqual([])
})

test('the server asks once for a file, however many times and through whichever play pages say it failed', async () => {
  const { rd, play, says, download } = await failedFile(useFixture())
  const again = (await play({ exactQuality: 2160 })).download!
  expect(again).not.toBe(download)
  const { length } = rd.pieces
  for (const each of [download, again, 'NEVEROPENED']) await says(false, each)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(rd.pieces).toHaveLength(length)
})

test('a file that failed is obeyed when picked by hand, and plays when nothing else is left', async () => {
  const { play, starts } = await failedFile(useFixture())
  const { sourceDetails = [] } = await play()
  const [plain, uhd] = sourceDetails
  expect(
    await starts({
      manual: true,
      from: uhd!.next - 1,
      expectedFile: uhd!.fileId,
    }),
  ).toBe(UHD)
  expect(await starts({ exactQuality: 2160 })).toBe(UHD)
  expect(await starts({ failedFiles: [plain!.fileId] })).toBe(UHD)
})

test('it goes last on the page of a TV and the Cast receiver too, and not where the device opens it', async () => {
  const { starts, deviceToken } = await failedFile(
    useFixture(),
    undefined,
    {},
    true,
  )
  const tv = { ...page.capabilities, skipUnplayable: true }
  expect(await starts({ capabilities: tv })).toBe(PLAIN)
  expect(
    await starts({ capabilities: { ...tv, cast: true, nativeContainers: [] } }),
  ).toBe(PLAIN)
  expect(await starts({ motor: true, remux: true, torrents: true })).toBe(UHD)
  expect(
    await starts({ capabilities: { ...page.capabilities, extension: true } }),
  ).toBe(UHD)
  const opens = {
    ...page.capabilities,
    video: ['H.264', 'HEVC'],
    audio: ['DTS'],
  }
  expect(await starts({ capabilities: opens })).toBe(UHD)
  expect(
    await starts(
      {
        browser: undefined,
        capabilities: { video: ['H.264', 'HEVC'], audio: ['DTS'] },
      },
      deviceToken,
    ),
  ).toBe(UHD)
})

test('the page does not wait for the converter on a file it failed and the browser opens, unless picked by hand', async () => {
  const fullHd = { exactQuality: 1080 }
  const { play } = await failedFile(useFixture(), down, fullHd)
  const found = await play(fullHd)
  expect(found.url).toContain('/b')
  expect(found.converterDown).toBeUndefined()
  expect(found.converterFailedFile).toBe(true)
  const { next, fileId } = found.sourceDetails!.find(
    ({ resolution }) => resolution === 1080,
  )!
  const picked = await play({
    manual: true,
    from: next - 1,
    expectedFile: fileId,
  })
  expect(picked.url).toContain('/b')
  expect(picked.converterDown).toBeUndefined()
  expect(picked.converterFailedFile).toBeUndefined()
})
