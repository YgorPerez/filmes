// @vitest-environment happy-dom
// Finder's receiver on a Chromecast (#4029), over a fake Cast API: alone, and
// with the site's sender at the other end.
import { liveController, type TvTitle } from '@filmes/finder/live'
import { startClock } from '@filmes/finder/start-intent'
import type { StartReport } from '@filmes/finder/playback-start'
import { playbackLists, remoteNow } from '@filmes/finder/remote-control'
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import { fakeCast, fakeReceiver, isStart } from '../../../test/fake-cast'
import { castLink } from '../cast-link'
import { readMessages } from './words'
import { castTv } from './cast'
import { type Player, VideoPlayer } from './player'
import { firstCastRequest } from './request'
import type { Shown } from './stage'

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const settle = () => vi.advanceTimersByTimeAsync(0)

const tastes = {
  preferredAudioLanguage: 'original',
  fallbackAudioLanguage: 'en',
  subtitleScale: 125,
  subtitleLanguage: 'pt-BR',
  subtitleFallbacks: [],
  autoplay: true,
  maxResolution: 0,
  subtitlesOnlyWhenAudioDiffers: true,
  subtitleAutosync: false,
}
type Body = Record<string, unknown>
/** What the server says of an Episódio that has not aired. */
let unaired: object | undefined
type Answers = Record<string, (body: Body) => object | number | Promise<object>>

const defaults: Answers = {
  resolver: ({ from }) =>
    from === 0
      ? {
          url: 'https://debrid.example/film.mp4',
          next: 1,
          sourceDetails: [
            {
              next: 1,
              resolution: 1080,
              codec: 'H.264',
              release: 'Filme.1080p.x264.AAC2.0',
            },
          ],
        }
      : 404,
  legendas: () => ({
    subtitles: [
      {
        id: 'a',
        url: '/api/legendas/a.vtt',
        language: 'pt-BR',
        match: 'hash',
      },
    ],
  }),
  assistida: () => ({}),
  desfecho: () => ({}),
}

function castRequests(more: Answers) {
  const asked: [string, Body][] = []
  let revision = 1
  const answers: Answers = {
    receber: () => ({
      household: 'casa-do-bruno',
      name: 'Casa do Bruno',
      playback: true,
      profiles: [{ person: 'bruno', name: 'Bruno', playbackProfile: tastes }],
    }),
    sair: () => ({ left: true }),
    posicao: ({ position = 0 }) => ({
      position,
      revisions: [(revision += 1)],
    }),
    ...defaults,
    ...more,
  }
  const request = async (
    url: unknown,
    { headers, body, signal }: RequestInit = {},
  ) => {
    expect(new Headers(headers).get('x-finder-device')).toBe('chromecast')
    const action = String(url as string).replace('/api/tv/', '')
    const said = JSON.parse(body as string) as Body
    // Of `receiver-starts.test.ts`.
    if (isStart(body)) return new Response(null, { status: 204 })
    asked.push([action, said])
    const stopped = new Promise<never>((_, stop) =>
      signal?.addEventListener('abort', () => stop(new Error('aborted'))),
    )
    const answer =
      (await Promise.race([answers[action]?.(said), stopped])) ?? 403
    if (typeof answer === 'object' && 'refused' in answer)
      return Response.json(
        { error: 'no_source', notAired: unaired },
        { status: 404 },
      )
    if (typeof answer !== 'number') return Response.json(answer)
    const refusal: Record<number, string> = {
      404: 'no_source',
      409: 'preparing',
      451: 'file_restricted',
      503: 'provider_unavailable',
    }
    return Response.json(
      { error: refusal[answer] ?? 'unauthorized' },
      { status: answer },
    )
  }
  return { request, asked }
}

function castPlayer() {
  const video = {
    url: '',
    playing: false,
    position: 0,
    subtitles: '',
    delay: 0,
  }
  const player: Player = {
    heard: () => undefined,
    height: () => 0,
    async open(url, at) {
      Object.assign(video, { url, position: at, playing: false, delay: 0 })
      return undefined
    },
    async play() {
      video.playing = true
      return true
    },
    pause: () => void (video.playing = false),
    seek: (to) => void (video.position = to),
    now: () => ({
      playing: video.playing,
      position: video.position,
      duration: video.url ? 900_000 : 0,
      buffering: false,
    }),
    delaySubtitles: (delay) => void (video.delay = delay),
    subtitles: (url = '', applied) => {
      video.subtitles = url
      applied?.(true)
    },
    close: () => Object.assign(video, { url: '', playing: false, position: 0 }),
  }
  return { video, player }
}

/** A Chromecast with Finder on it, and the site it asks. */
function chromecast(
  more: Answers = {},
  cast = fakeCast(),
  film?: Parameters<typeof castTv>[0]['film'],
  media?: Player,
) {
  const { request, asked } = castRequests(more)
  const { video, player } = castPlayer()
  const shows: (Shown | 'waiting' | 'opening')[] = []
  const { context, on } = fakeReceiver(cast)
  castTv({
    readMessages,
    context,
    film,
    player: media ?? player,
    show: {
      casting: (opening) => void shows.push(opening ? 'opening' : 'waiting'),
      stage: (shown) => void shows.push(shown),
    },
    dress: () => undefined,
    request: request as typeof fetch,
  })
  const of = (action: string) =>
    asked.filter(([name]) => name === action).map(([, body]) => body)
  return {
    cast,
    on,
    video,
    player,
    asked,
    of,
    shows,
    last: (type: string) => on.said.findLast((m) => m.type === type),
  }
}
const title = {
  type: 'title',
  code: 'one-time',
  film: 'tt9000101',
  position: 60_000,
  named: { title: 'O Farol' },
}

const files = [
  { next: 1, resolution: 1080, codec: 'H.264', release: 'Private.AAC' },
  { next: 2, resolution: 720, codec: 'H.264', release: 'Private.AAC' },
  { next: 3, resolution: 1080, codec: 'HEVC' },
  { next: 4, unplayable: true },
]
const listed = ({ from }: Body) => ({
  url: 'https://private.example/' + String(from),
  next: Number(from) + 1,
  sourceDetails: files,
  converts: false,
})

test.each<[string, object, object]>([
  ['a film', { position: 60_000 }, {}],
  ['a film from its beginning', { position: 0 }, { maxResolution: 720 }],
  [
    'an episode in some languages',
    { position: 5000, episodeId: 'tt9050704', season: 2, episode: 1 },
    { onlyAudioLanguages: true, audioLanguages: ['en', 'fr'] },
  ],
  ['a film above 1080p', { position: 1 }, { maxResolution: 2160 }],
])(
  'the server knows what a receiver asks first for %s (#4334)',
  async (_, sent, more) => {
    const playbackProfile = { ...tastes, autoSkip: false, ...more }
    const play = 'a'.repeat(32)
    const { on, of } = chromecast({
      receber: () => ({
        household: 'casa-do-bruno',
        name: 'Casa do Bruno',
        playback: true,
        profiles: [{ person: 'bruno', name: 'Bruno', playbackProfile }],
        play,
      }),
    })
    const target = { film: 'tt9000101', ...sent } as TvTitle
    on.hears({ ...target, type: 'title', code: 'one-time' })
    await settle()
    const [first] = of('resolver')
    // Strictly, as the server compares them: an undefined field would differ.
    expect(first).toStrictEqual(
      firstCastRequest({
        household: 'casa-do-bruno',
        person: 'bruno',
        title: target,
        tastes: playbackProfile,
        resumed: Number(target.position) > 0,
        play,
      }),
    )
  },
)

test('a slow direct Cast open survives a new grant and keeps manual numbers (#4929)', async () => {
  const slow = 'a'.repeat(64)
  const fast = 'b'.repeat(64)
  const { on, of, player, video, last } = chromecast({
    resolver: ({ observed, from }) => {
      const ids = observed ? [fast, slow] : [slow, fast]
      const fileId = ids[Number(from)]
      return {
        fileId,
        next: Number(from) + 1,
        url: fileId === slow ? 'slow.mp4' : 'fast.mp4',
        sourceDetails: ids.map((id, i) => ({
          ...files[0],
          next: i + 1,
          fileId: id,
        })),
      }
    },
  })
  const open = player.open
  player.open = (url, ...args) => {
    vi.advanceTimersByTime(url === 'slow.mp4' ? 9500 : 300)
    return open(url, ...args)
  }
  on.hears(title)
  await settle()
  expect(video.url).toBe('slow.mp4')
  on.hears({ ...title, code: 'another' })
  await settle()
  expect(of('receber')).toHaveLength(2)
  const observed = { [slow]: { slowDirect: true } }
  expect(of('resolver').map((body) => body.observed)).toEqual([
    undefined,
    observed,
  ])
  expect(video.url).toBe('fast.mp4')
  expect(
    of('desfecho')
      .filter((body) => body.played)
      .map((body) => body.firstFrame),
  ).toEqual([9500, 300])
  on.hears({ ...last('state'), type: 'source', value: 2 })
  await settle()
  expect(of('resolver').at(-1)).toMatchObject({
    manual: true,
    from: 1,
    expectedFile: slow,
    observed,
  })
  expect(video.url).toBe('slow.mp4')
})

const idOf = (file: string) => file.repeat(64)
const flag = (name: string) => (file: string) => ({
  [idOf(file)]: { [name]: true },
})
const slowly = flag('slowDirect')
const promptly = flag('promptDirect')
const failing = flag('failedDirect')

/** A Chromecast that plays the files `a`, `b`… in that order, each open taking
 * what `takes` says, or failing. `resume` is the next grant, and says how the
 * receiver told the site its files had opened. */
function opening(
  takes: () => number | 'fails' | Promise<undefined>,
  more: Answers = {},
  film?: Parameters<typeof castTv>[0]['film'],
) {
  const set = chromecast(
    {
      resolver: ({ from }) => ({
        fileId: idOf('abcdef'[Number(from)]!),
        next: Number(from) + 1,
        url: 'abcdef'[Number(from)]!,
        sourceDetails: Array.from('abcdef', (file, i) => ({
          ...files[0],
          next: i + 1,
          fileId: idOf(file),
        })),
      }),
      ...more,
    },
    fakeCast(),
    film,
  )
  const { player, on, of } = set
  const open = player.open
  player.open = async (url, at, converted) => {
    const taken = takes()
    if (taken === 'fails') return 'media_error'
    if (typeof taken === 'number') vi.advanceTimersByTime(taken)
    else await taken
    return open(url, at, converted)
  }
  async function resume(sent: object = {}) {
    on.hears({ ...title, ...sent })
    await settle()
    return of('resolver').at(-1)?.observed
  }
  return { ...set, resume }
}

