import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { closeCheckEntries } from '../../server/check-entries'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { forgetOutsideFailures } from '../../server/outside-failure'
import { playbackFile } from '../../server/playback-file'
import { forgetPreparations, LIMITS } from '../../server/preparation'
import {
  debridCasa,
  type Answer,
  type File,
  type Service,
} from '../../test/debrid-casa'
import type { Preparation } from '../../test/preparation'
import { fileSources } from '../ui/tv-page/sources'
import type { Preparing } from '@filmes/finder/preparation-words'
import type { SourceDetail } from '@filmes/finder/source-details'
import { hashOf, rejected } from '../../test/real-debrid'
import { refusedBy } from '../../test/torbox'

// A file that the debrid has to download, in the language she asks for (#4669):
// it comes after what is ready in that language, and before any other one.

const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const urlOf = (letter: string) => `https://cdn.example/${letter}/film/0`
/** What the app and the page of a computer ask, and what a TV's page and Cast
 * do, which have no steps. */
const NEW = { audio: 'pt-BR', waits: true }
const STEPPED = { ...NEW, step: true, failedFiles: [] as string[] }
const PLAIN = { ...NEW, failedFiles: [] as string[] }
const without = (...letters: string[]) => ({
  ...STEPPED,
  failedFiles: letters.map(idOf),
})
const preparing = (letter: string) => ({
  status: 202,
  advance: { fileId: idOf(letter), reason: 'preparing', remaining: 0 },
})
const PREPARING = { status: 409, error: 'preparing' }
const plays = (letter: string) => ({ status: 200, url: urlOf(letter) })

const file =
  (words: string) =>
  (height: number, more: File = {}): File => ({
    name: `${words} ${height}p`,
    filename: `${height}p.mkv`,
    ...more,
  })
const pt = file('Filme Dublado')
const en = file('Film English')
const ready = { cached: true }

let made = 0
beforeEach(() => {
  made++
  const logged: string[] = []
  forgetKeyFailures()
  forgetOutsideFailures()
  forgetPreparations()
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
    if (logged.some((line) => /fake-|SECRET|Film/.test(line)))
      throw new Error('a key, a title or a message in the log')
  })
})
const casa = (
  fixture: Fixture,
  files: Record<string, File>,
  services: Service[] = ['torbox'],
) => debridCasa(fixture, services, Object.entries(files), `preparing-${made}`)

test.each([
  ['the only key', ['torbox']],
  ['the first of two', ['torbox', 'real-debrid']],
] as [string, Service[]][])(
  'the file in her language is waited for while English is ready, and plays once it is there: TorBox is %s',
  async (_, services) => {
    const { box, device } = await casa(
      useFixture(),
      { a: en(1080, ready), b: pt(1080) },
      services,
    )
    expect(await device(STEPPED)).toMatchObject(preparing('b'))
    for (const step of ['queued', 10, 60] as const) {
      box.prepares('b', step)
      expect(await device(STEPPED)).toMatchObject(preparing('b'))
      expect(await device(PLAIN)).toMatchObject(PREPARING)
    }
    box.prepares('b', 'ready')
    expect(await device(STEPPED)).toMatchObject(plays('b'))
    expect(await device(PLAIN)).toMatchObject(plays('b'))
    expect(box.fetched).toEqual(['b'])
  },
)

/** What an anime sends (#4203): dubbed, the language of her subtitles, here
 * Spanish; and subtitled, the original, which the server knows. */
const DUBBED = { ...STEPPED, audio: 'es' }
const SUBTITLED = { ...STEPPED, audio: 'original' }
/** The show of the fixture was made in Portuguese. */
const ORIGINAL = 'Anime Portuguese'
const episodeOf = (episode: number) => ({
  film: 'tt9050703',
  season: 1,
  episode,
  episodeId: `tt905073${episode}`,
})

