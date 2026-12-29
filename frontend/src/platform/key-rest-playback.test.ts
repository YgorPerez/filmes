import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { setHouseholdPlatformKey, setPlatformKey } from '@filmes/engine'
import { HOUSEHOLDS } from '@filmes/finder/administration'
import { platformKeyLines } from '@filmes/finder/household-page'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { asAdmin } from '../../../packages/engine/test/data/accounts.ts'
import { forgetKeptLists } from '../../server/kept-list'
import { closeCheckEntries } from '../../server/check-entries'
import { forgetKeyFailures } from '../../server/key-rests'
import { forgetOutsideFailures } from '../../server/outside-failure'
import {
  pairedDevice,
  saveDebrid,
  tvCasa,
  tvOrigin,
  tvOwner,
} from '../../test/finder'
import { realDebrid, type Listed } from '../../test/real-debrid'
import { householdsFromEngine, tvPairing, tvRequest } from './households'
import { platformKeyAction } from './platform-keys'
import { forgetServiceStatuses, SYSTEM_CLOCK } from './household-services'

// A Casa's key that fails rests, and the Chave do Finder takes over (#3451,
// ADR 0020), with a Real-Debrid that answers each key on its own. The clock is
// the test's.

const LENT = 'fake-platform-key'
const OWN = 'fake-own-key'
const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
const stepped = {
  pressed: true,
  waits: true,
  step: true,
  failedFiles: [] as string[],
}
const PLAYED = { status: 200, url: 'https://cdn.example/a1.mkv' }
const MINUTE = 60_000

type Answer = {
  status: number
  url?: string
  error?: string
  debrid?: string
  debridRef?: string
  download?: string
}