test('only how long a direct file took to open by itself is remembered (#4961)', async () => {
  const after = async (first: number, more?: Answers, film?: 'film') => {
    const { resume } = opening(
      () => first,
      more,
      film &&
        (async () => () => ({
          start: () => undefined,
          stop: () => undefined,
          voices: {
            names: [],
            on: () => 0,
            language: () => 'en',
            hear: () => undefined,
          },
        })),
    )
    await resume()
    return resume()
  }
  expect(await after(300)).toEqual(promptly('a'))
  expect(await after(4000)).toEqual(promptly('a'))
  // In between it is neither, as if not seen.
  expect(await after(4001)).toBeUndefined()
  expect(await after(7999)).toBeUndefined()
  expect(await after(8000)).toEqual(slowly('a'))
  const converted: Answers = {
    resolver: () => ({
      fileId: idOf('a'),
      url: 'a',
      next: 1,
      download: 'private',
      converts: true,
      remux: true,
    }),
    conversao: () => ({}),
  }
  expect(await after(300, converted, 'film')).toBeUndefined()
  expect(await after(9500, converted, 'film')).toBeUndefined()
})

test('a file that did not open is remembered, a cancelled or picked open says nothing, and one that breaks is no longer prompt (#4961, #4959)', async () => {
  let takes: number | 'fails' | Promise<undefined> = 'fails'
  const { resume, on, last, video, player } = opening(() => {
    const now = takes
    if (takes === 'fails') takes = 300
    return now
  })
  await resume()
  expect(video.url).toBe('b')
  // Taken back while it opened, and it opened all the same.
  let late: (none: undefined) => void
  takes = new Promise((resolve) => (late = resolve))
  expect(await resume({ film: 'tt9000102' })).toBeUndefined()
  takes = 300
  expect(await resume()).toEqual({ ...failing('a'), ...promptly('b') })
  late!(undefined)
  await settle()
  takes = 5000
  expect(await resume({ film: 'tt9000102' })).toBeUndefined()
  // By hand: 'a' played, 'd' was picked.
  takes = 300
  await resume({ film: 'tt9000103' })
  on.hears({ ...last('state'), type: 'source', value: 4 })
  await settle()
  expect(video.url).toBe('d')
  expect(await resume({ film: 'tt9000103' })).toEqual(promptly('a'))
  player.heard({ failed: 'media_stalled' })
  await settle()
  expect(video.url).toBe('b')
  expect(await resume({ film: 'tt9000103' })).toEqual(promptly('b'))
})

test('how a file opened is kept through grants, for its household, profile, title and episode alone (#4961)', async () => {
  let household = 'casa-do-bruno'
  let person = 'bruno'
  const receber = () => ({
    household,
    name: 'Casa',
    playback: true,
    profiles: [{ person, name: 'Bruno', playbackProfile: tastes }],
  })
  const { resume, of } = opening(() => 300, { receber })
  const episode = { episodeId: 'tt9000111', season: 1, episode: 1 }
  await resume(episode)
  expect(await resume(episode)).toEqual(promptly('a'))
  expect(
    await resume({ ...episode, episodeId: 'tt9000112', episode: 2 }),
  ).toBeUndefined()
  expect(await resume({ ...episode, film: 'tt9000102' })).toBeUndefined()
  expect(await resume()).toBeUndefined()
  person = 'ana'
  expect(await resume(episode)).toBeUndefined()
  person = 'bruno'
  household = 'casa-da-ana'
  expect(await resume(episode)).toBeUndefined()
  household = 'casa-do-bruno'
  expect(await resume(episode)).toEqual(promptly('a'))
  // From the start nothing is said: the first play is as it always was.
  expect(await resume({ ...episode, position: 0 })).toBeUndefined()
  expect(of('receber')).toHaveLength(9)
  // A page that loads again knows nothing.
  expect(await opening(() => 300, { receber }).resume(episode)).toBeUndefined()
})

test('how a file opened is forgotten within 15 minutes, whatever the clock of the TV does (#4961)', async () => {
  const MINUTE = 60_000
  const after = async (passes: () => void, during?: () => void) => {
    const { resume } = opening(() => {
      during?.()
      return 300
    })
    await resume()
    passes()
    return resume()
  }
  const runs = (minutes: number) => vi.advanceTimersByTime(minutes * MINUTE)
  const isSet = (minutes: number) =>
    vi.setSystemTime(Date.now() + minutes * MINUTE)
  expect(await after(() => runs(14))).toEqual(promptly('a'))
  expect(await after(() => runs(15))).toBeUndefined()
  // Asleep, only the clock on the wall goes on.
  expect(await after(() => isSet(15))).toBeUndefined()
  expect(await after(() => isSet(-1))).toBeUndefined()
  expect(
    await after(() => {
      runs(16)
      isSet(-10)
    }),
  ).toBeUndefined()
  // Set right while the file opened, which took no longer for that.
  for (const minutes of [60, -60]) {
    let once = false
    const during = () => {
      if (!once) isSet(minutes)
      once = true
    }
    expect(await after(() => undefined, during)).toEqual(promptly('a'))
  }
})

test('only the latest files are remembered (#4961)', async () => {
  const { resume } = opening(() => 300)
  const film = (at: number) => ({ film: 'tt' + String(9_100_000 + at) })
  for (let at = 0; at < 30; at++) await resume(film(at))
  expect(await resume(film(29))).toEqual(promptly('a'))
  expect(await resume(film(0))).toBeUndefined()
})

test('the sender switches a paused film using only the compatible file numbers', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ code: 'one-time' }))
  const { cast, video, player, of, on } = chromecast({ resolver: listed })
  const { connection, connect } = castLink(
    { household: 'casa-do-bruno', person: 'bruno' },
    cast.context,
    () => ({ title: 'O Farol' }),
  )
  const { link } = connection
  link.follow(connection.viewer)
  await connect()
  link.control(link.state().tvs![0]!.id)
  link.send({ type: 'title', film: title.film, position: title.position })
  await settle()
  const remote = liveController(link.send)
  const state = () => {
    const { frame } = link.state()
    if (frame?.type !== 'state') throw new Error('nothing plays')
    remote.receive(frame)
    return frame
  }
  expect(state()).toMatchObject({
    sources: [1, 2],
    source: 1,
    sourceNames: ['Fonte 1 · 1080p', 'Fonte 2 · 720p'],
  })
  remote.command(state(), 'pause')
  await vi.advanceTimersByTimeAsync(2500)
  video.position = 178_000
  remote.command(state(), 'source', 2)
  expect(state()).toMatchObject({ source: 1, pick: 'Mudando para a Fonte 2…' })
  await settle()
  expect(of('resolver').at(-1)).toMatchObject({
    manual: true,
    from: 1,
    film: title.film,
  })
  expect(video).toMatchObject({
    url: 'https://private.example/1',
    playing: false,
    position: 178_000,
  })
  on.hears({ type: 'hello' })
  expect(state()).toMatchObject({ source: 2, playing: false })
  // The file she picked stays, even with no sound (#4599).
  const asked = of('resolver').length
  player.heard({ failed: 'media_silent' })
  await settle()
  expect(of('resolver')).toHaveLength(asked)
  expect(state()).toMatchObject({ source: 2 })
  expect(JSON.stringify(on.said)).not.toMatch(/private|https:|one-time/i)
})

test('Cast offers each playable quality once and confirms the decoded picture', async () => {
  const { cast, on, last, video, player } = chromecast({
    resolver: (body) => ({
      ...listed(body),
      sourceDetails: [
        ...files,
        { ...files[1], next: 5 },
        { ...files[0], next: 6, resolution: 2160 },
        // Only she picks a recording, by its number (#4331).
        { ...files[1], next: 7, resolution: 480, camera: true },
      ],
    }),
  })
  const { connection, connect } = castLink(
    { household: 'casa-do-bruno', person: 'bruno' },
    cast.context,
    () => title.named,
  )
  const { link } = connection
  link.follow(connection.viewer)
  await connect()
  link.control(link.state().tvs![0]!.id)
  player.height = () =>
    video.url.endsWith('/1') ? 576 : video.url.endsWith('/4') ? 720 : 1080
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'pause' })
  await vi.advanceTimersByTimeAsync(2500)
  video.position = 125_000
  const remote = liveController(link.send)
  const state = link.state().frame
  if (state?.type !== 'state') throw new Error('nothing plays')
  remote.receive(state)
  const panel = playbackLists(state, remote).find(
    ({ icon }) => icon === 'quality',
  )
  expect(
    panel?.options.map(({ label, selected }) => [label, selected]),
  ).toEqual([
    ['1080p', true],
    ['720p', false],
  ])
  panel!.options[1]!.run()
  await settle()
  expect(video).toMatchObject({
    playing: false,
    position: 125_000,
    url: 'https://private.example/4',
  })
  on.hears({ type: 'hello' })
  expect(last('state')).toMatchObject({
    quality: 720,
    source: 5,
    pick: 'Tocando em 720p.',
  })
})

test('Cast keeps the voice when choosing between files and explains an incompatible quality', async () => {
  const { on, last, video, of } = chromecast({
    resolver: (body) => ({
      ...listed(body),
      sourceDetails: [
        { ...files[0], audio: ['pt-BR'] },
        { ...files[1], audio: ['en'] },
        { ...files[1], next: 5 },
        { ...files[1], next: 3, audio: ['pt'] },
        { ...files[1], next: 4, resolution: 480, audio: ['de'] },
      ],
    }),
  })
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'quality', value: 720 })
  await settle()
  expect(video.url).toBe('https://private.example/2')
  expect(of('resolver')).toHaveLength(2)
  on.hears({ ...last('state'), type: 'quality', value: 480 })
  await settle()
  expect(last('state')).toMatchObject({
    quality: 720,
    pick: 'Não dá para manter a voz atual em 480p.',
  })
  expect(video.url).toBe('https://private.example/2')
})