test.each([
  ['dubbed', DUBBED, 'Anime Spanish', [ORIGINAL, 'Anime English']],
  ['subtitled', SUBTITLED, ORIGINAL, ['Anime Spanish', 'Anime English']],
] as const)(
  'a season of an anime, %s, is waited for with other voices ready, and downloaded once for its episodes',
  async (_, asks, voice, others) => {
    const { box, device } = await casa(useFixture(), {
      a: { ...ready, name: `${others[0]} 1080p` },
      b: {
        name: `${voice} S01 1080p`,
        files: { 0: 'Anime.S01E01.mkv', 1: 'Anime.S01E02.mkv' },
      },
      c: { ...ready, name: `${others[1]} 1080p` },
    })
    // The addon says which file of the season each episode is.
    const answers = fetch
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const answer = await answers(input, init)
      if (new URL(input).host !== 'torrentio.test') return answer
      const at = Number(/:1:(\d)/.exec(decodeURIComponent(input))![1]) - 1
      const { streams } = (await answer.json()) as {
        streams: { infoHash: string }[]
      }
      return Response.json({
        streams: streams.map((stream) =>
          stream.infoHash === hashOf('b')
            ? {
                ...stream,
                fileIdx: at,
                behaviorHints: { filename: `Anime.S01E0${at + 1}.mkv` },
              }
            : stream,
        ),
      })
    })
    const waited = (at: number) => ({
      status: 202,
      advance: {
        fileId: playbackFile({ hash: hashOf('b'), index: at }),
        reason: 'preparing',
      },
    })
    const first = { ...asks, ...episodeOf(1) }
    const second = { ...asks, ...episodeOf(2) }
    expect(await device(first)).toMatchObject(waited(0))
    box.prepares('b', 10)
    expect(await device(first)).toMatchObject(waited(0))
    expect(await device(second)).toMatchObject(waited(1))
    box.prepares('b', 'ready')
    expect(await device(first)).toMatchObject({
      status: 200,
      url: 'https://cdn.example/b/film/0',
    })
    expect(await device(second)).toMatchObject({
      status: 200,
      url: 'https://cdn.example/b/film/1',
    })
    expect(box.fetched).toEqual(['b'])
  },
)

test('what is ready in her language, though smaller, plays before anything is downloaded', async () => {
  const { box, device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(2160),
    c: pt(480, ready),
  })
  expect(await device(STEPPED)).toMatchObject(plays('c'))
  expect(await device(PLAIN)).toMatchObject(plays('c'))
  expect(box.fetched).toEqual([])
  // It broke in the player.
  expect(await device(without('c'))).toMatchObject(preparing('b'))
  expect(box.fetched).toEqual(['b'])
})

const EVERY = {
  a: en(2160),
  b: en(720, ready),
  c: pt(2160),
  d: pt(720),
  e: pt(480, ready),
  f: en(1080, ready),
  1: pt(1080),
  2: pt(480),
}
test.each([
  ['Automática', {}, 'ec1d2fba'],
  [
    '720p picked now',
    { exactQuality: 720, anyAudio: true, marksAudio: true },
    'ed21cbfa',
  ],
  // The heights above one kept from another play go down from the highest.
  ['720p kept from another play', { exactQuality: 720 }, 'ed2c1bfa'],
])(
  'with %s, each language has what is ready and then what has to be downloaded',
  async (_, asked, order) => {
    const { device } = await casa(useFixture(), EVERY)
    const { sourceDetails = [] } = await device({
      ...STEPPED,
      ...asked,
      sources: true,
      check: true,
    })
    expect(sourceDetails.map(({ fileId }) => fileId)).toEqual(
      order.split('').map(idOf),
    )
    // The players leave these out of what they prepare side by side.
    expect(
      sourceDetails.filter((one) => one.toFetch).map(({ fileId }) => fileId),
    ).toEqual(
      order
        .split('')
        .filter((one) => 'acd12'.includes(one))
        .map(idOf),
    )
  },
)

test.each([
  ['refuses to add it', 'DOWNLOAD_TOO_LARGE'],
  ['gives it up', undefined],
])(
  'when TorBox %s, the next in her language has its turn, and then English',
  async (_, code) => {
    const { box, device } = await casa(useFixture(), {
      a: en(1080, ready),
      b: pt(1080),
      c: pt(720),
    })
    if (code) box.hooks.set('torrents/createtorrent', refusedBy(400, code))
    else for (const one of ['b', 'c']) box.prepares(one, 'refused')
    const refused = (letter: string) => ({
      advance: { fileId: idOf(letter), reason: 'no_source' },
    })
    expect(await device(STEPPED)).toMatchObject(refused('b'))
    expect(await device(without('b'))).toMatchObject(refused('c'))
    box.hooks.clear()
    expect(await device(without('b', 'c'))).toMatchObject(plays('a'))
  },
)

