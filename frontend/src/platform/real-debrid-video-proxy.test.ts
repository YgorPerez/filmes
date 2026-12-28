import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { setHouseholdPlatformKey, setPlatformKey } from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { asAdmin } from '../../../packages/engine/test/data/accounts.ts'
import { closeCheckEntries } from '../../server/check-entries'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { forgetRealDebridProxy } from '../../server/real-debrid-proxy'
import {
  casaBrowser,
  pairedDevice,
  saveDebrid,
  tvCasa,
  tvOrigin,
  tvOwner,
} from '../../test/finder'
import { realDebrid } from '../../test/real-debrid'
import { tvPairing, tvRequest } from './households'
import * as owners from './owners'
import { serveVideo } from './video-proxy'

// A page reads a Real-Debrid link through this server once its converter gave
// nothing (#3620), and only while no other network plays on the same key.

vi.mock('node:dns/promises', async (original) => ({
  ...(await original<typeof import('node:dns/promises')>()),
  lookup: async () => [{ address: '93.184.215.14', family: 4 }],
}))

const MINUTE = 60_000
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)
const [HOME, AWAY] = [10, 20].map((host) => `203.0.113.${host}`) as [
  string,
  string,
]

let logged: string[]
beforeEach(() => {
  logged = []
  forgetKeyFailures()
  forgetRealDebridProxy()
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
    const leaked = /fake-|https?:|\.example|api\/video|203\.0\./
    if (logged.some((line) => leaked.test(line)))
      throw new Error('a key, an address or a network in the log')
  })
})

const film = { household: tvCasa, film: 'tt9000102' }
const page = {
  browser: true,
  independent: true,
  capabilities: {
    video: ['H.264'],
    audio: [],
    repackage: ['mkv'],
    convertAudio: ['E-AC-3'],
    nativeContainers: ['mp4', 'webm'],
    convertLinks: true,
    proxy: true,
  },
}
const stepped = { step: true, failedFiles: [] as string[] }

type Answer = {
  status: number
  url?: string
  proxy?: string
  debridRef?: string
  download?: string
  revisions?: number[]
}
const read = async (reply: Response) => {
  const body = await reply.text()
  return {
    status: reply.status,
    ...(body ? (JSON.parse(body) as object) : {}),
  } as Answer
}

type Whose = 'casa' | 'finder'

/** Bruno's Casa, on a Real-Debrid key of its own or on the Chave do Finder. */
async function casa(fixture: Fixture, whose: Whose) {
  const as = await asAdmin(fixture)
  const { engine, deviceToken } = await pairedDevice(fixture)
  const lends = async () => {
    const key = { service: 'real-debrid', key: 'fake-platform-key' } as const
    await engine.run(setPlatformKey(key), as)
    const enabled = { household: tvCasa, enabled: true }
    await engine.run(setHouseholdPlatformKey(enabled), as)
  }
  await (whose === 'finder'
    ? lends()
    : saveDebrid(engine, 'real-debrid', 'fake-own-key'))
  const rd = realDebrid([['a', { name: 'Filme 1080p E-AC-3' }]])
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  vi.spyOn(owners, 'currentActor').mockResolvedValue(tvOwner)
  const ask = async (
    action: string,
    ip: string,
    body: object,
    token?: string,
  ) =>
    read(
      await tvRequest(
        new Request(`${tvOrigin}/api/tv/${action}`, {
          method: 'POST',
          headers: {
            'x-forwarded-for': ip,
            ...(token
              ? { authorization: 'Bearer ' + token }
              : { origin: tvOrigin }),
          },
          body: JSON.stringify({ ...film, ...body }),
        }),
        action,
        engine,
        tvPairing(),
        tvOrigin,
        token ? undefined : tvOwner,
      ),
    )
  const viewers = { attendees: ['bruno'] }
  /** Saves where a player is, as it does at a pause. */
  const saves = async (ip: string, body: object, token?: string) => {
    const { revisions } = await ask('posicao', ip, body, token)
    const position = { position: 5000, revisions }
    const saved = await ask('posicao', ip, { ...body, ...position }, token)
    expect(saved.status).toBe(200)
  }
  return {
    rd,
    engine,
    /** Bruno's browser. */
    site: (ip = HOME, body: object = {}) =>
      ask('resolver', ip, { ...viewers, ...page, ...stepped, ...body }),
    siteSaves: (ip = HOME) => saves(ip, { person: 'bruno' }),
    /** The Casa's TV. */
    tv: (ip = AWAY, body: object = {}) =>
      ask('resolver', ip, { ...viewers, ...stepped, ...body }, deviceToken),
    tvSaves: (ip = AWAY) => saves(ip, viewers, deviceToken),
    tvReads: (ip = AWAY) => ask('posicao', ip, viewers, deviceToken),
  }
}