let logged: string[]
/** Each test runs on a day of its own: the server remembers what it added. */
let day = 0
beforeEach(() => {
  forgetKeptLists()
  logged = []
  forgetKeyFailures()
  forgetOutsideFailures()
  vi.useFakeTimers({
    toFake: ['Date'],
    now: Date.UTC(2026, 10, 20 + day++, 12),
  })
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

const later = (ms: number) => vi.setSystemTime(Date.now() + ms)
/** What the service answers to a key, with a message that goes nowhere. */
const refusal =
  (status: number, error_code?: number, headers?: HeadersInit) => () =>
    Response.json(
      { error: 'SECRET message', error_code },
      { status, ...(headers && { headers }) },
    )
const REFUSED = refusal(401, 8)
const NO_PREMIUM = refusal(403, 20)
const DOWN = refusal(503, 25)
const unreachable = () => {
  throw new TypeError('SECRET fetch failed')
}

/** Bruno's Casa with a key of its own, and the Chave do Finder an admin lets
 * it use. */
async function casa(
  fixture: Fixture,
  {
    files = [['a', {}]],
    authorized = true,
    own = true,
  }: {
    files?: [string, Listed][]
    authorized?: boolean
    own?: boolean
  } = {},
) {
  const as = await asAdmin(fixture)
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  const admin = async (action: Parameters<typeof engine.run>[0]) => {
    const { exitCode } = await engine.run(action, as)
    if (exitCode !== 0) throw new Error('refused')
  }
  await admin(setPlatformKey({ service: 'real-debrid', key: LENT }))
  await admin(
    setHouseholdPlatformKey({ household: tvCasa, enabled: authorized }),
  )
  if (own) await saveDebrid(engine, 'real-debrid', OWN)
  const rd = realDebrid(files)
  const read = async (answer: Response): Promise<Answer> => {
    const body = await answer.text()
    expect(body + JSON.stringify([...answer.headers])).not.toMatch(
      /fake-|SECRET/,
    )
    return {
      status: answer.status,
      ...(body ? (JSON.parse(body) as object) : {}),
    }
  }
  /** The keys Real-Debrid was asked with by `play`. */
  const asking = async (play: () => Promise<Answer>) => {
    rd.keys.clear()
    const answer = await play()
    return { answer, keys: [...rd.keys] }
  }
  const device = async (body: object = stepped) =>
    read(await api('resolver', deviceToken, { ...film, ...body }))
  const site = async (
    body: object = stepped,
    action = 'resolver',
    tab?: AbortSignal,
  ) =>
    read(
      await tvRequest(
        new Request(`${tvOrigin}/api/tv/${action}`, {
          method: 'POST',
          headers: { origin: tvOrigin },
          body: JSON.stringify({
            ...film,
            browser: true,
            independent: true,
            ...body,
          }),
          signal: tab,
        }),
        action,
        engine,
        tvPairing(),
        tvOrigin,
        tvOwner,
      ),
    )
  return {
    rd,
    engine,
    as,
    device,
    site,
    /** Who the device's play asked, and what it got. */
    plays: () => asking(device),
    asking,
  }
}

test.each([
  ['refused', REFUSED, 15 * MINUTE],
  ['without premium', NO_PREMIUM, 15 * MINUTE],
  ['of a service that is down', DOWN, MINUTE],
  ['of a service nobody reaches', unreachable, MINUTE],
])(
  'a key %s gives way to the Chave do Finder and rests',
  async (_, fails, rest) => {
    const { rd, plays, site } = await casa(useFixture())
    rd.byKey.set(OWN, fails)
    const first = await plays()
    expect(first.answer).toMatchObject(PLAYED)
    expect(first.keys).toEqual([OWN, LENT])

    // The next plays do not wait for it again.
    later(rest - 1)
    expect(await plays()).toMatchObject({ answer: PLAYED, keys: [LENT] })
    expect(await site()).toMatchObject(PLAYED)
    later(1)
    expect((await plays()).keys).toEqual([OWN, LENT])

    // And it plays again once it works.
    rd.byKey.clear()
    later(rest)
    expect(await plays()).toMatchObject({ answer: PLAYED, keys: [OWN] })
  },
)

test('a key asked for fewer requests waits as today, and never brings in the Chave do Finder', async () => {
  const { rd, plays } = await casa(useFixture())
  rd.byKey.set(OWN, refusal(429, 34, { 'retry-after': '90' }))
  // One that asks once too often: the list of the account goes first.
  expect(await plays()).toMatchObject({
    answer: { status: 502, error: 'provider_unavailable' },
    keys: [OWN],
  })
  rd.byKey.clear()
  rd.hooks.set('torrents/addMagnet', refusal(429, 34))
  expect(await plays()).toMatchObject({
    answer: { status: 502, error: 'provider_unavailable' },
    keys: [OWN],
  })
  expect(rd.waits).toEqual([1000, 2000, 4000])
  // It rests now, and with no other key to use it is still the one asked.
  rd.hooks.clear()
  expect(await plays()).toMatchObject({ answer: PLAYED, keys: [OWN] })
})

test('a file the key does not have ready, and an entry it no longer has, never bring in the Chave do Finder', async () => {
  const { rd, plays } = await casa(useFixture(), {
    files: [['a', { neverReady: true }]],
  })
  const preparing = async () =>
    expect(await plays()).toMatchObject({
      answer: { advance: { reason: 'preparing' } },
      keys: [OWN],
    })
  await preparing()
  // The file is added again.
  rd.torrents.clear()
  await preparing()
  expect([...rd.torrents.keys()]).toEqual(['T2'])
  // The new entry is gone at once too, without the service's code or with it.
  for (const [id, answer] of [
    ['T3', () => new Response(null, { status: 404 })],
    ['T4', () => refusal(404, 7)()],
  ] as const) {
    rd.torrents.clear()
    rd.hooks.set(`torrents/info/${id}`, answer)
    expect(await plays()).toMatchObject({
      answer: { status: 502, error: 'provider_unavailable' },
      keys: [OWN],
    })
    expect([...rd.torrents.keys()]).toEqual([id])
  }
  // The key is as good as before.
  rd.hooks.clear()
  expect((await plays()).keys).toEqual([OWN])
  expect(logged.join()).not.toContain('household key')
})

test.each([
  ['a hoster that is down', 503, 19],
  ['a hoster not supported', 400, 16],
  ['too many downloads', 400, 21],
  ['too many downloads, denied', 403, 21],
  ['no traffic left', 503, 23],
  ['a wrong parameter', 400, 2],
])(
  'a key refused for %s (status %i, code %i) does not rest, and never brings in the Chave do Finder',
  async (_, status, code) => {
    const { rd, plays } = await casa(useFixture())
    for (const path of ['torrents/addMagnet', 'unrestrict/link']) {
      rd.hooks.set(path, refusal(status, code))
      expect(await plays()).toMatchObject({
        answer: { status: 502 },
        keys: [OWN],
      })
      rd.hooks.clear()
    }
    // It is still the first one asked, and it plays.
    expect(await plays()).toMatchObject({ answer: PLAYED, keys: [OWN] })
    expect(logged.join()).not.toContain('household key')
  },
)

test('a Casa not authorized gets the answer of today, and its key is asked each time', async () => {
  const { rd, plays, site } = await casa(useFixture(), { authorized: false })
  for (const [fails, error] of [
    [REFUSED, 'invalid_key'],
    [NO_PREMIUM, 'provider_denied'],
    [DOWN, 'provider_unavailable'],
  ] as const) {
    rd.byKey.set(OWN, fails)
    for (let i = 0; i < 2; i++)
      expect(await plays()).toMatchObject({
        answer: { status: 502, error },
        keys: [OWN],
      })
    expect(await site()).toMatchObject({
      status: 422,
      error: 'torrent_only',
      debrid: error,
    })
  }
  rd.byKey.clear()
  expect(await plays()).toMatchObject({ answer: PLAYED, keys: [OWN] })
})

test("when the Chave do Finder fails too, the answer is of the Casa's key, which goes on being asked", async () => {
  const { rd, plays, site } = await casa(useFixture())
  rd.byKey.set(OWN, REFUSED).set(LENT, DOWN)
  expect(await plays()).toMatchObject({
    answer: { status: 502, error: 'invalid_key' },
    keys: [OWN, LENT],
  })
  expect(await plays()).toMatchObject({
    answer: { status: 502, error: 'invalid_key' },
    keys: [OWN],
  })
  expect(await site()).toMatchObject({ debrid: 'invalid_key' })
  // It rests for less: it is asked first now.
  later(MINUTE)
  expect((await plays()).keys).toEqual([LENT, OWN])
  rd.byKey.delete(OWN)
  expect(await plays()).toMatchObject({ answer: PLAYED, keys: [OWN] })
})

test('a Casa without a key asks the Chave do Finder even while that one rests', async () => {
  const { rd, plays } = await casa(useFixture(), { own: false })
  rd.byKey.set(LENT, DOWN)
  expect((await plays()).answer).toMatchObject({ status: 502 })
  rd.byKey.clear()
  expect(await plays()).toMatchObject({ answer: PLAYED, keys: [LENT] })
})

test('saving a key again ends its rest at once', async () => {
  const { rd, engine, as, plays } = await casa(useFixture())
  const households = householdsFromEngine(engine)
  rd.byKey.set(OWN, REFUSED)
  await plays()
  expect((await plays()).keys).toEqual([LENT])
  rd.byKey.clear()
  const saved = await households.act(
    tvCasa,
    { kind: 'debrid', service: 'real-debrid', key: OWN },
    tvOwner,
  )
  expect(saved.exitCode).toBe(0)
  expect(await plays()).toMatchObject({ answer: PLAYED, keys: [OWN] })

  // The Chave do Finder too.
  rd.byKey.set(OWN, REFUSED).set(LENT, REFUSED)
  await plays()
  rd.byKey.delete(LENT)
  expect((await plays()).keys).toEqual([OWN])
  const again = await platformKeyAction(
    {
      headers: new Headers({ origin: tvOrigin }),
      action: { kind: 'save', service: 'real-debrid', key: LENT },
    },
    { ...tvOwner, admin: true },
    { run: (action) => engine.run(action, as) },
    tvOrigin,
    SYSTEM_CLOCK,
  )
  expect(JSON.stringify(again)).toContain('chave-salva')
  expect(await plays()).toMatchObject({ answer: PLAYED, keys: [LENT] })
})

test('each failure is recorded with the service, whose key it is and its kind', async () => {
  const { rd, plays } = await casa(useFixture())
  rd.byKey.set(OWN, REFUSED).set(LENT, NO_PREMIUM)
  await plays()
  rd.byKey.set(OWN, unreachable)
  await plays()
  expect(logged.filter((line) => line.startsWith('outside: '))).toEqual([
    'outside: real-debrid household key account_refused: status 401 code 8',
    'outside: real-debrid platform key account_no_premium: status 403 code 20',
    'outside: real-debrid household key account_down: unreachable',
  ])
})

test('a list of the account that cannot be read leaves its reason in the log, and the play goes on', async () => {
  const { rd, plays } = await casa(useFixture())
  for (const [answer, reason] of [
    [() => new Response('SECRET'), 'malformed'],
    [refusal(400, 2), 'status 400'],
  ] as const) {
    rd.hooks.set('torrents', answer)
    expect(await plays()).toMatchObject({ answer: PLAYED, keys: [OWN] })
    expect(logged).toContain(`outside: real-debrid torrent list: ${reason}`)
  }
})

/** The time a play has, which the test ends. */
function deadlines() {
  const ends: AbortController[] = []
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    if (ms !== 15_000) return timeout(ms)
    const end = new AbortController()
    ends.push(end)
    return end.signal
  })
  return () => {
    for (const end of ends) end.abort(new DOMException('late', 'TimeoutError'))
  }
}