test('who has no steps gets past two refused downloads in one request', async () => {
  const { box, device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(1080),
    c: pt(720),
  })
  for (const one of ['b', 'c']) box.prepares(one, 'refused')
  expect(await device(PLAIN)).toMatchObject(plays('a'))
})

test('with "Só estes", her first language is waited for though the second is ready', async () => {
  const { box, device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(1080),
  })
  const acceptedAudio = ['pt-BR', 'en']
  expect(await device({ ...STEPPED, acceptedAudio })).toMatchObject(
    preparing('b'),
  )
  expect(await device({ ...PLAIN, acceptedAudio })).toMatchObject(PREPARING)
  expect(box.fetched).toEqual(['b'])
  box.prepares('b', 'refused')
  expect(await device({ ...PLAIN, acceptedAudio })).toMatchObject(plays('a'))
})

test('the ceiling holds, and the language she asks for now is the one that counts', async () => {
  const { box, device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(2160),
  })
  for (const asked of [
    { maxResolution: 1080 },
    { requestedAudio: 'en' },
    // "Assistir em outro idioma" ends the wait.
    { avoidAudio: 'pt-BR' },
    // The row "só em inglês" of the quality list.
    { audio: 'en', exactQuality: 1080, anyAudio: true, marksAudio: true },
  ])
    expect(await device({ ...STEPPED, ...asked })).toMatchObject(plays('a'))
  expect(box.fetched).toEqual([])
})

test('a voice she picked has no other language after it', async () => {
  const { box, device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(1080),
  })
  box.prepares('b', 'refused')
  const voice = { ...PLAIN, requestedAudio: 'pt-BR' }
  expect(await device(voice)).toMatchObject({ status: 404 })
})

test('the last file she saw, in English, does not end the wait unless she picked it', async () => {
  const { device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(1080),
  })
  const last = { ...STEPPED, preferredFile: idOf('a') }
  expect(await device(last)).toMatchObject(preparing('b'))
  expect(await device({ ...last, pickedFile: true })).toMatchObject(plays('a'))
})

test('a Download, which says no language, takes what is ready as before', async () => {
  const { box, device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(1080),
  })
  expect(await device({})).toMatchObject(plays('a'))
  expect(box.fetched).toEqual([])
})

const LOOK_MS = 10_000
type Device = (body: object) => Promise<Answer>
/** Looks every 10 s, as a player that waits, until the answer is another one. */
async function waitsFor(device: Device, body: object, most = 400) {
  for (let look = 0; look < most; look++) {
    const answer = await device(body)
    const waits =
      answer.error === 'preparing' || answer.advance?.reason === 'preparing'
    const unknown = answer.unknown ?? answer.advance?.unknown
    if (!waits || unknown) return { ms: look * LOOK_MS, unknown, ...answer }
    vi.setSystemTime(Date.now() + LOOK_MS)
  }
  throw new Error('it never ends')
}

/** Portuguese to download and English ready, through each service. */
const downloads = async (fixture: Fixture, service: Service) => {
  const { box, rd, device } = await casa(
    fixture,
    {
      a: en(1080, { ...ready, held: true }),
      b: pt(1080, { neverReady: true }),
    },
    [service],
  )
  const debrid = service === 'torbox' ? box : rd
  return {
    device: device as Device,
    prepares: (step: Preparation) => debrid.prepares('b', step),
    hooks: debrid.hooks,
    looks: service === 'torbox' ? 'torrents/myitem' : 'torrents/info/T1',
    urls: (letter: string) =>
      service === 'torbox'
        ? urlOf(letter)
        : `https://cdn.example/${letter}1.mkv`,
  }
}
const SERVICES: Service[] = ['torbox', 'real-debrid']