const video = (path: string, ip = HOME, headers: object = {}) =>
  serveVideo(
    new Request(tvOrigin + path, {
      headers: { 'x-forwarded-for': ip, ...headers },
    }),
    path.split('/').at(-1)!,
  )
const status = async (path: string, ip = HOME) => {
  const reply = await video(path, ip)
  await reply.body?.cancel()
  return reply.status
}

test.each<Whose>(['casa', 'finder'])(
  'a page gets the path beside the converter, and reads the link there (%s key)',
  async (whose) => {
    const { site, tv } = await casa(useFixture(), whose)
    const played = await site()
    expect(played).toMatchObject({
      status: 200,
      url: 'https://cdn.example/a1.mkv',
      // What the page asks the converter for, before it reads there.
      download: expect.any(String),
    })
    expect(played.proxy).toMatch(/^\/api\/video\/[\w-]{43}$/)
    expect(await status(played.proxy!)).toBe(200)
    expect(logged).toContain('Finder playback reader proxy real-debrid')
    expect(await tv()).not.toHaveProperty('proxy')
  },
)

test.each<Whose>(['casa', 'finder'])(
  'no video starts while another network plays on the key, until 2 minutes pass (%s key)',
  async (whose) => {
    const { site, tv } = await casa(useFixture(), whose)
    const { proxy } = await site(HOME)
    await tv(AWAY)
    expect(await status(proxy!)).toBe(409)
    expect(logged).toContain('Finder video proxy real-debrid elsewhere')
    later(2 * MINUTE - 1)
    expect(await status(proxy!)).toBe(409)
    later(1)
    expect(await status(proxy!)).toBe(200)
  },
)

test('another player of the same network keeps no video from starting', async () => {
  const { site, tv } = await casa(useFixture(), 'casa')
  const { proxy } = await site(HOME)
  await tv(HOME)
  expect(await status(proxy!)).toBe(200)
})

test('each place a player saves counts as playing there, from the network it is on by then', async () => {
  const { site, siteSaves, tv, tvSaves, tvReads } = await casa(
    useFixture(),
    'casa',
  )
  await tv(AWAY)
  later(30 * MINUTE)
  const { proxy } = await site(HOME)
  // Asking where the film stopped plays nothing.
  await tvReads(AWAY)
  await siteSaves(HOME)
  await tvSaves(AWAY)
  expect(await status(proxy!)).toBe(409)
  later(2 * MINUTE)
  expect(await status(proxy!)).toBe(200)

  const again = await site(HOME)
  later(2 * MINUTE)
  await tvReads(AWAY)
  expect(await status(again.proxy!)).toBe(200)
})

test("a browser of the Casa's shared access counts too", async () => {
  const { engine, site, tv } = await casa(useFixture(), 'casa')
  const { casa: shared, playing, cookie } = await casaBrowser(engine)
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  const asked = { ...playing, ...page, ...stepped }
  const played = await read(await shared('resolver', asked))
  const mine = { cookie }
  await tv(AWAY)
  // Without Nginx in front it has a network of its own.
  expect((await video(played.proxy!, 'local', mine)).status).toBe(409)
  later(2 * MINUTE)
  await read(await shared('resolver', asked))
  vi.mocked(owners.currentActor).mockResolvedValue(tvOwner)
  const { proxy } = await site(HOME)
  expect(await status(proxy!)).toBe(409)
  later(2 * MINUTE)
  vi.mocked(owners.currentActor).mockResolvedValue(null)
  const { revisions } = await read(await shared('posicao', playing))
  const position = { position: 5000, revisions }
  expect((await shared('posicao', { ...playing, ...position })).status).toBe(
    200,
  )
  vi.mocked(owners.currentActor).mockResolvedValue(tvOwner)
  expect(await status(proxy!)).toBe(409)
})

test('a list of sources plays nothing', async () => {
  const { site, tv } = await casa(useFixture(), 'casa')
  const { proxy } = await site(HOME)
  await tv(AWAY, { list: true })
  expect(await status(proxy!)).toBe(200)
})

test('a video that started goes on when another network plays on the key later', async () => {
  const { site, tv, tvSaves } = await casa(useFixture(), 'casa')
  const { proxy } = await site(HOME)
  expect(await status(proxy!)).toBe(200)
  await tv(AWAY)
  await tvSaves(AWAY)
  expect(await status(proxy!)).toBe(200)
  // One that did not start yet waits.
  const second = await site(HOME)
  expect(await status(second.proxy!)).toBe(409)
})

test.each<Whose>(['casa', 'finder'])(
  'a video nobody read for 2 minutes starts again, only while no other network plays on the key (%s key)',
  async (whose) => {
    const { site, tv } = await casa(useFixture(), whose)
    const { proxy } = await site(HOME)
    expect(await status(proxy!)).toBe(200)
    later(2 * MINUTE - 1)
    await tv(AWAY)
    expect(await status(proxy!)).toBe(200)
    later(MINUTE)
    await tv(AWAY)
    later(MINUTE)
    expect(await status(proxy!)).toBe(409)
    // Asking again is no read of it.
    expect(await status(proxy!)).toBe(409)
    later(MINUTE)
    expect(await status(proxy!)).toBe(200)
  },
)

