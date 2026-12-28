// The file of a title is looked for while its Chromecast starts (#4334): from the sender's code to the receiver's first
// request, through the app, its real login and the real resolver. Only the addon and the debrid are made up.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import {
  acceptPlaybackTerms,
  PLAYBACK_TERMS,
  setHouseholdDebrid,
  setHouseholdPlayback,
} from '@filmes/engine'
import { PAGE_PROFILE } from '@filmes/finder/web-profile'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import { fakeReceiver } from '../../test/fake-cast'
import { AS_BRUNO, CASA, ORIGIN, site } from '../../test/profile-site'
import { fakeTorBox } from '../../test/torbox'
import { castTv } from '../ui/tv-page/cast'
import type { Player } from '../ui/tv-page/player'
import { readMessages } from '../ui/tv-page/words'

const FILM = 'tt9000102'
const PLACE = { position: 60_000 }
const MARK = { 'x-finder-device': 'chromecast' }
type Asked = Record<string, unknown>
const HASH = 'a'.repeat(40)
/** The link the debrid gives the nth time. */
const linkOf = (nth: number) => `https://cdn.example/private.mp4?${nth}`

beforeEach(() => {
  vi.spyOn(console, 'log').mockReturnValue(undefined)
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
})
afterEach(() => {
  vi.restoreAllMocks()
})