test('a quality pick rejects a replacement above the device limit', async () => {
  const { on, last, video } = chromecast(
    {
      resolver: (body) => ({
        ...listed(body),
        converts: true,
        download: 'converted',
        sourceDetails: body.manual
          ? [files[0], { ...files[1], resolution: 2160 }]
          : files,
      }),
      conversao: () => ({}),
    },
    fakeCast(),
    async () => () => ({
      start: () => undefined,
      stop: () => undefined,
      voices: {
        names: [],
        on: () => 0,
        language: () => 'en',
        hear: () => undefined,
      },
    }),
  )
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'quality', value: 720 })
  await settle()
  expect(video.url).toBe('https://private.example/0')
  expect(last('state')).toMatchObject({ quality: 1080 })
})

test('a single quality is current and neither it nor a height beyond the limit reopens the film', async () => {
  const { on, last, of } = chromecast()
  on.hears(title)
  await settle()
  expect(last('state')).toMatchObject({ qualities: [1080], quality: 1080 })
  for (const value of [1080, 2160]) {
    on.hears({ type: 'hello' })
    on.hears({ ...last('state'), type: 'quality', value })
    await settle()
  }
  expect(of('resolver')).toHaveLength(1)
})

test('a command sent while switching cannot select a renumbered subtitle', async () => {
  const { on, last, video } = chromecast({ resolver: listed })
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'source', value: 2 })
  const stale = last('state')!
  await settle()
  expect(last('state')).toMatchObject({ source: 2, selectedSubtitles: 1 })
  on.hears({ ...stale, type: 'subtitles', value: 0 })
  expect(video.subtitles).toBe('/api/legendas/a.vtt')
  on.hears({ ...last('state'), type: 'subtitles', value: 0 })
  expect(video.subtitles).toBe('')
})

test.each(['reject', 'error', 'pause'])(
  'switching files handles %s after canplay',
  async (event) => {
    const video = document.createElement('video')
    Object.defineProperties(video, {
      videoWidth: { value: 1280 },
      duration: { value: 900 },
      src: {
        get: () => video.getAttribute('src'),
        set: (url: string) => {
          video.setAttribute('src', url)
        },
      },
      currentTime: { value: 0, writable: true },
      paused: { value: false, configurable: true },
    })
    video.pause = () =>
      void Object.defineProperty(video, 'paused', { value: true })
    video.load = () => {
      video.dispatchEvent(new Event('loadedmetadata'))
      video.dispatchEvent(new Event('canplay'))
    }
    video.play = async () => undefined
    const media = new VideoPlayer(video, document.createElement('span'))
    const { on, last, of } = chromecast(
      { resolver: listed, legendas: () => ({ subtitles: [] }) },
      fakeCast(),
      undefined,
      media,
    )
    on.hears(title)
    await settle()
    vi.spyOn(video, 'play').mockImplementationOnce(async () => {
      if (event === 'error') return void video.dispatchEvent(new Event('error'))
      if (event === 'pause') on.hears({ ...last('state'), type: 'pause' })
      throw new DOMException(
        '',
        event === 'pause' ? 'AbortError' : 'NotSupportedError',
      )
    })
    on.hears({ ...last('state'), type: 'source', value: 2 })
    await settle()
    const paused = event === 'pause'
    expect(video.src).toBe('https://private.example/' + (paused ? 1 : 0))
    expect(last('state')).toMatchObject(
      paused
        ? { source: 2, playing: false }
        : {
            source: 1,
            playing: true,
            pick: 'A Fonte 2 não abriu. Continua na Fonte 1.',
          },
    )
    expect(of('desfecho').filter((body) => body.trouble)).toEqual(
      paused ? [] : [{ trouble: 'source', reason: 'media_error' }],
    )
  },
)

test('Cast reports a failed subtitle once and keeps the previous track', async () => {
  const { on, last, of, player } = chromecast()
  on.hears(title)
  await settle()
  player.subtitles = (_, applied) => applied(false)
  for (let attempt = 0; attempt < 2; attempt++)
    on.hears({ ...last('state'), type: 'subtitles', value: 1 })
  expect(last('state')).toMatchObject({
    selectedSubtitles: 1,
    pick: 'Não foi possível carregar a legenda.',
  })
  expect(of('desfecho').filter((body) => body.trouble)).toEqual([
    { trouble: 'subtitle', reason: 'media_error' },
  ])
})

test('a title tells each source refusal once, even after repeated picks', async () => {
  let status = 502
  const { on, last, of } = chromecast({
    resolver: (body) => (body.manual ? status : listed(body)),
  })
  on.hears(title)
  await settle()
  for (status of [502, 502, 503, 503]) {
    on.hears({ ...last('state'), type: 'source', value: 2 })
    await settle()
  }
  expect(of('desfecho').filter((body) => body.trouble)).toEqual([
    { trouble: 'source', status: 502 },
    { trouble: 'source', status: 503 },
  ])
})

test.each(['reset', 'no duration'])(
  'a source that cannot resume (%s) restores the paused film without trying another copy',
  async (failure) => {
    const { on, last, player, video, of } = chromecast({
      resolver: (body) => ({
        ...listed(body),
        sourceDetails: [files[0], files[1], { ...files[1], next: 3 }].map(
          (file) => ({ ...file, audio: ['en'] }),
        ),
      }),
    })
    on.hears(title)
    await settle()
    video.playing = false
    video.position = 147_000
    const now = player.now
    player.now = () =>
      video.url.endsWith('/1')
        ? {
            ...now(),
            ...(failure === 'reset' ? { position: 0 } : { duration: 0 }),
          }
        : now()
    on.hears({ ...last('state'), type: 'source', value: 2 })
    await settle()
    expect(last('state')).toMatchObject({
      source: 1,
      selectedAudio: 1,
      selectedSubtitles: 1,
      playing: false,
      position: 147_000,
    })
    expect(video).toMatchObject({
      url: 'https://private.example/0',
      subtitles: '/api/legendas/a.vtt',
    })
    expect(of('legendas')).toHaveLength(1)
    expect(of('resolver').map((body) => body.from)).toEqual([0, 1])
    expect(of('desfecho')).toContainEqual({
      trouble: 'source',
      reason: 'media_seek',
    })
  },
)

test.each([451, 404, 409, 503])(
  'quality tries a distinct compatible copy after %i only for a file failure',
  async (status) => {
    const { on, last, of } = chromecast({
      resolver: (body) => {
        const ids = ['first', 'first', 'second', 'second', 'third']
        if (body.from === 2) return status
        return {
          ...listed(body),
          fileId: ids[Number(body.from)],
          sourceDetails: ids.map((fileId, index) => ({
            ...files[index ? 1 : 0],
            fileId,
            next: index + 1,
          })),
        }
      },
    })
    on.hears(title)
    await settle()
    on.hears({ ...last('state'), type: 'quality', value: 720 })
    await settle()
    const blocked = status === 503
    expect(of('resolver').map((body) => body.from)).toEqual(
      blocked ? [0, 2] : [0, 2, 4],
    )
    expect(last('state')).toMatchObject({
      source: blocked ? 1 : 5,
      position: title.position,
    })
  },
)

test('a silent conversion gives way to a resumable copy and its late failure is ignored', async () => {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    videoWidth: { value: 1280 },
    currentTime: { writable: true, value: 0 },
    src: { writable: true, value: '' },
    duration: { value: 900 },
  })
  video.load = () => {
    video.dispatchEvent(new Event('loadedmetadata'))
    video.dispatchEvent(new Event('canplay'))
  }
  video.play = async () => undefined
  const stop = vi.fn<() => void>()
  let lost: (() => void) | undefined
  const { on, last, of } = chromecast(
    {
      resolver: (body) => ({
        ...listed(body),
        converts: true,
        download: 'private',
        sourceDetails: [
          files[0],
          { ...files[1], codec: 'HEVC' },
          { ...files[1], next: 3 },
        ],
      }),
      conversao: () => ({}),
      legendas: () => ({ subtitles: [] }),
    },
    fakeCast(),
    async () => () => ({
      start: (_video, _at, failed) => {
        lost = failed
      },
      stop,
      voices: {
        names: [],
        language: () => 'en',
        on: () => 0,
        hear: () => undefined,
      },
    }),
    new VideoPlayer(video, document.createElement('span')),
  )
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'quality', value: 720 })
  await vi.advanceTimersByTimeAsync(20_000)
  expect(stop).toHaveBeenCalledOnce()
  lost!()
  await settle()
  expect(last('state')).toMatchObject({
    source: 3,
    quality: 720,
    position: title.position,
  })
  expect(of('resolver').map((body) => body.from)).toEqual([0, 1, 2])
})

test('a late answer after the switch limit cannot replace the restored film', async () => {
  const delayed = Promise.withResolvers<object>()
  const listing = (body: Body) => ({
    ...listed(body),
    sourceDetails: [files[0], files[1], { ...files[1], next: 3 }],
  })
  const { on, last, player, video, of } = chromecast({
    resolver: (body) => (body.from === 2 ? delayed.promise : listing(body)),
  })
  on.hears(title)
  await settle()
  vi.spyOn(player, 'open').mockImplementationOnce(async () => {
    player.close()
    return 'media_decoder'
  })
  on.hears({ ...last('state'), type: 'quality', value: 720 })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(video).toMatchObject({
    url: 'https://private.example/0',
    playing: true,
    position: title.position,
  })
  delayed.resolve(listing({ from: 2 }))
  await settle()
  expect(last('state')).toMatchObject({ source: 1, position: title.position })
  expect(of('posicao').some((body) => body.position === 0)).toBe(false)
})

test('a failed quality change restores the paused picture and the selected subtitle', async () => {
  const { on, last, player, video } = chromecast({ resolver: listed })
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'subtitles', value: 0 })
  video.playing = false
  video.position = 147_000
  vi.spyOn(player, 'open').mockResolvedValueOnce('media_decoder')
  on.hears({ type: 'hello' })
  on.hears({ ...last('state'), type: 'quality', value: 720 })
  await settle()
  expect(last('state')).toMatchObject({
    quality: 1080,
    selectedSubtitles: 0,
    pick: 'A qualidade 720p não abriu. Continua na Fonte 1.',
  })
  expect(video).toMatchObject({
    playing: false,
    position: 147_000,
    subtitles: '',
  })
})

type Size = [width: number, height: number]

/** The receiver's own player, over an element that decodes `sizes`, one for
 * each file of the list. `opens` runs before a file says that it can play. */