test('a service that does not answer is down; one that had no time to, or a play that was left, says nothing', async () => {
  const { rd, plays, site } = await casa(useFixture())
  const tab = new AbortController()
  rd.hooks.set('torrents/addMagnet', () => tab.abort())
  await site(stepped, 'resolver', tab.signal)
  const endTime = deadlines()
  // The other parts of the play took the time.
  rd.hooks.set('torrents/addMagnet', endTime)
  expect(await plays()).toMatchObject({ answer: { status: 502 }, keys: [OWN] })
  rd.hooks.clear()
  expect((await plays()).keys).toEqual([OWN])

  const [entry] = rd.torrents.keys()
  for (const path of ['torrents', `torrents/info/${entry}`]) {
    let silent = true
    // The list is asked for again.
    forgetKeptLists()
    rd.hooks.set(path, async () => {
      if (!silent) return
      silent = false
      // The addons answered long before.
      await new Promise(setImmediate)
      later(15_000)
      endTime()
    })
    expect(await plays()).toMatchObject({ answer: PLAYED, keys: [OWN, LENT] })
    rd.hooks.clear()
    later(MINUTE)
  }
})

const media = {
  modelUrl:
    'https://1.stream.real-debrid.com/t/X/{audio}/{subtitles}/{audioCodec}/{quality}.{format}',
  duration: 60,
  details: { audio: { eng1: { lang_iso: 'eng', codec: 'aac', channels: 2 } } },
}