test.each(SERVICES)(
  '%s: one that does not move for 3 minutes gives its turn to the next, and one that moves is waited for',
  async (service) => {
    const { device, prepares, urls } = await downloads(useFixture(), service)
    await device(STEPPED)
    for (let percent = 1; percent < 60; percent++) {
      prepares(percent)
      expect(await device(STEPPED)).toMatchObject(preparing('b'))
      // Each step just before the limit: two hours and a half in all.
      for (let at = 0; at < LIMITS.stoppedMs - LOOK_MS; at += 5 * LOOK_MS) {
        vi.setSystemTime(Date.now() + 5 * LOOK_MS)
        await device(STEPPED)
      }
    }
    prepares('stopped')
    const { ms, advance } = await waitsFor(device, STEPPED)
    expect(ms).toBe(LIMITS.stoppedMs)
    expect(advance).toMatchObject({ fileId: idOf('b'), slow: true })
    // The same for who has no steps, with English in the same answer.
    expect(await device(PLAIN)).toMatchObject({
      url: urls('a'),
      failures: { [idOf('b')]: 'file_stalled' },
    })
  },
)

test.each(SERVICES)('%s: the queue has 10 minutes', async (service) => {
  const { device, prepares, urls } = await downloads(useFixture(), service)
  await device(PLAIN)
  prepares('queued')
  expect(await waitsFor(device, PLAIN)).toMatchObject({
    ms: LIMITS.queuedMs,
    url: urls('a'),
  })
})

test.each(SERVICES)(
  '%s: looks that fail are no stop, and when nobody can tell she is asked, never given English',
  async (service) => {
    const { device, prepares, hooks, looks, urls } = await downloads(
      useFixture(),
      service,
    )
    await device(PLAIN)
    prepares(10)
    // One look between two good ones.
    const down = () => rejected(503, 25)
    hooks.set(looks, down)
    expect(await device(PLAIN)).toMatchObject(PREPARING)
    hooks.clear()
    prepares(20)
    expect(await device(PLAIN)).toMatchObject(PREPARING)
    hooks.set(looks, down)
    for (const body of [PLAIN, STEPPED]) {
      const asked = await waitsFor(device, body)
      expect(asked).toMatchObject({ ms: LIMITS.withoutNewsMs, unknown: true })
      expect(asked.fileId ?? asked.advance?.fileId).toBe(idOf('b'))
    }
    hooks.clear()
    // "Próxima fonte": she asks for what comes after it, in any language.
    expect(await device(without('b'))).toMatchObject({ url: urls('a') })
  },
)

const APART_MS = 70_000
/** Looks further apart than a minute, as with a network that comes and goes. */
async function spaced(device: Device, body: object) {
  for (let ms = 0; ms <= 60 * 60_000; ms += APART_MS) {
    const answer = await device(body)
    const unknown = answer.unknown ?? answer.advance?.unknown
    const said = answer.error ?? answer.advance?.reason
    if (said !== 'preparing' || unknown) return { ms, said, unknown }
    vi.setSystemTime(Date.now() + APART_MS)
  }
  throw new Error('it never ends')
}
const ASKED = { ms: 2 * APART_MS, said: 'preparing', unknown: true }
test.each(
  SERVICES.flatMap((service) =>
    (['queued', 'stopped', 'down'] as const).map((how) => ({ service, how })),
  ),
)(
  '$service, $how: with looks over a minute apart she is asked, and has the same time again once she says so',
  async ({ service, how }) => {
    const { device, prepares, hooks, looks } = await downloads(
      useFixture(),
      service,
    )
    for (const [name, body] of Object.entries({ PLAIN, STEPPED })) {
      const play = { ...body, play: `${name}-${service}` }
      await device({ ...play, pressed: true })
      prepares(10)
      expect(await device(play)).toMatchObject(
        name === 'PLAIN' ? PREPARING : preparing('b'),
      )
      if (how === 'down') hooks.set(looks, () => rejected(503, 25))
      else prepares(how)
      expect(await spaced(device, play)).toEqual(ASKED)
      // The answer may be lost: only she starts the times again.
      expect(await spaced(device, play)).toEqual({ ...ASKED, ms: 0 })
      await device({ ...play, pressed: true })
      vi.setSystemTime(Date.now() + APART_MS)
      expect(await spaced(device, play)).toEqual({ ...ASKED, ms: APART_MS })
      hooks.clear()
    }
  },
)