function decoding(sizes: Size[], opens?: () => void) {
  const video = document.createElement('video')
  let paused = true
  let at = 0
  const says = (type: string) => void video.dispatchEvent(new Event(type))
  const size = () => sizes[Number(video.src.split('/').at(-1))] ?? [0, 0]
  Object.defineProperties(video, {
    src: { writable: true, value: '' },
    currentTime: {
      get: () => at,
      set: (to: number) => {
        at = to
        says('seeked')
      },
    },
    duration: { value: 900 },
    readyState: { value: 4 },
    paused: { get: () => paused },
    videoWidth: { get: () => size()[0] },
    videoHeight: { get: () => size()[1] },
  })
  video.pause = () => {
    paused = true
    says('pause')
  }
  video.play = async () => {
    paused = false
    says('playing')
  }
  video.load = () => {
    paused = true
    at = 0
    says('loadedmetadata')
    opens?.()
    says('canplay')
  }
  return { video, media: new VideoPlayer(video, document.createElement('p')) }
}

/** A film paused at 147 s in the first of two files, both in English. */
async function pausedOn(
  [first, second]: { label: number; size: Size }[],
  opens?: () => void,
) {
  const { video, media } = decoding([first!.size, second!.size], opens)
  const sourceDetails = [first!, second!].map(({ label }, index) => ({
    ...files[index],
    resolution: label,
    audio: ['en'],
  }))
  const receiver = chromecast(
    {
      resolver: (body) => ({ ...listed(body), sourceDetails }),
      legendas: () => ({ subtitles: [] }),
    },
    fakeCast(),
    undefined,
    media,
  )
  const { on, last } = receiver
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'pause' })
  on.hears({ ...last('state'), type: 'seek', position: 147_000 })
  await settle()
  return { ...receiver, video }
}

const FULL_HD = { label: 1080, size: [1920, 1080] as Size }
const HD = { label: 720, size: [1280, 720] as Size }

test.each<{ name: string; label: number; size: Size }>([
  { name: '2.40:1 in 1080p', label: 1080, size: [1920, 800] },
  { name: '1.85:1 in 1080p', label: 1080, size: [1920, 1038] },
  { name: 'cropped at the sides too', label: 1080, size: [1916, 796] },
  { name: 'padded to a multiple of 16', label: 1080, size: [1920, 1088] },
  { name: 'the 2K of cinemas', label: 1080, size: [2048, 858] },
  { name: '4:3 in 1080p', label: 1080, size: [1440, 1080] },
  { name: '2.40:1 in 720p', label: 720, size: [1280, 534] },
  { name: '4:3 in 720p', label: 720, size: [960, 720] },
  { name: '2.35:1 in 576p', label: 576, size: [1024, 436] },
  { name: '2.40:1 in 480p', label: 480, size: [854, 356] },
  { name: 'as wide as a DVD in 480p', label: 480, size: [720, 304] },
  { name: 'a cropped DVD in 480p', label: 480, size: [704, 304] },
])(
  'a quality pick plays a picture less tall than its label: $name',
  async ({ label, size }) => {
    const other = label === 1080 ? HD : FULL_HD
    const { on, last, video, of } = await pausedOn([other, { label, size }])
    on.hears({ ...last('state'), type: 'quality', value: label })
    await settle()
    expect(last('state')).toMatchObject({
      source: 2,
      quality: label,
      qualities: [1080, label === 1080 ? 720 : label],
      pick: 'Tocando em ' + label + 'p.',
      playing: false,
      position: 147_000,
      selectedAudio: 1,
      audioNames: ['Inglês'],
    })
    expect(video).toMatchObject({
      src: 'https://private.example/1',
      currentTime: 147,
    })
    expect(of('desfecho').filter((body) => body.trouble)).toEqual([])
  },
)

test.each<{ name: string; label: number; size: Size }>([
  { name: 'a 480p behind 1080p', label: 1080, size: [854, 480] },
  { name: 'a widescreen 480p behind 1080p', label: 1080, size: [854, 356] },
  { name: 'a 720p behind 1080p', label: 1080, size: [1280, 720] },
  { name: 'a widescreen 720p behind 1080p', label: 1080, size: [1280, 534] },
  { name: 'a 576p behind 720p', label: 720, size: [1024, 576] },
  { name: 'a widescreen 480p behind 720p', label: 720, size: [854, 356] },
  { name: 'a widescreen 1080p behind 720p', label: 720, size: [1920, 800] },
  { name: 'a 480p behind 576p', label: 576, size: [864, 480] },
  { name: 'a 360p behind 480p', label: 480, size: [640, 360] },
])(
  'a quality pick refuses $name and restores the film',
  async ({ label, size }) => {
    const other = label === 1080 ? HD : FULL_HD
    const { on, last, video, of } = await pausedOn([other, { label, size }])
    on.hears({ ...last('state'), type: 'quality', value: label })
    await settle()
    expect(last('state')).toMatchObject({
      source: 1,
      quality: other.label,
      pick: `A qualidade ${label}p não abriu. Continua na Fonte 1.`,
      playing: false,
      position: 147_000,
      selectedAudio: 1,
    })
    expect(video).toMatchObject({
      src: 'https://private.example/0',
      currentTime: 147,
    })
    expect(of('desfecho')).toContainEqual({
      trouble: 'source',
      reason: 'source_changed',
    })
  },
)

test('a widescreen film marks the quality of its label, and offers no other name for it', async () => {
  const { last } = await pausedOn([{ label: 1080, size: [1920, 800] }, HD])
  expect(last('state')).toMatchObject({ quality: 1080, qualities: [1080, 720] })
})

test('a source of another quality than its label says the one that plays', async () => {
  const mislabelled = { label: 1080, size: [854, 356] as Size }
  const { on, last } = await pausedOn([HD, mislabelled])
  on.hears({ ...last('state'), type: 'source', value: 2 })
  await settle()
  expect(last('state')).toMatchObject({ source: 2, quality: 480 })
})

test.each([
  { name: 'widescreen', size: [1280, 534] as Size, source: 2, quality: 720 },
  { name: 'refused', size: [854, 356] as Size, source: 1, quality: 1080 },
])(
  'a seek and a play during a quality switch hold in the $name file',
  async ({ size, source, quality }) => {
    let during: (() => void) | undefined
    const { on, last, video } = await pausedOn(
      [
        { label: 1080, size: [1920, 800] },
        { label: 720, size },
      ],
      () => {
        during?.()
        during = undefined
      },
    )
    during = () => {
      on.hears({ ...last('state'), type: 'seek', position: 200_000 })
      on.hears({ ...last('state'), type: 'play' })
    }
    on.hears({ ...last('state'), type: 'quality', value: 720 })
    await settle()
    expect(last('state')).toMatchObject({
      source,
      quality,
      playing: true,
      position: 200_000,
      selectedAudio: 1,
    })
    expect(video).toMatchObject({ paused: false, currentTime: 200 })
    // And the bar still moves the file that took over.
    on.hears({ type: 'hello' })
    on.hears({ ...last('state'), type: 'seek', position: 60_000 })
    expect(video.currentTime).toBe(60)
  },
)

const dubbed = (body: Body) => ({
  ...listed(body),
  sourceDetails: files.map((file, index) => ({
    ...file,
    audio: [['en'], ['pt-BR'], ['fr'], ['de']][index],
  })),
})

test.each([false, true])(
  'one Spanish choice tries compatible files in listed order (reversed: %s)',
  async (reverse) => {
    const spanish = [2, 3].map((next) => ({ ...files[1], next, audio: ['es'] }))
    const sourceDetails = [
      { ...files[0], audio: ['en'] },
      ...(reverse ? spanish.reverse() : spanish),
    ]
    const { cast, on, video, of } = chromecast({
      resolver: (body) =>
        body.from === 1 ? 451 : { ...listed(body), sourceDetails },
    })
    const { connection, connect } = castLink(
      { household: 'casa-do-bruno', person: 'bruno' },
      cast.context,
      () => title.named,
    )
    const { link } = connection
    link.follow(connection.viewer)
    await connect()
    link.control(link.state().tvs![0]!.id)
    on.hears(title)
    await settle()
    const remote = liveController(link.send)
    const state = link.state().frame
    if (state?.type !== 'state') throw new Error('nothing plays')
    remote.receive(state)
    const voices = playbackLists(state, remote).find(
      ({ icon }) => icon === 'voice',
    )!.options
    expect(voices.map(({ label }) => label)).toEqual(['Inglês', 'Espanhol'])
    voices[1]!.run()
    await settle()
    expect(of('resolver').map(({ from }) => from)).toEqual(
      reverse ? [0, 2] : [0, 1, 2],
    )
    expect(video.url).toBe('https://private.example/2')
    expect(link.state().frame).toMatchObject({ source: 3, selectedAudio: 2 })
  },
)

test('Voz skips copies of the current file and exhausted alternatives never replace it', async () => {
  const sourceDetails = ['a', 'a', 'b', 'b', 'c'].map((id, index) => ({
    ...files[1],
    next: index + 1,
    fileId: id.repeat(64),
    audio: [index ? 'es' : 'en'],
  }))
  const { on, last, of, player } = chromecast({
    resolver: (body) =>
      body.from === 4
        ? 451
        : {
            ...listed(body),
            sourceDetails,
            fileId: body.expectedFile,
            audio: ['en'],
          },
  })
  const open = vi.spyOn(player, 'open')
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'audio', value: 2 })
  await settle()
  expect(of('resolver').map(({ from }) => from)).toEqual([0, 2, 4])
  expect(open).toHaveBeenCalledTimes(1)
  expect(last('state')).toMatchObject({
    source: 1,
    selectedAudio: 1,
    playing: true,
    sources: [1, 2, 3, 4],
    pick: expect.stringContaining('bloqueou'),
  })
  expect(of('desfecho')).toContainEqual(
    expect.objectContaining({ reason: 'voice_unavailable' }),
  )
})

test('Voz opens the other direct file and keeps the explicit caption while paused', async () => {
  const { on, video, last } = chromecast({ resolver: dubbed })
  on.hears(title)
  await settle()
  expect(last('state')).toMatchObject({
    audioNames: ['Inglês', 'Português'],
    selectedAudio: 1,
  })
  video.playing = false
  video.position = 180_000
  on.hears({ ...last('state'), type: 'subtitles', value: 1 })
  on.hears({ ...last('state'), type: 'audio', value: 2 })
  await settle()
  on.event('senderconnected')
  expect(video).toMatchObject({
    url: 'https://private.example/1',
    subtitles: '/api/legendas/a.vtt',
    playing: false,
    position: 180_000,
  })
  expect(last('state')).toMatchObject({
    source: 2,
    audioNames: ['Inglês', 'Português'],
    selectedAudio: 2,
    selectedSubtitles: 1,
  })
  expect(JSON.stringify(on.said)).not.toMatch(/private|https:|one-time/i)
})

