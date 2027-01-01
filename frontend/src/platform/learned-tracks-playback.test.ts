import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  closeFileTracks,
  knownTracks,
  recordTracks,
} from '../../server/file-tracks'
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
import { hashOf, realDebrid, type Listed } from '../../test/real-debrid'
import { tvPairing, tvRequest } from './households'

// What the play of any client teaches the server of the file it opened, and
// what the next play does with it (#5010).

const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
/** What the players send: one file at a time, in German. */
const german = { step: true, failedFiles: [] as string[], audio: 'de' }
const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const linkOf = (letter: string) => `https://cdn.example/${letter}1.mkv`
const known = (letter: string) => knownTracks([idOf(letter)]).get(idOf(letter))

type Answer = { status: number; url?: string }

let logged: string[]
/** A key of its own for each test: the server remembers what it added. */
let made = 0
beforeEach(() => {
  logged = []
  made++
  forgetKeyFailures()
  forgetOutsideFailures()
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  onTestFinished(() => {
    vi.restoreAllMocks()
    closeFileTracks()
    if (logged.some((line) => /fake-|Filme|cdn\.example|bruno/.test(line)))
      throw new Error('a key, a title, a link or a name in the log')
  })
})

/** Two files whose listings say German, and only the second has it. */
const mislabelled: [string, Listed][] = [
  ['a', { name: 'Filme 1080p German', language: 'eng' }],
  ['b', { name: 'Filme 720p German', quality: '720p', language: 'ger' }],
]

/** Bruno's Casa with Real-Debrid, whose account holds the `files`. */
async function casa(fixture: Fixture, files: [string, Listed][]) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  await saveDebrid(engine, 'real-debrid', `fake-learn-${made}`)
  const rd = realDebrid(files)
  for (const [letter] of files)
    rd.torrents.set(`KEPT${letter}`, {
      hash: hashOf(letter),
      status: 'downloaded',
      selected: [1],
    })
  const read = async (answer: Response): Promise<Answer> => ({
    status: answer.status,
    ...((await answer.json()) as object),
  })
  const app = async (body: object = german) =>
    read(await api('resolver', deviceToken, { ...film, ...body }))
  const page = async (body: object = german, signal?: AbortSignal) =>
    read(
      await tvRequest(
        new Request(`${tvOrigin}/api/tv/resolver`, {
          method: 'POST',
          signal,
          headers: { origin: tvOrigin },
          body: JSON.stringify({ ...film, browser: true, ...body }),
        }),
        'resolver',
        engine,
        tvPairing(),
        tvOrigin,
        tvOwner,
      ),
    )
  return { rd, app, page }
}

/** What each client says of itself. */
const phone = { context: { device: 'phone', network: 'unknown' } }
const tv = { context: { device: 'tv', network: 'unknown' } }
/** The TV's page and an old Chromecast open an MKV through a conversion. */
const receiver = (nativeContainers: string[]) => ({
  ...tv,
  capabilities: {
    video: ['H.264'],
    audio: [],
    nativeContainers,
    extension: false,
    convertLinks: true,
  },
})

test.each<[string, 'app' | 'page', object]>([
  ['a phone', 'app', phone],
  ['a TV', 'app', tv],
  ['a TV browser', 'page', receiver(['mp4', 'mkv'])],
  ['a Chromecast', 'page', receiver(['mp4'])],
])(
  'a file that lacks the language its listing names plays once on %s, and then no device is given it',
  async (_, client, about) => {
    const it = await casa(useFixture(), mislabelled)
    const first = await it[client]({ ...german, ...about })
    expect(first).toMatchObject({ status: 200, url: linkOf('a') })
    await vi.waitFor(() => expect(known('a')).toBeDefined())
    for (const next of [it.app, it.page])
      expect(await next()).toMatchObject({ status: 200, url: linkOf('b') })
  },
)

test('a file proved to lack the language she picked in the player is not given again, whatever its listing says', async () => {
  const { app } = await casa(useFixture(), mislabelled.slice(0, 1))
  const picked = { ...german, requestedAudio: 'de' }
  expect(await app(picked)).toMatchObject({ status: 200, url: linkOf('a') })
  await vi.waitFor(() => expect(known('a')).toBeDefined())
  expect(await app(picked)).toMatchObject({ status: 404 })
  // Without that choice it is still the last resort.
  expect(await app()).toMatchObject({ status: 200, url: linkOf('a') })
})

test('the app has its answer before the file is read, and the file is read once', async () => {
  const { rd, app } = await casa(useFixture(), mislabelled.slice(1))
  const release = rd.hold('read')
  expect(await app()).toMatchObject({ status: 200, url: linkOf('b') })
  expect(known('b')).toBeUndefined()
  release()
  await vi.waitFor(() => expect(known('b')).toMatchObject({ source: 'header' }))
  expect(await app()).toMatchObject({ status: 200, url: linkOf('b') })
  await rd.readsOver()
  expect(rd.reads).toEqual(['b'])
})