let keys = 0
/** A signed-in browser whose Casa has a debrid with the film ready. */
async function chromecasts(fixture: Fixture) {
  const secret = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }
  vi.stubEnv('FILMES_DEBRID_CHAVE', secret.FILMES_DEBRID_CHAVE)
  const it = await site(fixture)
  vi.stubEnv('FILMES_CAST_RECEIVER', 'ABCD1234')
  const { serveTv } = await import('./households')
  const stages = await import('../../server/playback-stages')
  stages.closeServerStages()
  await fixture.ok(
    acceptPlaybackTerms({
      household: CASA,
      person: 'vera',
      version: PLAYBACK_TERMS.version,
      token: null,
    }),
    {},
    { owner: 'vera', account: it.accounts['vera']! },
  )
  const debrid = (service: 'real-debrid' | 'torbox' = 'real-debrid') =>
    fixture.ok(
      setHouseholdDebrid({ household: CASA, service, key: `early-${++keys}` }),
      secret,
      AS_BRUNO,
    )
  await debrid()

  /** How often the debrid gave the link, and what it waits for or says. */
  const links = {
    opened: 0,
    gate: undefined as Promise<void> | undefined,
    refuses: false,
  }
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const { host, pathname } = new URL(input)
    if (host === 'torrentio.test')
      return Response.json({
        streams: [
          {
            name: 'Torrentio 1080p',
            infoHash: HASH,
            fileIdx: 0,
            behaviorHints: { filename: 'Film.2021.1080p.H264.AAC.mp4' },
          },
        ],
      })
    if (host !== 'api.real-debrid.com')
      return new Response(null, { status: 503 })
    if (pathname.endsWith('/torrents'))
      return Response.json([{ id: 'T', hash: HASH, status: 'downloaded' }])
    if (pathname.endsWith('/info/T'))
      return Response.json({
        hash: HASH,
        status: 'downloaded',
        files: [{ id: 1, path: '/film.mp4', selected: 1 }],
        links: ['https://real-debrid.com/d/a'],
      })
    if (!pathname.endsWith('/unrestrict/link'))
      return new Response(null, { status: 404 })
    const nth = (links.opened += 1)
    const { refuses } = links
    await links.gate
    return refuses
      ? new Response(null, { status: 503 })
      : Response.json({ download: linkOf(nth), filesize: 1e9 })
  })

  type Browser = typeof it.vera
  const send = (
    browser: Browser,
    action: string,
    body: object,
    more: Record<string, string>,
    signal?: AbortSignal,
  ) => {
    const { headers } = browser.request('/')
    for (const [name, value] of Object.entries(more)) headers.set(name, value)
    const asked = new Request(`${ORIGIN}/api/tv/${action}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    })
    return it.scope
      .withRequestScope(() => serveTv(asked, action))
      .then((answer) => browser.keep(answer))
  }
  /** What the site sends once she chose a device. */
  const chooses = async (early?: object, film = FILM) => {
    const drawn = { [PAGE_PROFILE]: await it.vera.inUse() }
    const body = { household: CASA, film, early }
    const answer = await send(it.vera, 'transmissao', body, drawn)
    expect(answer.status).toBe(200)
    const said = await answer.text()
    // Only the code goes over the Cast channel.
    expect(Object.keys(JSON.parse(said) as object)).toEqual(['code'])
    return (JSON.parse(said) as { code: string }).code
  }
  const ends = async (code: string) => {
    const drawn = { [PAGE_PROFILE]: await it.vera.inUse() }
    await send(it.vera, 'transmissao', { end: code }, drawn)
  }
  /** A Chromecast with Finder's receiver on it, which has just started. */
  function receiver(browser = it.browser()) {
    const { context, on } = fakeReceiver()
    const asked: [string, Asked][] = []
    const answers: [string, number][] = []
    const played: string[] = []
    const player: Player = {
      heard: () => undefined,
      height: () => 0,
      open: async (url) => void played.push(url),
      play: async () => true,
      pause: () => undefined,
      seek: () => undefined,
      now: () => ({
        playing: played.length > 0,
        position: 60_000,
        duration: 900_000,
        buffering: false,
      }),
      delaySubtitles: () => undefined,
      subtitles: () => undefined,
      close: () => undefined,
    }
    castTv({
      readMessages,
      context,
      player,
      show: { casting: () => undefined, stage: () => undefined },
      dress: () => undefined,
      request: (async (url: string, { body, headers, signal }: RequestInit) => {
        const action = url.replace('/api/tv/', '')
        asked.push([action, JSON.parse(body as string) as Asked])
        const answer = await send(
          browser,
          action,
          asked.at(-1)![1],
          headers as Record<string, string>,
          signal ?? undefined,
        )
        answers.push([action, answer.status])
        return answer
      }) as typeof fetch,
    })
    return {
      browser,
      on,
      asked,
      played,
      answers,
      takes: (code: string, more: object = { position: 60_000 }) =>
        on.hears({
          type: 'title',
          film: FILM,
          code,
          named: { title: 'O Filme' },
          ...more,
        }),
      /** What it plays is the `nth` link of the debrid. */
      plays: (nth: number) =>
        vi.waitFor(() => expect(played).toEqual([linkOf(nth)])),
      ends: () => on.event('shutdown'),
    }
  }
  const looked = (times: number) =>
    vi.waitFor(() => expect(links.opened).toBe(times))
  const resumes = () =>
    stages
      .serverStages()
      .report()
      .resumes.reduce((sum, { count }) => sum + count, 0)
  /** What a receiver asks first, which one did for real. */
  const asksFirst = async () => {
    const before = links.opened
    const tv = receiver()
    tv.takes(await chooses(PLACE))
    await tv.plays(before + 1)
    tv.ends()
    return tv.asked.find(([action]) => action === 'resolver')![1]
  }
  /** A receiver with its grant, whose file is the debrid's `nth` link. */
  const waits = async () => {
    const nth = links.opened + 1
    const code = await chooses(PLACE)
    await looked(nth)
    const tv = it.browser()
    const traded = await send(tv, 'receber', { code, film: FILM }, MARK)
    const { play } = (await traded.json()) as { play: string }
    expect(play).toBeDefined()
    const resolves = (body: Asked, by = play) =>
      send(tv, 'resolver', { ...body, play: by }, MARK)
    return { nth, resolves }
  }
  return {
    ...it,
    debrid,
    links,
    send,
    chooses,
    ends,
    receiver,
    looked,
    resumes,
    asksFirst,
    waits,
  }
}

test('the file is found while the receiver starts, and its first request takes it', async () => {
  const it = await chromecasts(useFixture())
  const code = await it.chooses(PLACE)
  await it.looked(1)
  // Nobody plays it yet.
  expect(it.resumes()).toBe(0)
  const tv = it.receiver()
  tv.takes(code)
  await tv.plays(1)
  expect(it.links.opened).toBe(1)
  expect(it.resumes()).toBe(1)
  const logged = [console.log, console.warn].map((log) => vi.mocked(log).mock)
  expect(JSON.stringify([tv.on.said, logged])).not.toContain('cdn.example')
  // Once: the same request again is resolved again.
  const [, body] = tv.asked.find(([action]) => action === 'resolver')!
  const again = await it.send(tv.browser, 'resolver', body, {
    ...MARK,
  })
  expect(again.status).toBe(200)
  expect(it.links.opened).toBe(2)
  tv.ends()
})

test('a receiver that starts first waits for the search that goes on', async () => {
  const it = await chromecasts(useFixture())
  const gate = Promise.withResolvers<void>()
  it.links.gate = gate.promise
  const code = await it.chooses(PLACE)
  await it.looked(1)
  const tv = it.receiver()
  tv.takes(code)
  await vi.waitFor(() =>
    expect(tv.asked.map(([action]) => action)).toContain('resolver'),
  )
  expect(tv.played).toEqual([])
  gate.resolve()
  await tv.plays(1)
  expect(it.links.opened).toBe(1)
  tv.ends()
})

test('with no place from the sender it goes by the saved one, as the receiver does', async () => {
  const it = await chromecasts(useFixture())
  const code = await it.chooses({})
  await it.looked(1)
  const tv = it.receiver()
  tv.takes(code, {})
  await tv.plays(1)
  expect(it.links.opened).toBe(1)
  // It starts from the beginning, which is no resume.
  expect(it.resumes()).toBe(0)
  tv.ends()
})

test('without the word of a chosen device nothing is looked for before the receiver asks', async () => {
  const it = await chromecasts(useFixture())
  const code = await it.chooses()
  const tv = it.receiver()
  expect(it.links.opened).toBe(0)
  tv.takes(code)
  await tv.plays(1)
  expect(it.links.opened).toBe(1)
  expect(it.resumes()).toBe(1)
  tv.ends()
})

const other = 'b'.repeat(64)
const CHANGES: Record<string, (body: Asked) => object> = {
  'a lower limit': () => ({ maxResolution: 720 }),
  'another device': ({ capabilities }) => ({
    capabilities: { ...(capabilities as object), cast: false },
  }),
  'another language': () => ({ audio: 'fr' }),
  'only some languages': () => ({ acceptedAudio: ['en'] }),
  'the beginning': () => ({ resumed: false }),
  'a picked quality': () => ({ pickedQuality: true }),
  'a picked file': () => ({ manual: true, expectedFile: other }),
  'a file that was slow': () => ({
    observed: { [other]: { slowDirect: true } },
  }),
  'a refused file': () => ({ blocked: [other] }),
  'a file that failed': () => ({ failedFiles: [other] }),
  'the next file': () => ({ from: 1 }),
}

test('a request for anything else is resolved as it always was', async () => {
  const it = await chromecasts(useFixture())
  const body = await it.asksFirst()
  for (const [what, change] of Object.entries(CHANGES)) {
    const { resolves, nth } = await it.waits()
    const answer = await resolves({ ...body, ...change(body) })
    const { url } = (await answer.json()) as { url?: string }
    // The one that waited is the debrid's `nth` link.
    expect([what, url === linkOf(nth)]).toEqual([what, false])
    expect([200, 404]).toContain(answer.status)
  }
  const stale = await it.waits()
  const another = await stale.resolves(body, 'x'.repeat(32))
  expect(await another.json()).toMatchObject({ url: linkOf(stale.nth + 1) })
  const { resolves, nth } = await it.waits()
  const same = await resolves(body)
  expect(await same.json()).toMatchObject({ url: linkOf(nth) })
})

test('a search that failed is made again, and nobody hears of the first', async () => {
  const it = await chromecasts(useFixture())
  it.links.refuses = true
  const code = await it.chooses(PLACE)
  await vi.waitFor(() => expect(it.links.opened).toBeGreaterThan(0))
  it.links.refuses = false
  const tv = it.receiver()
  tv.takes(code)
  await vi.waitFor(() => expect(tv.played).toHaveLength(1))
  expect(tv.answers).toContainEqual(['resolver', 200])
  expect(it.resumes()).toBe(1)
  tv.ends()
})

test('it ends with the code, with another person, or when the sender gives up or sends another title', async () => {
  const it = await chromecasts(useFixture())
  const offered = async (code: string) => {
    const asked = { code, film: FILM }
    const traded = await it.send(it.browser(), 'receber', asked, MARK)
    return ((await traded.json()) as { play?: string }).play
  }
  expect(await offered(await it.chooses(PLACE))).toMatch(/^[a-f0-9]{32}$/)

  const failed = await it.chooses(PLACE)
  await it.ends(failed)
  expect(await offered(failed)).toBeUndefined()

  const before = await it.chooses(PLACE)
  await it.chooses()
  expect(await offered(before)).toBeUndefined()

  // Another person, on the same browser.
  const hers = await it.chooses(PLACE)
  await it.vera.open('bruno')
  await it.chooses(PLACE)
  expect(await offered(hers)).toBeUndefined()
  await it.vera.open('vera')

  // Traded in time, and asked with once the code would be over.
  const body = await it.asksFirst()
  const { resolves, nth } = await it.waits()
  // `vi.waitFor` moves the clock a little too.
  it.pass(3 * 60_000)
  const late = await resolves(body)
  expect(await late.json()).toMatchObject({ url: linkOf(nth + 1) })
})

test('what a grant may no longer play is not given, though it was found', async () => {
  const it = await chromecasts(useFixture())
  const body = await it.asksFirst()

  // Another key of the Casa: what the one before opened is not given.
  const changed = await it.waits()
  await it.debrid()
  const again = await changed.resolves(body)
  expect(await again.json()).toMatchObject({ url: linkOf(changed.nth + 1) })

  const closed = await it.waits()
  const casa = { household: CASA, enabled: false }
  await it.fixture.ok(setHouseholdPlayback(casa), {}, AS_BRUNO)
  expect((await closed.resolves(body)).status).toBe(403)
  await it.fixture.ok(
    setHouseholdPlayback({ ...casa, enabled: true }),
    {},
    AS_BRUNO,
  )

  const out = await it.waits()
  await it.vera.send(it.vera.request('/auth/logout', {}))
  expect((await out.resolves(body)).status).toBe(401)
})

test('what the debrid would have to fetch waits for the receiver to ask', async () => {
  const it = await chromecasts(useFixture())
  await it.debrid('torbox')
  const box = fakeTorBox([
    ['b', { cached: false, filename: 'Film.2021.1080p.H264.AAC.mp4' }],
  ])
  const code = await it.chooses(PLACE)
  // The search of a start that may still fail is over.
  await vi.waitFor(() =>
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining('resolver: site tv debrid'),
    ),
  )
  expect(box.log).toContain('torrents/checkcached')
  expect(box.fetched).toEqual([])
  const tv = it.receiver()
  tv.takes(code)
  await vi.waitFor(() => expect(tv.answers).toContainEqual(['resolver', 409]))
  expect(box.fetched).toEqual(['b'])
  tv.ends()
})

test('only a few wait at once, and the others are resolved as they always were', async () => {
  vi.resetModules()
  const { dropEarlyOf, earlyPlay, startEarly } = await import('./cast-early')
  const stopped: string[] = []
  const names = ['a', 'b', 'c', 'd', 'e']
  for (const name of names)
    startEarly(name, { session: name, play: name, ms: 60_000 }, (signal) => {
      signal.addEventListener('abort', () => void stopped.push(name))
      return Promise.resolve(null)
    })
  expect(names.map(earlyPlay)).toEqual(['a', 'b', 'c', 'd', undefined])
  for (const name of names) dropEarlyOf(name)
  expect(stopped).toEqual(['a', 'b', 'c', 'd'])
})