test('a video nobody read for 2 minutes waits while the path rests', async () => {
  const { site, rd } = await casa(useFixture(), 'casa')
  const { proxy } = await site()
  expect(await status(proxy!)).toBe(200)
  const refused = (await site()).proxy!
  await rd.readsOver()
  rd.hooks.set('read', () => new Response('no', { status: 403 }))
  expect(await status(refused)).toBe(502)
  rd.hooks.clear()
  later(2 * MINUTE)
  const asked = rd.reads.length
  expect(await status(proxy!)).toBe(503)
  expect(rd.reads).toHaveLength(asked)
  later(28 * MINUTE)
  expect(await status(proxy!)).toBe(200)
})

test('bytes still on their way count as reading the video', async () => {
  const { site, tv, rd } = await casa(useFixture(), 'casa')
  const { proxy } = await site()
  await rd.readsOver()
  rd.hooks.set(
    'read',
    () =>
      new Response(
        new ReadableStream({
          pull: (to) => to.enqueue(new Uint8Array(8)),
        }),
      ),
  )
  const film = (await video(proxy!)).body!.getReader()
  for (let minute = 0; minute < 3; minute++) {
    later(MINUTE)
    await film.read()
  }
  await tv(AWAY)
  expect(await status(proxy!)).toBe(200)
  await film.cancel()
})

test.each<Whose>(['casa', 'finder'])(
  'a page that plays from a link it kept counts, though the answer opens no file (%s key)',
  async (whose) => {
    const { site, tv, tvSaves } = await casa(useFixture(), whose)
    const { debridRef } = await tv(AWAY)
    later(30 * MINUTE)
    const { proxy } = await site(HOME)
    const none = { manual: true, expectedFile: 'f'.repeat(64) }
    const replays = async (body: object) => {
      const { url } = await tv(AWAY, { ...none, ...body })
      expect(url).toBeUndefined()
      return status(proxy!)
    }
    expect(await replays({ keptRef: 'another' })).toBe(200)
    later(2 * MINUTE)
    // A list plays nothing.
    await tv(AWAY, { list: true, keptRef: debridRef })
    expect(await status(proxy!)).toBe(200)
    later(2 * MINUTE)
    expect(await replays({ keptRef: debridRef })).toBe(409)
    later(2 * MINUTE)
    await tvSaves(AWAY)
    expect(await status(proxy!)).toBe(409)
  },
)

test.each([403, 503])(
  'a %s from Real-Debrid rests the path for 30 minutes, and never the key',
  async (refusal) => {
    const { site, tv, rd } = await casa(useFixture(), 'casa')
    const running = (await site()).proxy!
    expect(await status(running)).toBe(200)
    const { proxy } = await site()
    await rd.readsOver()
    rd.hooks.set('read', () => new Response('no', { status: refusal }))
    expect(await status(proxy!)).toBe(502)
    expect(logged).toContain(`Finder video proxy real-debrid status ${refusal}`)
    rd.hooks.clear()

    // The key plays as before, here and on the TV.
    const played = { status: 200, url: 'https://cdn.example/a1.mkv' }
    expect(await tv(HOME)).toMatchObject(played)
    const next = await site()
    expect(next).toMatchObject(played)
    const asked = rd.reads.length
    expect(await status(next.proxy!)).toBe(503)
    expect(await status(proxy!)).toBe(503)
    expect(rd.reads).toHaveLength(asked)
    expect(logged).toContain('Finder video proxy real-debrid resting')
    // What already plays goes on.
    expect(await status(running)).toBe(200)

    later(30 * MINUTE - 1)
    expect(await status(next.proxy!)).toBe(503)
    later(1)
    expect(await status(next.proxy!)).toBe(200)
  },
)

test('the proxy preserves a legal restriction without forwarding the host body', async () => {
  const { site, rd } = await casa(useFixture(), 'casa')
  const { proxy } = await site()
  await rd.readsOver()
  rd.hooks.set('read', () => new Response('private', { status: 451 }))
  const reply = await video(proxy!, HOME)
  expect(reply.status).toBe(451)
  expect(await reply.text()).toBe('')
})

test('any other failure of the link rests nothing', async () => {
  const { site, rd } = await casa(useFixture(), 'casa')
  const { proxy } = await site()
  await rd.readsOver()
  rd.hooks.set('read', () => new Response('no', { status: 404 }))
  expect(await status(proxy!)).toBe(502)
  rd.hooks.clear()
  expect(await status(proxy!)).toBe(200)
})