test('a failed read changes nothing for the app, and leaves only its kind in the log', async () => {
  const { rd, app } = await casa(useFixture(), mislabelled)
  rd.hooks.set('read', () => new Response(null, { status: 503 }))
  rd.hooks.set(
    'streaming/mediaInfos',
    () => new Response(null, { status: 503 }),
  )
  const first = await app()
  expect(first).toMatchObject({ status: 200, url: linkOf('a') })
  await vi.waitFor(() =>
    expect(logged).toContain('outside: real-debrid file start: status 503'),
  )
  expect(known('a')).toBeUndefined()
  expect(await app()).toMatchObject({ status: 200, url: linkOf('a') })
})

test('nothing that the client says of the tracks is kept', async () => {
  const { app } = await casa(useFixture(), mislabelled)
  const audioTracks = [{ language: 'de', codec: 'aac', channels: 2 }]
  await app({ ...german, tracks: { audio: audioTracks }, audioTracks })
  await vi.waitFor(() =>
    expect(known('a')).toMatchObject({
      source: 'header',
      audio: [{ language: 'en' }],
    }),
  )
})

test('a file picked by hand, now or the last time, opens though it lacks the language', async () => {
  const { app } = await casa(useFixture(), mislabelled)
  await app()
  await vi.waitFor(() => expect(known('a')).toBeDefined())
  const now = { manual: true, expectedFile: idOf('a'), next: 1 }
  const lastTime = { preferredFile: idOf('a'), pickedFile: true }
  for (const body of [now, lastTime])
    expect(await app({ ...german, ...body })).toMatchObject({
      status: 200,
      url: linkOf('a'),
    })
})

test('original only skips a falsely advertised dub before playback, including a replacement', async () => {
  const { app } = await casa(useFixture(), [
    ['a', { name: 'Filme 1080p Portuguese', language: 'eng' }],
    ['b', { name: 'Filme 720p', quality: '720p', language: 'por' }],
  ])
  const only = {
    step: true,
    failedFiles: [],
    audio: 'original',
    acceptedAudio: ['original'],
  }
  expect(await app(only)).toMatchObject({ status: 200, url: linkOf('b') })
  expect(await app({ ...only, failedFiles: [idOf('b')] })).toMatchObject({
    status: 404,
  })
})

test.each([false, true])(
  'original playback checks each duplicate once and skips the dub (reversed %s)',
  async (reverse) => {
    const files: [string, Listed][] = [
      ['a', { name: 'English', language: 'ger' }],
      ['a', { name: 'German', language: 'ger' }],
      ['b', { name: 'Dual', language: 'eng' }],
      ['b', { name: 'German', language: 'eng' }],
      ['c', { name: 'English', language: 'eng', quality: '720p' }],
    ]
    const { app, rd } = await casa(
      useFixture(),
      reverse ? files.reverse() : files,
    )
    const only = {
      step: true,
      failedFiles: [],
      audio: 'original',
      acceptedAudio: ['original'],
      film: 'tt9000201',
      quality: 1080,
    }
    expect(await app(only)).toMatchObject({ status: 200, url: linkOf('b') })
    expect(rd.reads.toSorted()).toEqual(['a', 'b'])
    expect(await app({ ...only, failedFiles: [idOf('b')] })).toMatchObject({
      status: 404,
    })
  },
)

test('an advertised original with no identifiable audio cannot start on a browser', async () => {
  const { page } = await casa(useFixture(), [
    ['a', { name: 'Filme 1080p Portuguese' }],
  ])
  expect(
    await page({
      step: true,
      failedFiles: [],
      audio: 'original',
      acceptedAudio: ['original'],
    }),
  ).toMatchObject({ status: 404 })
})

test('exhausting the inspection budget never promotes an unverified listing', async () => {
  const { app, rd } = await casa(
    useFixture(),
    Array.from('abcdef0').map((letter) => [
      letter,
      { name: 'Filme 1080p Portuguese' },
    ]),
  )
  expect(
    await app({
      step: true,
      failedFiles: [],
      audio: 'original',
      acceptedAudio: ['original'],
    }),
  ).toMatchObject({ status: 404 })
  expect(rd.reads).toHaveLength(6)
  expect(new Set(rd.reads).size).toBe(6)
})

test('a browser must select the original instead of natively starting the first dub', async () => {
  const { page } = await casa(useFixture(), [
    [
      'a',
      {
        name: 'Filme 1080p Portuguese H.264 AAC',
        filename: 'video.webm',
        language: 'eng',
        second: 'por',
      },
    ],
  ])
  expect(
    await page({
      ...receiver(['mp4', 'mkv']),
      step: true,
      failedFiles: [],
      audio: 'original',
      acceptedAudio: ['original'],
    }),
  ).toMatchObject({
    status: 200,
    remux: true,
  })
})