test('a voice missing from the resolved file leaves the current one playing', async () => {
  const { on, video, last, of } = chromecast({
    resolver: (body) =>
      body.manual ? { ...listed(body), audio: ['de'] } : dubbed(body),
  })
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'audio', value: 2 })
  await settle()
  expect(video).toMatchObject({
    url: 'https://private.example/0',
    playing: true,
  })
  expect(last('state')).toMatchObject({
    selectedAudio: 1,
    pick: 'Não foi possível mudar para Português. Continua na Fonte 1.',
  })
  expect(of('desfecho')).toContainEqual(
    expect.objectContaining({ reason: 'voice_unavailable' }),
  )
})

function convertedTrack() {
  let selected = 0
  let finish: (ok: boolean) => void
  const { on, video, last, of } = chromecast(
    {
      resolver: (body) => ({
        ...dubbed(body),
        download: 'private',
        converts: true,
        remux: true,
      }),
      conversao: () => ({}),
    },
    fakeCast(),
    async () => () => ({
      start: () => undefined,
      stop: () => undefined,
      voices: {
        names: ['Inglês', 'Português'],
        languages: ['en', 'pt'],
        on: () => selected,
        language: () => (selected ? 'pt' : 'en'),
        hear: (to, applied) => {
          finish = (ok) => {
            if (ok) selected = to
            applied?.(ok)
          }
        },
      },
    }),
  )
  return { on, video, last, of, finish: (ok: boolean) => finish(ok) }
}

test('Voz waits for the converted track and keeps manual subtitles in the same file', async () => {
  const { on, video, last, of, finish } = convertedTrack()
  on.hears(title)
  await settle()
  video.playing = false
  on.hears({ ...last('state'), type: 'subtitles', value: 1 })
  on.hears({ ...last('state'), type: 'audio', value: 2 })
  expect(last('state')).toMatchObject({
    selectedAudio: 1,
    audioNames: ['Inglês', 'Português', 'Francês'],
    pick: 'Mudando para Português…',
  })
  const pending = last('state')!
  finish(true)
  on.hears({ ...pending, type: 'subtitles', value: 0 })
  expect(last('state')).toMatchObject({
    selectedAudio: 2,
    selectedSubtitles: 1,
  })
  on.hears({ ...last('state'), type: 'audio', value: 1 })
  finish(false)
  expect(last('state')).toMatchObject({
    selectedAudio: 2,
    pick: 'Não foi possível mudar para Inglês. Continua na voz anterior.',
  })
  expect(video).toMatchObject({
    playing: false,
    position: 60_000,
    subtitles: '/api/legendas/a.vtt',
  })
  expect(of('resolver')).toHaveLength(1)
})

test('Voz tries the track before resolving another copy of its language', async () => {
  const tried: number[] = []
  const { on, last, of } = chromecast(
    {
      resolver: (body) =>
        body.manual
          ? dubbed(body)
          : {
              ...dubbed(body),
              download: 'private',
              converts: true,
              remux: true,
            },
      conversao: () => ({}),
    },
    fakeCast(),
    async () => () => ({
      start: () => undefined,
      stop: () => undefined,
      voices: {
        names: ['Inglês', 'Português', 'Português'],
        languages: ['en', 'pt', 'pt-BR'],
        on: () => 0,
        language: () => 'en',
        hear: (to, applied) => {
          tried.push(to)
          expect(of('resolver')).toHaveLength(1)
          applied?.(false)
        },
      },
    }),
  )
  on.hears(title)
  await settle()
  expect(last('state')!.audioNames).toEqual(['Inglês', 'Português', 'Francês'])
  on.hears({ ...last('state'), type: 'audio', value: 2 })
  await settle()
  expect(tried).toEqual([1, 2])
  expect(last('state')).toMatchObject({ source: 2, selectedAudio: 2 })
})

test('Voz respects the profile and original language on Chromium 68', async () => {
  const { on, last } = chromecast({
    receber: () => ({
      household: 'casa-do-bruno',
      playback: true,
      profiles: [
        {
          person: 'bruno',
          playbackProfile: {
            ...tastes,
            onlyAudioLanguages: true,
            audioLanguages: ['original'],
          },
        },
      ],
    }),
    resolver: (body) => ({ ...dubbed(body), originalAudio: ['en'] }),
  })
  on.hears(title)
  await settle()
  expect(last('state')).toMatchObject({
    audioNames: ['Inglês'],
    selectedAudio: 1,
  })
})

test('a compatible MP4 with multiple voices needs conversion for the requested track', async () => {
  const { on, last, of } = chromecast(
    {
      resolver: (body) => ({
        ...listed(body),
        download: 'private',
        converts: true,
        sourceDetails: [
          { ...files[0], audio: ['en'] },
          { ...files[1], audio: ['en', 'de'] },
        ],
      }),
      conversao: () => ({}),
    },
    fakeCast(),
    async () =>
      (_, { languages }) => ({
        start: () => undefined,
        stop: () => undefined,
        voices: {
          names: ['Inglês', 'Alemão'],
          languages: ['en', 'de'],
          on: () => (languages[0] === 'de' ? 1 : 0),
          language: () => languages[0]!,
          hear: () => undefined,
        },
      }),
  )
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'audio', value: 2 })
  await settle()
  expect(of('conversao')).toHaveLength(1)
  expect(last('state')).toMatchObject({ source: 2, selectedAudio: 2 })
})

test('a failed switch from a converted file restores its picture and position', async () => {
  const { on, video, player, last } = chromecast(
    {
      resolver: (body) => ({
        ...listed(body),
        converts: true,
        download: 'private',
        sourceDetails: [{ ...files[0], codec: 'HEVC' }, files[1]],
      }),
      conversao: () => ({}),
    },
    fakeCast(),
    async () => () => ({
      start: () => undefined,
      stop: () => undefined,
      voices: {
        names: [],
        language: () => 'en',
        on: () => 0,
        hear: () => undefined,
      },
    }),
  )
  const open = vi.spyOn(player, 'open')
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'subtitleScale', value: -1 })
  on.hears({ ...last('state'), type: 'subtitleDelay', value: -1 })
  video.position = 230_000
  open.mockImplementationOnce(async () => {
    player.close()
    return 'media_decoder'
  })
  const frame = last('state')!
  on.hears({ ...frame, type: 'source', value: 2 })
  await settle()
  expect(open.mock.calls[2]?.[2]).toBeDefined()
  expect(video).toMatchObject({
    playing: true,
    position: 230_000,
    delay: -100,
    url: 'https://private.example/0',
  })
  expect(last('state')).toMatchObject({
    source: 1,
    subtitleSettings: { scale: 122.5, delay: -100 },
    pick: 'A Fonte 2 não abriu. Continua na Fonte 1.',
  })
})

test('a source command from a previous grant cannot change the new film', async () => {
  const { on, of, last } = chromecast({ resolver: listed })
  on.hears(title)
  await settle()
  const first = last('state')!
  on.hears({ ...title, film: 'tt9000102', code: 'another' })
  await settle()
  on.hears({ ...first, type: 'source', value: 2 })
  await settle()
  expect(of('resolver')).toHaveLength(2)
  expect(last('state')).toMatchObject({ film: 'tt9000102', source: 1 })
})

test('a manual pick asks for the listed file even when it played earlier', async () => {
  const ids = ['a'.repeat(64), 'b'.repeat(64)]
  const { on, last, of } = chromecast({
    resolver: (body) => ({
      ...listed(body),
      fileId: body.failedFiles && ids[Number(body.from)],
      sourceDetails: files
        .slice(0, 2)
        .map((file, index) => ({ ...file, fileId: ids[index] })),
    }),
  })
  on.hears(title)
  await settle()
  for (const value of [2, 1]) {
    on.hears({ ...last('state'), type: 'source', value })
    await settle()
    expect(of('resolver').at(-1)).toMatchObject({
      expectedFile: ids[value - 1],
      failedFiles: [],
    })
    expect(last('state')).toMatchObject({ source: value, playing: true })
  }
  expect(JSON.stringify(on.said)).not.toContain(ids[0]!)
})

test.each([
  { type: 'source', value: 2 },
  { type: 'quality', value: 720 },
  { type: 'audio', value: 2 },
])(
  'a late $type result never asks for conversion under the next grant',
  async ({ type, value }) => {
    const delayed = Promise.withResolvers<object>()
    const { on, of, video, last } = chromecast({
      resolver: (body) =>
        body.manual
          ? delayed.promise
          : type === 'audio'
            ? dubbed(body)
            : listed(body),
    })
    on.hears(title)
    await settle()
    on.hears({ ...last('state'), type, value })
    await settle()
    expect(of('resolver').at(-1)).toMatchObject({ manual: true })
    on.hears({ ...title, film: 'tt9000102', code: 'another', position: 80_000 })
    await settle()
    delayed.resolve({
      ...listed({ from: 1 }),
      download: 'private',
      converts: true,
      sourceDetails: [{ next: 2, codec: 'HEVC' }],
    })
    await settle()
    expect(of('conversao')).toEqual([])
    expect(video).toMatchObject({ playing: true, position: 80_000 })
    expect(last('state')).toMatchObject({ film: 'tt9000102', source: 1 })
  },
)

test('it starts with its own video and channel, and none of Google\u2019s player', () => {
  const { on, shows } = chromecast()
  expect(on.options).toEqual({
    skipPlayersLoad: true,
    disableIdleTimeout: true,
    customNamespaces: { 'urn:x-cast:cloud.temestudo.finder': 'JSON' },
  })
  expect(shows).toEqual(['waiting'])
})

test('Chromecast shows only the original Brazilian badge and retires it after five seconds', async () => {
  const { on, shows, of } = chromecast({
    resolver: (body) => ({
      ...listed(body),
      details: { brazilianRating: '14' },
    }),
  })
  on.hears(title)
  await settle()
  expect(of('resolver')[0]).toMatchObject({ details: true })
  expect(shows.at(-1)).toMatchObject({ rating: '14' })
  await vi.advanceTimersByTimeAsync(6000)
  expect(shows.at(-1)).toMatchObject({
    view: { at: 'playing' },
    rating: undefined,
  })
})