/** What a TV's page and Cast send, by their own code, to this server: the looks at
 * the next file of the list, or at the one that she picked. */
function tvFiles(device: Device, play: string) {
  /** Whether the next one never gets here, or its answer never gets back. */
  let loses: 'the look' | 'its answer' | undefined
  const ask = async (_: string, body: object) => {
    // As JSON takes it over: a field that is undefined is not there.
    const sent = (await Response.json(body).json()) as object
    const lost = loses
    loses = undefined
    if (lost === 'the look') return null
    const { status, ...said } = await device(sent)
    return lost ? null : { status, body: said }
  }
  const files = fileSources(ask, { audio: 'pt-BR', pressed: true, play })
  const said = (look: Preparing | undefined) =>
    look && (look.unknown ? 'asked' : look.unsure ? 'unsure' : 'waits')
  const picks = { next: 2, fileId: idOf('b') } as SourceDetail
  return {
    lose: (what: NonNullable<typeof loses>) => void (loses = what),
    list: {
      async look() {
        const next = await files.next()
        return said('error' in next ? next.preparing : undefined)
      },
      again: () => files.again!(),
    },
    // Each press is a pick of its own.
    pick: (() => {
      let press = new AbortController()
      return {
        async look() {
          await files.pick(picks, undefined, press, true)
          return said(files.look!())
        },
        again: () => void (press = new AbortController()),
      }
    })(),
  }
}
test.each(
  SERVICES.flatMap((service) =>
    (['list', 'pick'] as const).map((what) => ({ service, what })),
  ),
)(
  '$service, $what: "Tentar novamente" on a TV has all of the time again, once for each press',
  async ({ service, what }) => {
    const { device, prepares } = await downloads(useFixture(), service)
    const tv = tvFiles(device, `tv-${what}-${service}`)[what]
    const untilAsked = async () => {
      for (let looks = 1; looks < 100; looks++) {
        if ((await tv.look()) === 'asked') return looks
        vi.setSystemTime(Date.now() + APART_MS)
      }
      return 'never'
    }
    await tv.look()
    prepares(10)
    expect(await tv.look()).toBe('waits')
    prepares('queued')
    expect(await untilAsked()).toBe(3)
    for (let press = 0; press < 2; press++) {
      tv.again()
      expect(await untilAsked()).toBe(3)
    }
  },
)

test.each(
  (['list', 'pick'] as const).flatMap((what) =>
    (['the look', 'its answer'] as const).map((lost) => ({ what, lost })),
  ),
)(
  '$what: her press on a TV counts also when $lost is lost',
  async ({ what, lost }) => {
    const { device, prepares } = await downloads(useFixture(), 'torbox')
    const { lose, ...tv } = tvFiles(device, `lost-${what}-${lost.length}`)
    const looks: (string | undefined)[] = []
    const look = async (after: number) => {
      looks.push(await tv[what].look())
      vi.setSystemTime(Date.now() + after)
    }
    await look(LOOK_MS)
    prepares(10)
    await look(LOOK_MS)
    prepares('queued')
    while (looks.at(-1) !== 'asked') await look(APART_MS)
    looks.length = 0
    tv[what].again()
    lose(lost)
    await look(LOOK_MS)
    // From the first that is answered, all of the time.
    for (let at = 0; at < 3; at++) await look(APART_MS)
    expect(looks).toEqual([undefined, 'waits', 'waits', 'asked'])
  },
)

/** In looks. */
const NINE_MINUTES = (9 * 60_000) / LOOK_MS
/** The looks of each player at a download at which bytes come in and the percentage
 * stays where it is, until she is asked; `pressed` as each says it. */