const onlyOriginal = {
  step: true,
  failedFiles: [],
  audio: 'original',
  acceptedAudio: ['original'],
  film: 'tt9000201',
}

test('a late original behind a MULTI hint plays without Portuguese subtitles', async () => {
  const { app, page, rd } = await casa(useFixture(), [
    ['a', { name: 'English', language: 'ger' }],
    ['b', { name: 'German MULTI', language: 'eng', quality: '720p' }],
  ])
  for (const play of [app, page])
    expect(await play(onlyOriginal)).toMatchObject({
      status: 200,
      url: linkOf('b'),
      audio: ['en'],
    })
  expect(rd.reads.toSorted()).toEqual(['a', 'b'])
})

test.each(['ger', undefined])(
  'a MULTI file with %s audio never starts or offers a switch in original only',
  async (language) => {
    const { app, rd } = await casa(useFixture(), [
      ['a', { name: 'German MULTI', language }],
    ])
    for (const askOnly of [false, true]) {
      const result = await app({ ...onlyOriginal, askOnly })
      expect(result).toMatchObject({ status: 404 })
      expect(result).not.toHaveProperty('asks')
      expect(result).not.toHaveProperty('url')
    }
    expect(rd.reads).toEqual(['a'])
  },
)

test('cancelling during silent inspection cannot return the original', async () => {
  const { page, rd } = await casa(useFixture(), [
    ['f', { name: 'German MULTI', language: 'eng' }],
  ])
  const viewer = new AbortController()
  rd.hooks.set('read', () => viewer.abort())
  const request = { ...onlyOriginal, ...receiver(['mp4']) }
  const answer = await page(request, viewer.signal)
  expect(rd.reads).toEqual(['f'])
  expect(answer).not.toHaveProperty('url')
  expect(answer).not.toHaveProperty('asks')
})

const besideMotor = {
  browser: undefined,
  motor: true,
  remux: true,
  torrents: true,
  capabilities: {
    video: ['H.264'],
    audio: ['AC-3', 'E-AC-3', 'DTS'],
    nativeContainers: ['mp4', 'webm'],
    opensMkv: true,
    extension: false,
    skipUnplayable: true,
  },
}

test('beside the Motor, a file is converted until its tracks are known, and then plays as it is (#6014)', async () => {
  const { page } = await casa(useFixture(), mislabelled.slice(1))
  const motor = { ...german, ...besideMotor }
  const first = await page(motor)
  expect(first).toMatchObject({ url: linkOf('b'), remux: true })
  expect(first).not.toHaveProperty('selfSufficient')
  await vi.waitFor(() => expect(known('b')).toBeDefined())
  const next = await page(motor)
  expect(next).toMatchObject({ url: linkOf('b'), selfSufficient: true })
  expect(next).not.toHaveProperty('remux')
  // A page from before says nothing of it, and is converted for as before.
  const { opensMkv: _, ...older } = motor.capabilities
  expect(await page({ ...motor, capabilities: older })).toMatchObject({
    remux: true,
  })
})

test('two implicit MKV defaults leave the original to the Motor (#6014)', async () => {
  const { page } = await casa(useFixture(), [
    ['b', { name: 'English MULTI', language: 'eng', second: 'ces' }],
  ])
  const answer = await page({ ...onlyOriginal, ...besideMotor })
  expect(known('b')?.audio).toMatchObject([
    { language: 'en', default: true },
    { language: 'cs', default: true },
  ])
  expect(answer).toMatchObject({
    url: linkOf('b'),
    originalAudio: ['en'],
    remux: true,
  })
  expect(answer).not.toHaveProperty('selfSufficient')
})

test('unknown provider defaults leave English and Czech to the Motor (#6014)', async () => {
  const { page, rd } = await casa(useFixture(), [
    ['b', { name: 'English MULTI', language: 'eng', second: 'ces' }],
  ])
  rd.hooks.set('read', () => new Response(null, { status: 503 }))
  recordTracks(idOf('b'), {
    source: 'provider',
    video: { codec: 'h264', width: 1920, height: 1080 },
    audio: ['en', 'cs'].map((language) => ({
      language,
      codec: 'aac',
      channels: 2,
      role: null,
      default: null,
    })),
  })
  const answer = await page({ ...onlyOriginal, ...besideMotor })
  expect(known('b')?.source).toBe('provider')
  expect(answer).toMatchObject({
    url: linkOf('b'),
    originalAudio: ['en'],
    remux: true,
  })
  expect(answer).not.toHaveProperty('selfSufficient')
})