test('a code plays the title from the place sent, with its subtitle, as whoever sent it', async () => {
  const { on, video, of, last, shows } = chromecast()
  on.hears(title)
  await settle()
  expect(of('receber')).toEqual([{ code: 'one-time', film: title.film }])
  expect(of('resolver')[0]).toMatchObject({
    household: 'casa-do-bruno',
    attendees: ['bruno'],
    film: 'tt9000101',
    maxResolution: 1080,
    capabilities: { video: ['H.264'], nativeContainers: ['mp4'] },
  })
  expect(video).toMatchObject({
    url: 'https://debrid.example/film.mp4',
    position: 60_000,
    playing: true,
    subtitles: '/api/legendas/a.vtt',
  })
  expect(last('title')).toMatchObject({ answer: 'opening' })
  expect(last('state')).toMatchObject({ playing: true, position: 60_000 })
  expect(shows.at(-1)).toMatchObject({ view: { name: 'O Farol' }, buttons: [] })
  // The name came with it: the grant does not open the Casa's lists.
  expect(of('transmitir')).toEqual([])
})

test('the sender turns captions off and restores them while paused, even after reconnecting', async () => {
  const { cast, video, on, of } = chromecast()
  const { connection, connect } = castLink(
    { household: 'casa-do-bruno', person: 'bruno' },
    cast.context,
    () => title.named,
  )
  const { link } = connection
  link.follow(connection.viewer)
  await connect()
  link.control(link.state().tvs![0]!.id)
  on.hears(title)
  await settle()
  const remote = liveController(link.send)
  const options = () => {
    const { frame } = link.state()
    if (frame?.type !== 'state') throw new Error('nothing plays')
    remote.receive(frame)
    return playbackLists(frame, remote).find(
      (list) => list.icon === 'subtitles',
    )?.options
  }
  expect(options()).toMatchObject([
    { label: 'Desligada', selected: false },
    { label: 'Português (Brasil)', selected: true },
  ])
  options()![0]!.run()
  expect(video).toMatchObject({ subtitles: '', playing: true })
  video.playing = false
  video.position = 135_000
  on.event('senderconnected')
  expect(link.state().frame).toMatchObject({
    position: 135_000,
    playing: false,
  })
  expect(options()![0]!.selected).toBe(true)
  options()![1]!.run()
  expect(video).toMatchObject({
    subtitles: '/api/legendas/a.vtt',
    playing: false,
    position: 135_000,
  })
  expect(options()![1]!.selected).toBe(true)
  expect(of('resolver')).toHaveLength(1)
  expect(JSON.stringify(link.state().frame)).not.toContain('.vtt')
})

test('Cast bounds the preview, reports it on reconnect and restores the profile size', async () => {
  const { on, last, video, of } = chromecast()
  on.hears(title)
  await settle()
  function adjust(type: string, value?: number) {
    const { generation, sample } = last('state')!
    on.hears({ type, generation, sample, value })
  }
  const settings = () => last('state')!.subtitleSettings
  expect(settings()).toEqual({ scale: 125, delay: 0 })
  adjust('subtitleScale', 10)
  adjust('subtitleDelay', 0.5)
  expect(settings()).toEqual({ scale: 125, delay: 0 })
  adjust('subtitles', 0)
  expect(settings()).toBeUndefined()
  adjust('subtitleScale', 1)
  on.event('senderconnected')
  adjust('subtitles', 1)
  expect(settings()).toEqual({ scale: 125, delay: 0 })
  for (const by of [1, -1]) {
    for (let i = 0; i < 201; i++) {
      adjust('subtitleScale', by)
      adjust('subtitleDelay', by)
    }
    on.event('senderconnected')
    expect(settings()).toEqual(
      by === 1 ? { scale: 200, delay: 10000 } : { scale: 50, delay: -10000 },
    )
  }
  adjust('subtitleReset')
  expect(settings()).toEqual({ scale: 125, delay: 0 })
  expect(video).toMatchObject({ playing: true, position: 60000 })
  expect(of('resolver')).toHaveLength(1)
})

test('a late subtitle command cannot change the next grant, even at the same sample', async () => {
  const { on, last, video } = chromecast()
  on.hears(title)
  await settle()
  const { generation, sample } = last('state')!
  on.hears({ type: 'subtitleScale', generation, sample, value: 1 })
  expect(last('state')!.subtitleSettings).toMatchObject({ scale: 127.5 })
  const stale = last('state')!
  on.hears({ ...title, film: 'tt9000102', code: 'two' })
  await settle()
  on.hears({
    type: 'subtitleDelay',
    generation,
    sample: stale.sample,
    value: 1,
  })
  expect(last('state')!.subtitleSettings).toEqual({ scale: 125, delay: 0 })
  on.hears({ type: 'subtitles', generation, sample, value: 0 })
  expect(video.subtitles).toBe('/api/legendas/a.vtt')
})

test.each([
  { value: 2, manual: 'quality' },
  { value: 0, manual: false },
  { value: 2, manual: false },
  { value: 0, manual: true },
  { value: 2, manual: true },
])(
  'subtitle choice $value follows a replacement file with a reordered list (manual $manual)',
  async ({ value, manual }) => {
    const tracks = [
      { id: 'a', url: 'a.vtt', language: 'pt-BR', match: 'hash' },
      { id: 'b', url: 'b.vtt', language: 'en', match: 'imdb' },
    ]
    const { on, last, video, player } = chromecast({
      resolver: ({ from }) => ({
        sourceDetails: files.slice(0, 2),
        url: from === 0 ? 'first' : 'second',
        next: Number(from) + 1,
      }),
      legendas: () => ({ subtitles: tracks }),
    })
    on.hears(title)
    await settle()
    const { generation, sample } = last('state')!
    on.hears({ type: 'subtitles', generation, sample, value })
    tracks.reverse()
    if (manual === 'quality')
      on.hears({ ...last('state'), type: 'quality', value: 720 })
    else if (manual) on.hears({ ...last('state'), type: 'source', value: 2 })
    else player.heard({ failed: 'media_error' })
    await settle()
    expect(video.url).toBe('second')
    expect(video.subtitles).toBe(value ? 'b.vtt' : '')
    expect(last('state')).toMatchObject({ selectedSubtitles: value ? 1 : 0 })
  },
)

test('the next title takes a grant of its own, once the place of this one is kept', async () => {
  const { on, asked, video } = chromecast()
  on.hears(title)
  await settle()
  video.position = 300_000
  asked.length = 0
  on.hears({ ...title, code: 'another', film: 'tt9000102' })
  await settle()
  const order = asked.map(([action]) => action)
  expect(order.slice(0, 3)).toEqual(['posicao', 'sair', 'receber'])
  expect(asked[0]![1]).toMatchObject({ film: 'tt9000101', position: 300_000 })
  expect(video.playing).toBe(true)
})

const sentBy = (on: ReturnType<typeof chromecast>['on'], type: string) =>
  on.toldTo.filter(([, message]) => message.type === type)
const second = { ...title, code: 'another', film: 'tt9000102' }

test('a title over what is on asks its sender first, opening or playing (#4921)', async () => {
  let first: (answer: object) => void = () => undefined
  const { on, of, video } = chromecast({
    resolver: ({ film }) =>
      film === title.film
        ? new Promise<object>((answer) => (first = answer))
        : { url: 'second', next: 1 },
  })
  on.hears({ ...title, replace: false }, 'tab')
  on.hears({ ...second, replace: false }, 'phone')
  await settle()
  on.hears({ ...second, replace: false }, 'phone')
  await settle()
  const busy = { type: 'title', controller: 'site', answer: 'busy' }
  expect(sentBy(on, 'title').filter(([, m]) => m.answer === 'busy')).toEqual([
    ['phone', busy],
    ['phone', busy],
  ])
  expect(of('receber')).toEqual([{ code: 'one-time', film: title.film }])
  // The first one is stuck, and the yes goes over it.
  on.hears({ ...second, replace: true }, 'phone')
  await settle()
  expect(sentBy(on, 'replaced')).toEqual([
    ['tab', { type: 'replaced', film: title.film }],
  ])
  expect(video).toMatchObject({ url: 'second', playing: true })
  first({ url: 'first', next: 1 })
  await settle()
  expect(video.url).toBe('second')
  // Only who sent it hears that it opens.
  expect(sentBy(on, 'title').at(-1)).toMatchObject([
    'phone',
    { answer: 'opening' },
  ])
})

test('a code still on its way when another title comes never plays', async () => {
  const { on, of, video, last } = chromecast({
    receber: ({ code }) =>
      code === 'one-time'
        ? new Promise<object>(() => undefined)
        : {
            household: 'casa-do-bruno',
            name: 'Casa do Bruno',
            playback: true,
            profiles: [
              { person: 'bruno', name: 'Bruno', playbackProfile: tastes },
            ],
          },
  })
  on.hears({ ...title, replace: false }, 'tab')
  await settle()
  on.hears({ ...second, film: 'tt9000103', code: 'skipped', replace: true })
  on.hears({ ...second, replace: true }, 'phone')
  await settle()
  expect(of('receber')).toEqual([
    { code: 'one-time', film: title.film },
    { code: 'another', film: second.film },
  ])
  expect(last('state')).toMatchObject({ film: 'tt9000102' })
  expect(video.playing).toBe(true)
})

test('sent again by the same page, or once it is over, a title replaces nobody', async () => {
  const { on } = chromecast()
  on.hears(title, 'tab')
  await settle()
  on.hears({ ...title, replace: true }, 'tab')
  await settle()
  on.hears({ type: 'key', key: 'back', action: 'down' })
  await settle()
  on.hears({ ...second, replace: false }, 'phone')
  await settle()
  expect(sentBy(on, 'replaced')).toEqual([])
  expect(sentBy(on, 'title').map(([, m]) => m.answer)).toEqual([
    'opening',
    'opening',
    'opening',
  ])
})

test('a code that is worth nothing leaves it waiting, and the site is told', async () => {
  const { on, last, shows, video } = chromecast({ receber: () => 401 })
  on.hears(title)
  await settle()
  expect(last('title')).toMatchObject({ answer: 'declined' })
  expect(shows.at(-1)).toBe('waiting')
  expect(video.url).toBe('')
})

test('an episode reads its own place after the grant', async () => {
  const { on, of } = chromecast()
  const episode = { episodeId: 'tt9000102', season: 1, episode: 2 }
  on.hears({ ...title, ...episode })
  await settle()
  expect(of('receber')).toEqual([{ code: 'one-time' }])
  expect(of('posicao')).toMatchObject([{ film: title.film, ...episode }])
})