const PLAYERS = {
  'the app and the site': (device: Device, play: string) => {
    let pressed: true | string = true
    return {
      again: () => void (pressed = true),
      async look() {
        const { advance } = await device({ ...STEPPED, play, pressed })
        pressed = advance!.fileId
        return advance!.unknown ? 'asked' : advance!.reason
      },
    }
  },
  "a TV's page and Cast": (device: Device, play: string) => {
    const { list } = tvFiles(device, play)
    return {
      again: list.again,
      async look() {
        const said = await list.look()
        return said === 'waits' ? 'preparing' : said
      },
    }
  },
}
test.each(
  SERVICES.flatMap((service) =>
    (Object.keys(PLAYERS) as (keyof typeof PLAYERS)[]).map((player) => ({
      service,
      player,
    })),
  ),
)(
  '$service, $player: bytes that bring no new percentage have her asked after 10 minutes, after each press, and nothing in English starts',
  async ({ service, player }) => {
    const { device, prepares } = await downloads(useFixture(), service)
    const tv = PLAYERS[player](device, `bytes-${player.length}-${service}`)
    await tv.look()
    prepares(10)
    /** How long the player looked before she was asked. */
    const waits = async () => {
      const began = Date.now()
      for (;;) {
        const said = await tv.look()
        if (said !== 'preparing') return [said, Date.now() - began]
        vi.setSystemTime(Date.now() + LOOK_MS)
      }
    }
    expect(await waits()).toEqual(['asked', LIMITS.stageMs])
    for (let press = 0; press < 2; press++) {
      tv.again()
      expect(await waits()).toEqual(['asked', LIMITS.stageMs])
    }
    // It goes on by itself once the percentage does, each 9 minutes, for longer
    // than all of that.
    tv.again()
    for (let look = 0; look < 6 * NINE_MINUTES; look++) {
      if (look % NINE_MINUTES === 0) prepares(11 + look / NINE_MINUTES)
      expect(await tv.look()).toBe('preparing')
      vi.setSystemTime(Date.now() + LOOK_MS)
    }
  },
)

test.each(SERVICES)(
  '%s: a TV that says at every look that she picked the file has the same times',
  async (service) => {
    const { device, prepares } = await downloads(useFixture(), service)
    const pick = { ...PLAIN, manual: true, from: 1, pressed: true }
    const body = { ...pick, expectedFile: idOf('b'), play: `picks-${service}` }
    expect(await device(body)).toMatchObject(PREPARING)
    prepares(10)
    const looks = { ...body, waiting: true }
    await device(looks)
    prepares('stopped')
    expect((await waitsFor(device, looks)).ms).toBe(LIMITS.stoppedMs)
  },
)

test.each(SERVICES)(
  '%s: the same looks go on for as long as the file comes in',
  async (service) => {
    const { device, prepares } = await downloads(useFixture(), service)
    const play = { ...STEPPED, play: `moves-${service}` }
    await device({ ...play, pressed: true })
    for (let percent = 1; percent < 60; percent++) {
      prepares(percent)
      expect(await device(play)).toMatchObject(preparing('b'))
      vi.setSystemTime(Date.now() + APART_MS)
    }
  },
)

test.each(SERVICES)(
  '%s: a file given up on, or taken out of the account, ends the wait or is asked for once more',
  async (service) => {
    const { device, prepares, urls } = await downloads(useFixture(), service)
    await device(PLAIN)
    prepares('cancelled')
    expect(await device(PLAIN)).toMatchObject(PREPARING)
    prepares('refused')
    expect(await device(PLAIN)).toMatchObject({ url: urls('a') })
  },
)

test('a download goes on with the key that has it, whatever becomes of the other or of their order', async () => {
  const { box, rd, device, reorder } = await casa(
    useFixture(),
    { b: pt(1080, { neverReady: true }) },
    ['torbox', 'real-debrid'],
  )
  // TorBox has no room, and Real-Debrid downloads it.
  box.hooks.set('torrents/createtorrent', refusedBy(403, 'ACTIVE_LIMIT'))
  expect(await device(STEPPED)).toMatchObject(preparing('b'))
  box.hooks.clear()
  const added = () => rd.log.filter((path) => path === 'torrents/addMagnet')
  for (const order of [['torbox'], ['real-debrid', 'torbox']] as Service[][]) {
    if (order.length > 1) await reorder(...order)
    expect(await device(STEPPED)).toMatchObject(preparing('b'))
  }
  // Nobody asked for a while, which the server forgets.
  forgetPreparations()
  expect(await device(STEPPED)).toMatchObject(preparing('b'))
  expect(added()).toHaveLength(1)
  expect(box.fetched).toEqual([])
})