test('a film the Chave do Finder opened goes on with it after the rest, until the key is saved again', async () => {
  const { rd, engine, site, asking } = await casa(useFixture())
  rd.byKey.set(OWN, DOWN)
  const { download, debridRef } = await site()
  rd.byKey.clear()
  rd.hooks.set(`streaming/mediaInfos/${download}`, () => Response.json(media))
  const converts = () =>
    asking(() => site({ download, debridRef }, 'conversao'))
  later(5 * MINUTE)
  expect(await converts()).toMatchObject({
    answer: { status: 200, url: media.modelUrl },
    keys: [LENT],
  })
  await householdsFromEngine(engine).act(
    tvCasa,
    { kind: 'debrid', service: 'real-debrid', key: OWN },
    tvOwner,
  )
  expect(await converts()).toEqual({ answer: { status: 403 }, keys: [] })
})

test('the Conferência do arquivo goes on through the Chave do Finder', async () => {
  const { rd, site, asking } = await casa(useFixture(), {
    files: [['d', { language: 'ger' }]],
  })
  rd.byKey.set(OWN, REFUSED)
  const checks = () =>
    asking(() =>
      site(
        {
          audio: 'de',
          capabilities: {
            nativeContainers: ['mkv'],
            extension: false,
            video: ['H.264'],
            audio: [],
          },
        },
        'conferir',
      ),
    )
  const { answer, keys } = await checks()
  expect(answer).toMatchObject({ status: 200, fileId: expect.any(String) })
  expect(keys).toEqual([OWN, LENT])
  await rd.readsOver()
  await rd.when(() => rd.torrents.size === 0 && rd.downloads.size === 0)
  forgetKeptLists()
  expect((await checks()).keys).toEqual([LENT])
})

test('the list of files comes through the Chave do Finder too', async () => {
  const { rd, device } = await casa(useFixture())
  rd.byKey.set(OWN, REFUSED)
  expect(await device({ sources: true, refresh: true })).toMatchObject({
    status: 200,
    sourceDetails: [{ next: 1 }],
  })
})

test('a Dono reads that the Casa may use the Chave do Finder, and that a play had its key refused', async () => {
  const { rd, engine, plays } = await casa(useFixture())
  const households = householdsFromEngine(engine)
  forgetServiceStatuses()
  const read = async () => {
    const may = await households.platformKey(tvCasa, tvOwner)
    const keys = await households.debrid(tvCasa, tvOwner)
    if (may.exitCode !== 0 || keys.exitCode !== 0) throw new Error('no Casa')
    const status = await households.serviceStatus(tvCasa, tvOwner)
    const lines = platformKeyLines(may.output, keys.output, status?.debrid)
    return Object.values(lines).filter(Boolean)
  }
  const { platformKeyMay, platformKeyCovers } = HOUSEHOLDS.page
  const answers = () => {
    rd.hooks.clear()
    rd.hooks.set('user', () =>
      Response.json({ type: 'premium', expiration: '2027-01-15T12:00:00Z' }),
    )
  }
  answers()
  // A service that is down needs no fixing.
  rd.hooks.set('torrents', DOWN)
  await plays()
  expect(await read()).toEqual([platformKeyMay])
  // The account still answers, without a word of what the play met.
  later(MINUTE)
  rd.hooks.set('torrents', () => (rd.keys.has(LENT) ? undefined : NO_PREMIUM()))
  await plays()
  expect(await read()).toEqual([platformKeyMay, platformKeyCovers])
  answers()
  later(15 * MINUTE)
  await plays()
  expect(await read()).toEqual([platformKeyMay])
})