test('a place refusal in the grant stops even a title with a sender position', async () => {
  const { on, of, video, shows } = chromecast({
    receber: () => ({
      household: 'casa-do-bruno',
      playback: true,
      profiles: [{ person: 'bruno', playbackProfile: tastes }],
      place: { status: 401, body: { error: 'unauthorized' } },
    }),
  })
  on.hears(title)
  await settle()
  expect(shows.at(-1)).toHaveProperty('failure')
  expect(of('posicao')).toEqual([])
  expect(of('resolver')).toEqual([])
  expect(video.url).toBe('')
})

test('a grant that ended says so on the TV', async () => {
  const { on, shows } = chromecast({ resolver: () => 401 })
  on.hears(title)
  await settle()
  expect(shows.at(-1)).toMatchObject({
    failure: 'A transmissão terminou. No Finder, transmita o título de novo.',
  })
})

test('the end of the session keeps the place and gives the grant back', async () => {
  const { on, asked, video } = chromecast()
  on.hears(title)
  await settle()
  video.position = 420_000
  asked.length = 0
  on.event('shutdown')
  await settle()
  expect(asked).toMatchObject([
    ['posicao', { position: 420_000 }],
    ['sair', {}],
  ])
})

test('with nothing on it gives the TV back, and not while a title is paused', async () => {
  const { on } = chromecast()
  on.hears(title)
  await settle()
  await vi.advanceTimersByTimeAsync(20 * 60_000)
  expect(on.stopped).toBe(false)
  on.hears({ type: 'key', key: 'back', action: 'down' })
  await settle()
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  expect(on.stopped).toBe(true)
})

test('from the site: connects, plays, seeks, stops, and says when it is lost', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ code: 'one-time' }))
  const { cast, video, of } = chromecast()
  const { connection, connect } = castLink(
    { household: 'casa-do-bruno', person: 'bruno' },
    cast.context,
    () => ({ title: 'O Farol' }),
  )
  const { link } = connection
  const ended = vi.fn<() => void>()
  connection.ends!(ended)
  link.follow(connection.viewer)
  expect(await connect()).toEqual({ is: 'connected' })
  link.control(link.state().tvs![0]!.id)
  await settle()
  expect(link.state().frame).toEqual({ type: 'idle' })

  const { type: _, code: __, named: ___, ...film } = title
  link.send({ type: 'title', ...film })
  await settle()
  expect(link.state().answer).toEqual({ answer: 'opening' })
  const remote = liveController(link.send)
  const says = () => {
    const { frame } = link.state()
    if (frame?.type !== 'state') throw new Error('nothing plays')
    remote.receive(frame)
    return frame
  }
  expect(says()).toMatchObject({ film: 'tt9000101', playing: true })
  remote.command(says(), 'seek', 500_000)
  expect(video.position).toBe(500_000)
  await vi.advanceTimersByTimeAsync(3000)
  expect(says()).toMatchObject({ position: 500_000 })
  remote.command(says(), 'pause')
  expect(video.playing).toBe(false)
  await vi.advanceTimersByTimeAsync(3000)
  remote.command(says(), 'play')
  await settle()
  expect(video.playing).toBe(true)
  expect(of('posicao').at(-1)).toMatchObject({ position: 500_000 })

  link.release()
  expect(cast.device.stopped).toBe(true)
  expect(ended).toHaveBeenCalledOnce()
  expect(link.state().tv).toBeUndefined()

  cast.resume()
  cast.end()
  expect(ended).toHaveBeenCalledTimes(2)
})

test('the site hears which title did not open, and why, and sends it again (#4174)', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ code: 'one-time' }))
  let there = false
  const { cast, video } = chromecast({
    resolver: () => (there ? { url: 'film', next: 1 } : 404),
  })
  const { connection, connect } = castLink(
    { household: 'casa-do-bruno', person: 'bruno' },
    cast.context,
    () => ({ title: 'O Farol' }),
  )
  const { link } = connection
  link.follow(connection.viewer)
  await connect()
  link.control(link.state().tvs![0]!.id)
  const { type: _, code: __, named: ___, position: ____, ...film } = title
  link.send({ type: 'title', ...film })
  await settle()
  const { failed } = remoteNow(link.state().screen, link.state().frame)
  expect(failed).toEqual({ film: film.film, why: expect.any(String) })
  there = true
  link.send({ type: 'title', film: failed!.film, chooser: 'bruno' })
  await settle()
  expect(video.playing).toBe(true)
  expect(remoteNow(link.state().screen, link.state().frame).failed).toBe(
    undefined,
  )
})

test('the remote of a Chromecast says that an Episódio has not aired, and starts the last one that did (#4920)', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ code: 'one-time' }))
  const message = 'Este episódio ainda não estreou · Sem data de estreia'
  const label = 'Assistir ao último que estreou · T1E1'
  const aired = { episode: 'tt21', season: 1, number: 1, code: 'T1E1' }
  const { cast, video, of } = chromecast({
    resolver: ({ episode }) =>
      episode === 1 ? { url: 'aired', next: 1 } : { refused: true },
  })
  const { connection, connect } = castLink(
    { household: 'casa-do-bruno', person: 'bruno' },
    cast.context,
    () => ({ title: 'Vila Serena', code: 'T1E2' }),
  )
  const { link } = connection
  link.follow(connection.viewer)
  await connect()
  link.control(link.state().tvs![0]!.id)
  unaired = { message, last: { ...aired, title: '', label } }
  link.send({
    type: 'title',
    chooser: 'bruno',
    film: 'tt2',
    episodeId: 'tt22',
    season: 1,
    episode: 2,
  })
  await settle()
  const now = () => remoteNow(link.state().screen, link.state().frame)
  expect(now().loading).toMatchObject({
    pick: message,
    choices: [label, 'Cancelar'],
  })
  link.send({ type: 'choose', value: label })
  await settle()
  expect(video).toMatchObject({ url: 'aired', playing: true })
  expect(of('resolver').at(-1)).toMatchObject({ season: 1, episode: 1 })
})

test('a confirmed title takes the place of an Episódio that has not aired (#4921)', async () => {
  const { on, last, video } = chromecast({
    resolver: ({ film }) =>
      film === second.film ? { url: 'second', next: 1 } : { refused: true },
  })
  unaired = {
    message: 'Este episódio ainda não estreou',
    last: { episode: 'tt21', season: 1, number: 1, title: '', label: 'Ver' },
  }
  on.hears({ ...title, replace: false }, 'tab')
  await settle()
  expect(last('idle')).toMatchObject({
    loading: { choices: ['Ver', 'Cancelar'] },
  })
  on.hears({ ...second, replace: true }, 'phone')
  await settle()
  expect(video).toMatchObject({ url: 'second', playing: true })
  expect(sentBy(on, 'replaced')).toEqual([
    ['tab', { type: 'replaced', film: title.film }],
  ])
})

const START = { id: 'c'.repeat(32), sent: 5000 }

test('the receiver counts the sender wait without comparing clocks', async () => {
  const { on, shows } = chromecast({ resolver: () => 409 })
  on.hears({ ...title, start: { ...START, elapsed: 7000 } }, 'tab')
  await vi.advanceTimersByTimeAsync(999)
  expect(shows.at(-1)).not.toMatchObject({ view: { delayed: true } })
  await vi.advanceTimersByTimeAsync(1)
  expect(shows.at(-1)).toMatchObject({
    view: { delayed: true, preparing: true },
  })
})

test('a title that says when it left hears at once when it came, by the clock here (#4328)', async () => {
  const { on } = chromecast()
  await vi.advanceTimersByTimeAsync(700)
  const came = startClock()
  on.hears({ ...title, start: START }, 'tab')
  // Before the place, the grant or the file.
  expect(on.toldTo.at(-1)).toEqual([
    'tab',
    { type: 'start', id: START.id, sent: came },
  ])
  await settle()
  expect(sentBy(on, 'title')).toMatchObject([['tab', { answer: 'opening' }]])
  // One that is refused the place is no start yet.
  on.hears({ ...second, start: START, replace: false }, 'phone')
  expect(sentBy(on, 'start')).toHaveLength(1)
})

test('a title from a page before that plays as it did, and hears of no start', async () => {
  const { on, video } = chromecast()
  on.hears(title)
  await settle()
  expect(video.playing).toBe(true)
  expect(sentBy(on, 'start')).toEqual([])
})

test('a launch that times out leaves the receiver open with nothing on, and the page tells of one miss (#4328)', async () => {
  const told: StartReport[] = []
  vi.stubGlobal('fetch', async (_: string, { body }: { body: string }) => {
    told.push((JSON.parse(body) as { start: StartReport }).start)
    return new Response(null, { status: 204 })
  })
  const cast = fakeCast()
  // The TV opens Finder all the same, as measured for #4325.
  cast.device.refuses = 'session_error'
  const { asked, shows } = chromecast({}, cast)
  const { connect } = castLink(
    { household: 'casa-do-bruno', person: 'bruno' },
    cast.context,
    () => undefined,
  )
  expect(await connect()).toMatchObject({ is: 'failed' })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(shows).toEqual(['waiting'])
  expect(asked).toEqual([])
  expect(cast.device.messages).toEqual([])
  expect(told).toHaveLength(1)
  expect(told[0]).toMatchObject({
    from: 'sender',
    half: {
      events: [{ type: 'started' }, { type: 'failed', why: 'connection' }],
    },
  })
})

test('a source cannot switch to another file under the same number', async () => {
  const { on, last, of } = chromecast({
    resolver: (body) => ({
      ...listed(body),
      fileId: body.manual ? 'b' : 'a',
      sourceDetails: ['a', body.manual ? 'c' : 'b'].map((fileId, i) => ({
        ...files[i],
        fileId,
      })),
    }),
  })
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'source', value: 2 })
  await settle()
  expect(last('state')).toMatchObject({ source: 1, position: title.position })
  expect(of('desfecho')).toContainEqual({
    trouble: 'source',
    reason: 'source_changed',
  })
})