test('two devices, a retry and an hour of waiting ask for one download', async () => {
  for (const service of SERVICES) {
    made++
    const { box, rd, device, site } = await casa(
      useFixture(),
      { b: pt(1080, { neverReady: true }) },
      [service],
    )
    await Promise.all([device(STEPPED), device(PLAIN), site(STEPPED)])
    for (let hour = 0; hour < 3; hour++) {
      vi.setSystemTime(Date.now() + 40 * 60_000)
      await device(STEPPED)
    }
    const added = rd.log.filter((path) => path === 'torrents/addMagnet')
    expect(added.length + box.fetched.length).toBe(1)
  }
})

/** A file that a Chromecast plays as it is. */
const mp4 = { filename: 'H264.AAC.mp4' }
/** What the Chromecast asks as it takes a title over: it has no steps. */
const CAST = {
  ...PLAIN,
  pressed: true,
  capabilities: {
    cast: true,
    skipUnplayable: true,
    nativeContainers: ['mp4'],
    video: ['H.264'],
    audio: [],
  },
}
test.each(
  (['site', 'device'] as const).flatMap((from) =>
    (
      [
        ['real-debrid'],
        ['torbox'],
        ['real-debrid', 'torbox'],
        ['torbox', 'real-debrid'],
      ] as Service[][]
    ).map((services) => ({ from, services })),
  ),
)(
  'a play that goes from the $from to a Chromecast while its file is downloaded waits for that one: $services',
  async ({ from, services }) => {
    const { box, rd, ...asks } = await casa(
      useFixture(),
      {
        a: en(1080, { ...ready, ...mp4, held: true }),
        b: pt(1080, { ...mp4, neverReady: true }),
        c: pt(720, { ...mp4, neverReady: true }),
      },
      services,
    )
    const pressed = { ...STEPPED, pressed: true }
    expect(await asks[from](pressed)).toMatchObject(preparing('b'))
    const downloads = () =>
      [...rd.torrents].filter(([, { status }]) => status === 'downloading')
        .length + box.fetched.length
    expect(downloads()).toBe(1)
    for (const now of [CAST, { ...CAST, pressed: idOf('b') }])
      expect(await asks.site(now)).toMatchObject({
        ...PREPARING,
        fileId: idOf('b'),
      })
    expect(downloads()).toBe(1)
    rd.prepares('b', 'ready')
    box.prepares('b', 'ready')
    expect(await asks.site(CAST)).toMatchObject({
      status: 200,
      fileId: idOf('b'),
    })
    expect(downloads()).toBe(services[0] === 'torbox' ? 1 : 0)
  },
)

test('when Real-Debrid has to download the first, one of the next in her language that is ready plays', async () => {
  const { rd, device } = await casa(
    useFixture(),
    {
      a: en(2160, { held: true }),
      b: pt(1080, { neverReady: true }),
      c: pt(720, { neverReady: true }),
      d: pt(480),
    },
    ['real-debrid'],
  )
  expect(await device(STEPPED)).toMatchObject({
    url: 'https://cdn.example/d1.mkv',
  })
  // What was only asked about is out of the account.
  await vi.waitFor(() =>
    expect([...rd.torrents.values()].map(({ hash }) => hash[0])).toEqual([
      'a',
      'b',
      'd',
    ]),
  )
})

test('with none ready the first is waited for, and no other is asked about again', async () => {
  const files = ['b', 'c', 'd', 'e', '1', '2', '3']
  const { rd, device } = await casa(
    useFixture(),
    {
      a: en(1080, { held: true }),
      ...Object.fromEntries(
        files.map((one, i) => [one, pt(2160 - i, { neverReady: true })]),
      ),
    },
    ['real-debrid'],
  )
  const added = () =>
    rd.log.filter((path) => path === 'torrents/addMagnet').length
  expect(await device(STEPPED)).toMatchObject(preparing('b'))
  // Five in all.
  expect(added()).toBe(5)
  for (let look = 0; look < 3; look++)
    expect(await device(STEPPED)).toMatchObject(preparing('b'))
  expect(added()).toBe(5)
})

/** An entry that somebody made by hand, with no file chosen in it. */
const byHand = (rd: { torrents: Map<string, object>; reuses: boolean }) => {
  rd.reuses = true
  rd.torrents.set('HERS', {
    hash: hashOf('b'),
    status: 'waiting_files_selection',
    selected: [],
  })
}
const touched = ({ log }: { log: string[] }) =>
  log.filter((path) => /^torrents\/(selectFiles|delete)/.test(path))

test('Play chooses the one file in an entry that was there with none, and never removes it', async () => {
  for (const neverReady of [false, true]) {
    made++
    const { rd, device } = await casa(
      useFixture(),
      { b: pt(1080, { neverReady }) },
      ['real-debrid'],
    )
    byHand(rd)
    const answer = await device({ ...STEPPED, pressed: true })
    expect(answer).toMatchObject(
      neverReady ? preparing('b') : { status: 200, fileId: idOf('b') },
    )
    expect(touched(rd)).toEqual(['torrents/selectFiles/HERS'])
    if (neverReady) rd.prepares('b', 'refused')
    await device({ ...STEPPED, pressed: idOf('b') })
    expect(touched(rd)).toEqual(['torrents/selectFiles/HERS'])
    expect(rd.torrents.has('HERS')).toBe(true)
  }
})

test.each([
  ['a play that starts by itself, or of an older client', {}],
  ['a press that led to another file', { pressed: idOf('c') }],
])('%s leaves that entry as it was', async (_, asked) => {
  const { rd, device } = await casa(useFixture(), { b: pt(1080) }, [
    'real-debrid',
  ])
  byHand(rd)
  expect(await device({ ...STEPPED, ...asked })).toMatchObject({
    advance: { fileId: idOf('b'), reason: 'no_source' },
  })
  expect(await device({ ...PLAIN, ...asked })).toMatchObject({ status: 404 })
  expect(touched(rd)).toEqual([])
})

test('a press covers the first file, and not the one that the play goes on to', async () => {
  const { rd, device } = await casa(
    useFixture(),
    { a: pt(2160), b: pt(1080) },
    ['real-debrid'],
  )
  byHand(rd)
  rd.hooks.set('torrents/selectFiles/T1', () => rejected(451, 35))
  // In one request, for who has no steps.
  expect(await device({ ...PLAIN, pressed: true })).toMatchObject({
    status: 451,
  })
  expect(touched(rd)).toEqual(['torrents/selectFiles/T1'])
  // And in the next one, for who has.
  await device({ ...without('a'), pressed: idOf('a') })
  expect(touched(rd)).toEqual(['torrents/selectFiles/T1'])
})

test.each([
  ['in steps', STEPPED],
  ['with no steps', PLAIN],
])(
  'with "Só estes", a press covers a file of her first language, and none of the next one: %s',
  async (_, body) => {
    const { rd, device } = await casa(
      useFixture(),
      { a: pt(1080), b: en(1080) },
      ['real-debrid'],
    )
    byHand(rd)
    rd.hooks.set('torrents/selectFiles/T1', () => rejected(451, 35))
    const asked = { ...body, acceptedAudio: ['pt-BR', 'en'] }
    await device({ ...asked, pressed: true })
    await device({ ...asked, failedFiles: [idOf('a')], pressed: idOf('a') })
    expect(touched(rd)).toEqual(['torrents/selectFiles/T1'])
  },
)

test('with "Só estes", a press with nothing in her first language covers a file of the next one', async () => {
  const { rd, device } = await casa(useFixture(), { b: en(1080) }, [
    'real-debrid',
  ])
  byHand(rd)
  const acceptedAudio = ['pt-BR', 'en']
  expect(
    await device({ ...PLAIN, acceptedAudio, pressed: true }),
  ).toMatchObject({ status: 200, fileId: idOf('b') })
  expect(touched(rd)).toEqual(['torrents/selectFiles/HERS'])
})

test('an NZB that TorBox unpacks is waited for, and then she is asked: no other file starts by itself', async () => {
  const { box, device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(1080, { usenet: true }),
  })
  box.going = 'extracting'
  await device(PLAIN)
  expect(await waitsFor(device, PLAIN)).toMatchObject({
    ms: LIMITS.stageMs,
    unknown: true,
  })
})