test('a restriction follows only that file across lists within the current grant', async () => {
  const listing = (body: Body) => {
    const ids = body.manual ? ['b', 'd', 'c'] : ['a', 'b', 'c']
    return {
      ...listed(body),
      fileId: ids[Number(body.from)],
      sourceDetails: ids.map((fileId, i) => ({
        ...files[1],
        fileId,
        next: i + 1,
      })),
    }
  }
  const { on, last, of } = chromecast({
    resolver: (body) => (body.expectedFile === 'b' ? 451 : listing(body)),
  })
  on.hears(title)
  await settle()
  for (let attempt = 0; attempt < 2; attempt++) {
    on.hears({ ...last('state'), type: 'source', value: 2 })
    await settle()
    expect(last('state')).toMatchObject({
      source: 1,
      sources: [1, 3],
      pick: expect.stringContaining('bloqueou'),
    })
  }
  expect(of('resolver')).toHaveLength(2)
  expect(of('desfecho')).toContainEqual({ trouble: 'source', status: 451 })
  await vi.advanceTimersByTimeAsync(2500)
  on.hears({ ...last('state'), type: 'source', value: 3 })
  await settle()
  expect(last('state')).toMatchObject({ source: 3, sources: [2, 3] })
  on.hears({ ...title, code: 'another' })
  await settle()
  expect(last('state')).toMatchObject({ source: 1, sources: [1, 2, 3] })
})

test('automatic recovery skips the file refused during a manual pick', async () => {
  const ids = ['a', 'b', 'c']
  const { on, last, of, player, video } = chromecast({
    resolver: (body) => {
      if (body.manual) return 451
      const from =
        Array.isArray(body.blocked) && body.blocked.includes('b')
          ? 2
          : Number(body.from)
      return {
        ...listed({ from }),
        fileId: ids[from],
        sourceDetails: ids.map((fileId, i) => ({
          ...files[1],
          fileId,
          next: i + 1,
        })),
      }
    },
  })
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'source', value: 2 })
  await settle()
  player.heard({ failed: 'media_error' })
  await settle()
  expect(of('resolver').at(-1)).toMatchObject({ blocked: ['b'] })
  expect(video.url).toBe('https://private.example/2')
})

test.each(['ready', 'cancel', 'timeout'])(
  'a preparing copy survives a decoder failure: %s',
  async (mode) => {
    let checks = 0
    const { on, last, player, video } = chromecast({
      resolver: (body) => {
        if (body.from === 1 && (++checks === 1 || mode === 'timeout'))
          return 409
        return {
          ...listed(body),
          sourceDetails: [files[0], files[1], { ...files[1], next: 3 }],
        }
      },
    })
    on.hears(title)
    await settle()
    vi.spyOn(player, 'open').mockImplementationOnce(async () => {
      player.close()
      return 'media_decoder'
    })
    on.hears({ ...last('state'), type: 'quality', value: 720 })
    await settle()
    expect(last('state')).toMatchObject({ waiting: true })
    if (mode === 'cancel') on.hears({ ...last('state'), type: 'cancel' })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(checks).toBe(mode === 'ready' ? 2 : mode === 'cancel' ? 1 : 6)
    expect(video).toMatchObject({
      url: 'https://private.example/' + (mode === 'ready' ? '1' : '0'),
      playing: true,
      position: title.position,
    })
    expect(last('state')).not.toHaveProperty('waiting')
  },
)

test('a missing file keeps the picture without waiting or excluding a later pick', async () => {
  const { on, last, of } = chromecast({
    resolver: (body) => (body.manual ? 404 : listed(body)),
  })
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'source', value: 2 })
  await vi.advanceTimersByTimeAsync(20_000)
  expect(last('state')).toMatchObject({
    source: 1,
    sources: [1, 2],
    pick: expect.stringContaining('não está disponível'),
  })
  expect(of('resolver')).toHaveLength(2)
})

test('the receiver waits for the selected file, then keeps the pause and place', async () => {
  let checks = 0
  const { on, last, video } = chromecast({
    resolver: (body) => (body.manual && !checks++ ? 409 : listed(body)),
  })
  on.hears(title)
  await settle()
  video.playing = false
  on.hears({ ...last('state'), type: 'source', value: 2 })
  await settle()
  expect(last('state')).toMatchObject({
    source: 1,
    waiting: true,
    pick: expect.stringContaining('Preparando'),
  })
  await vi.advanceTimersByTimeAsync(10_000)
  expect(last('state')).toMatchObject({ source: 2, playing: false })
  expect(video.position).toBe(title.position)
  expect(checks).toBe(2)
})

test('cancel discards an in-flight recheck even when another pick is waiting', async () => {
  const delayed = Promise.withResolvers<object>()
  let checks = 0
  const { on, last, video, of } = chromecast({
    resolver: (body) =>
      !body.manual ? listed(body) : ++checks === 2 ? delayed.promise : 409,
  })
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'source', value: 2 })
  await vi.advanceTimersByTimeAsync(10_000)
  on.hears({ ...last('state'), type: 'cancel' })
  expect(last('state')).toMatchObject({ source: 1, pick: 'Troca cancelada.' })
  on.hears({ ...last('state'), type: 'source', value: 2 })
  await settle()
  delayed.resolve({
    ...listed({ from: 1 }),
    download: 'private',
    converts: true,
    remux: true,
  })
  await vi.advanceTimersByTimeAsync(180_000)
  expect(video.url).toBe('https://private.example/0')
  expect(last('state')).toMatchObject({
    source: 1,
    pick: expect.stringContaining('Tente novamente'),
  })
  expect(last('state')).not.toHaveProperty('waiting')
  // Two cancelled requests, then one immediate request and five rechecks in a minute.
  expect(checks).toBe(8)
  expect(of('conversao')).toHaveLength(0)
  expect(of('desfecho')).toContainEqual({ trouble: 'source', status: 409 })
})

test('seeking during replacement play keeps the last requested position', async () => {
  const { on, last, player, video } = chromecast({ resolver: listed })
  on.hears(title)
  await settle()
  const playing = Promise.withResolvers<void>()
  const play = player.play
  player.play = async () => {
    await playing.promise
    return play()
  }
  on.hears({ ...last('state'), type: 'source', value: 2 })
  await settle()
  on.hears({ ...last('state'), type: 'seek', position: 125_000 })
  on.hears({ ...last('state'), type: 'seek', position: 135_000 })
  on.hears({ ...last('state'), type: 'pause' })
  playing.resolve()
  await settle()
  expect(video.playing).toBe(false)
  video.position = 125_000
  player.heard('seeked')
  expect(video.position).toBe(135_000)
  expect(last('state')).toMatchObject({ source: 2, position: 135_000 })
})

test('a subtitle choice survives regional tags on a replacement and reconnect', async () => {
  let copy = 0
  const { on, last, video } = chromecast({
    resolver: listed,
    legendas: () => ({
      subtitles: [
        { id: 'a', language: 'pt-BR', match: 'hash', url: '/pt.vtt' },
        {
          id: 'b',
          language: copy++ ? 'en-US' : 'en',
          match: 'hash',
          url: '/en.vtt',
        },
      ],
    }),
  })
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'subtitles', value: 2 })
  expect(video.subtitles).toBe('/en.vtt')
  on.hears({ ...last('state'), type: 'source', value: 2 })
  await settle()
  on.hears({ type: 'hello' })
  expect(last('state')).toMatchObject({ source: 2, selectedSubtitles: 2 })
  expect(video.subtitles).toBe('/en.vtt')
})

test('finishing after a reconnect saves once and starts the next title unpaused', async () => {
  const { on, video, player, last, of } = chromecast()
  on.hears(title)
  await settle()
  video.position = 850_000
  on.hears({ ...last('state'), type: 'pause' })
  await settle()
  on.event('senderconnected')
  video.position = 900_000
  player.heard('ended')
  await settle()
  on.hears({ ...title, film: 'tt9000102', code: 'next', position: 135_000 })
  await settle()
  expect(of('posicao').filter((body) => 'position' in body)).toMatchObject([
    { film: title.film, position: 0 },
  ])
  expect(last('state')).toMatchObject({
    film: 'tt9000102',
    position: 135_000,
    playing: true,
  })
})

test('the sender and receiver skip a dead end during recovery without asking for conversion', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ code: 'one-time' }))
  const sourceDetails = [
    files[0],
    { next: 2, codec: 'HEVC', unplayable: true },
    { ...files[1], next: 3 },
    { next: 4, codec: 'HEVC', converts: true },
    { next: 5, codec: 'HEVC', converts: false },
  ]
  const { cast, video, player, of } = chromecast({
    resolver: (body) => ({
      ...listed(body),
      sourceDetails,
      converts: true,
      download: 'fixture',
    }),
  })
  const { connection, connect } = castLink(
    { household: 'casa-do-bruno', person: 'bruno' },
    cast.context,
    () => title.named,
  )
  const { link } = connection
  link.follow(connection.viewer)
  await connect()
  link.control(link.state().tvs![0]!.id)
  link.send({ type: 'title', film: title.film, position: title.position })
  await settle()
  expect(link.state().frame).toMatchObject({ source: 1, sources: [1, 3, 4] })
  expect(of('conversao')).toEqual([])
  player.heard({ failed: 'media_error' })
  await settle()
  expect(of('conversao')).toEqual([])
  expect(video.url).toBe('https://private.example/2')
  expect(link.state().frame).toMatchObject({ source: 3 })
  expect(of('resolver')[0]).toMatchObject({
    capabilities: { cast: true, convertLinks: true, skipUnplayable: true },
  })
})

test('the receiver does not retry a restricted file through the sender Motor or its direct link', async () => {
  localStorage.setItem('finder-motor', '1')
  onTestFinished(() => localStorage.removeItem('finder-motor'))
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ code: 'one-time' }),
  )
  vi.stubGlobal('fetch', fetcher)
  const { cast, video, of, on } = chromecast({
    resolver: (body) =>
      body.from === 0
        ? {
            url: 'https://private.example/film',
            next: 1,
            sourceDetails: [
              {
                next: 1,
                resolution: 720,
                codec: 'H.264',
                release: 'Film.x264',
              },
            ],
            download: 'fixture',
          }
        : 404,
    conversao: () => 451,
  })
  const { connection, connect } = castLink(
    { household: 'casa-do-bruno', person: 'bruno' },
    cast.context,
    () => title.named,
  )
  const { link } = connection
  link.follow(connection.viewer)
  await connect()
  link.control(link.state().tvs![0]!.id)
  link.send({ type: 'title', film: title.film, position: title.position })
  await settle()
  expect(of('conversao')).toHaveLength(1)
  expect(video.url).toBe('')
  expect(JSON.stringify(fetcher.mock.calls)).not.toContain('127.0.0.1')
  expect(JSON.stringify(on.said)).not.toMatch(/private|127\.0\.0\.1|fixture/)
})
