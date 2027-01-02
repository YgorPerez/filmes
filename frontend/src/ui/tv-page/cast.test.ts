// @vitest-environment happy-dom
// Finder's receiver on a Chromecast (#4029), over a fake Cast API: alone, and
// with the site's sender at the other end.
import { receiveFailures } from '@filmes/finder/failure-report'
import { preparingNote } from '@filmes/finder/preparation-words'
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
import { configureCast } from '../cast-sender'
import { casting, castLink } from '../cast-link'
import { storyPlayer } from '../player.fixture'
import type { BrowserLink } from '../browser-link'
import { SLOW_LAST_FILE } from '../../../test/slow-last-file'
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
  localStorage.clear()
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
    const stopped = new Promise<never>((_, fail) =>
      signal?.addEventListener('abort', () =>
        fail(new DOMException('', 'AbortError')),
      ),
    )
    const answer =
      (await Promise.race([answers[action]?.(said), stopped])) ?? 403
    return castResponse(answer)
  }
  return { request, asked }
}

function castResponse(answer: object | number) {
  if (answer instanceof Response) return answer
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
    {
      error: refusal[answer] ?? 'unauthorized',
      // It told nothing of the download, which counts in the minute of a pick.
      ...(answer === 409 && { unsure: true }),
    },
    { status: answer },
  )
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
    conversao: () => ({ audio: [] }),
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

test('a continuous stall skips the dubbed copy on the way to another original', async () => {
  const { resume, player, video } = opening(() => 100, {
    resolver: ({ from }) => ({
      url: 'abc'[Number(from)],
      next: Number(from) + 1,
      originalAudio: ['ja'],
      sourceDetails: ['ja', 'pt-BR', 'ja'].map((audio, i) => ({
        ...files[0],
        next: i + 1,
        fileId: idOf('abc'[i]!),
        audio: [audio],
      })),
    }),
  })
  await resume()
  expect(video.url).toBe('a')
  player.heard({ failed: 'media_stalled' })
  await settle()
  expect(video.url).toBe('c')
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
    panel?.options.map(({ label, selected, note }) => [label, selected, note]),
  ).toEqual([
    ['1080p', true, 'já tocou'],
    ['720p', false, 'a confirmar'],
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
      conversao: () => ({ audio: [] }),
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

/** A film in 1080p with two copies of 720p and one of 480p. The server
 * answers `status` for a file picked by hand, or opens it. */
/** Which of `rows` the server opens: the one named, or the first that is left
 * from a quality down and then up. */
function placeOf(
  rows: { fileId: string; resolution: number }[],
  { from, exactQuality, failedFiles, expectedFile }: Body,
) {
  if (expectedFile) return rows.findIndex((row) => row.fileId === expectedFile)
  const picked = Number(exactQuality)
  if (!picked) return Number(from)
  const place = ({ resolution: height }: (typeof rows)[number]) =>
    height > picked ? 9999 + height : picked - height
  const [first] = rows
    .filter(({ fileId }) => !(failedFiles as string[]).includes(fileId))
    .sort((a, b) => place(a) - place(b))
  return rows.indexOf(first!)
}
async function proving(
  status: (fileId: string) => number | object | undefined,
) {
  const rows = [1080, 720, 720, 480].map((resolution, index) => ({
    ...files[0],
    resolution,
    next: index + 1,
    fileId: 'abcd'[index]!,
    audio: ['en'],
  }))
  const { on, last, ...receiver } = chromecast({
    resolver: (body) => {
      const from = placeOf(rows, body)
      const { fileId } = rows[from]!
      return (
        (body.manual && status(fileId)) || {
          ...listed({ from }),
          fileId,
          sourceDetails: rows,
          ...(body.episode === 1 && {
            nextEpisode: { episode: 'tt9000602', season: 1, number: 2 },
          }),
        }
      )
    },
  })
  /** Each quality of the last report, with what the play knows of it. */
  const proofs = () => {
    const { qualities, qualityProofs } = last('state')!
    const known = qualityProofs as string[] | undefined
    return (qualities as number[]).map((height, index) => [
      height,
      known?.[index],
    ])
  }
  const says = async (type: string, value?: number) => {
    // The report after the last command.
    await vi.advanceTimersByTimeAsync(2500)
    on.hears({ ...last('state'), type, value })
    await settle()
  }
  on.hears(title)
  await settle()
  return { on, last, proofs, says, ...receiver }
}
const slowWith = (fileId: string) =>
  Response.json(
    { error: 'no_source', failures: { [fileId]: 'file_stalled' } },
    { status: 404 },
  )
const UNTRIED = [
  [1080, 'played'],
  [720, 'announced'],
  [480, 'announced'],
]

test.each([404, 451])(
  'a quality leaves Qualidade once its last copy answered %i, and the film stays as it was',
  async (status) => {
    // The one below, which has its turn after them, is only slow.
    const answers: Record<string, number | object> = {
      b: status,
      c: status,
      d: slowWith('d'),
    }
    const { last, proofs, says, video, of } = await proving(
      (fileId) => answers[fileId],
    )
    expect(proofs()).toEqual(UNTRIED)
    // Nothing was asked to find that out.
    expect(of('resolver')).toHaveLength(1)
    await says('subtitles', 0)
    await says('pause')
    video.position = 147_000
    await says('source', 2)
    // The other copy may still open.
    expect(proofs()).toEqual(UNTRIED)
    await says('quality', 720)
    // The copy that failed is not asked for again.
    expect(of('resolver').map((body) => body.from)).toEqual([0, 1, 2, 3])
    expect(proofs()).toEqual([
      [1080, 'played'],
      [480, 'announced'],
    ])
    expect(last('state')).toMatchObject({
      source: 1,
      selectedAudio: 1,
      selectedSubtitles: 0,
    })
    expect(video).toMatchObject({
      url: 'https://private.example/0',
      playing: false,
      position: 147_000,
      subtitles: '',
    })
  },
)

test('a provider that does not answer takes no quality away', async () => {
  const { proofs, says, of } = await proving(() => 503)
  await says('quality', 720)
  expect(of('resolver')).toHaveLength(2)
  expect(proofs()).toEqual(UNTRIED)
})

test('a quality is prepared, then plays, and is known to have played after she leaves it', async () => {
  let ready = false
  const { proofs, says, video, last } = await proving((fileId) =>
    fileId === 'd' && !ready ? 409 : undefined,
  )
  await says('quality', 480)
  expect(last('state')).toMatchObject({ waiting: true, quality: 1080 })
  expect(proofs()).toEqual([
    [1080, 'played'],
    [720, 'announced'],
    [480, 'preparing'],
  ])
  await says('cancel')
  expect(last('state')).toMatchObject({ pick: 'Troca cancelada.' })
  // It was not refused: it can still be picked.
  expect(proofs().at(-1)).toEqual([480, 'preparing'])
  ready = true
  await says('quality', 480)
  expect(video.url).toBe('https://private.example/3')
  await says('quality', 1080)
  expect(video.url).toBe('https://private.example/0')
  expect(proofs()).toEqual([
    [1080, 'played'],
    [720, 'announced'],
    [480, 'played'],
  ])
})

test('a quality that played leaves with the file of it that stopped, when it was the only one', async () => {
  const { proofs, says, player, video } = await proving(() => undefined)
  await says('quality', 480)
  expect(proofs().at(-1)).toEqual([480, 'played'])
  player.heard({ failed: 'media_error' })
  await settle()
  expect(video.url).toBe('https://private.example/1')
  expect(proofs()).toEqual([
    [1080, 'played'],
    [720, 'played'],
  ])
})

test.each(['media_error_2', 'media_stalled'])(
  'a file lost to the connection has one turn more before one above it, then gives way, and its quality stays (%s)',
  async (reason) => {
    const { proofs, says, player, video, of } = await proving(() => undefined)
    await says('quality', 480)
    player.heard({ failed: reason })
    await settle()
    // The one above opened, so the connection is back (#6253).
    expect(video.url).toBe('https://private.example/3')
    player.heard({ failed: reason })
    await settle()
    expect(video.url).toBe('https://private.example/1')
    expect(proofs()).toEqual([
      [1080, 'played'],
      [720, 'played'],
      [480, 'played'],
    ])
    // The search does not go back to it, and she may.
    const asked = of('resolver').filter(({ expectedFile }) => !expectedFile)
    expect(asked.at(-1)).toMatchObject({
      exactQuality: 480,
      failedFiles: ['d'],
    })
    await says('quality', 480)
    expect(video.url).toBe('https://private.example/3')
  },
)

test('a picked file that was only slow gives way to the other copy, and its quality stays', async () => {
  const { proofs, says, of, last } = await proving(slowWith)
  await says('quality', 720)
  // Both copies had their turn, and then the one below.
  expect(of('resolver').map((body) => body.from)).toEqual([0, 1, 2, 3])
  expect(proofs()).toEqual(UNTRIED)
  expect(last('state')).toMatchObject({
    pick: 'Esta fonte não está disponível. Escolha outra.',
  })
})

test.each([
  ['media_error_2', true],
  ['media_stalled', true],
  ['media_decoding', false],
])(
  'a picked file that did not open for %s: its quality stays, %s',
  async (reason, stays) => {
    const { proofs, says, player, video } = await proving(() => undefined)
    const open = player.open.bind(player)
    player.open = async (url, ...rest) =>
      url.endsWith('/3') ? reason : open(url, ...rest)
    await says('quality', 480)
    expect(video.url).toBe('https://private.example/0')
    expect(proofs()).toEqual(stays ? UNTRIED : UNTRIED.slice(0, 2))
  },
)

test.each([
  ['media_error_2', true],
  ['media_stalled', true],
  ['media_error', false],
])(
  'a pick that takes the film down with it for %s: the quality of the film stays, %s',
  async (reason, stays) => {
    const { proofs, says, player, video } = await proving(() => undefined)
    const open = player.open.bind(player)
    // The picked file does not open, and neither does the film once more.
    const failing = new Set(['/3', '/0'])
    player.open = async (url, ...rest) =>
      [...failing].some((end) => url.endsWith(end))
        ? reason
        : open(url, ...rest)
    await says('quality', 480)
    expect(video.url).toBe('https://private.example/1')
    expect(proofs().map(([height]) => height)).toEqual(
      stays ? [1080, 720, 480] : [720],
    )
  },
)

test('the first file lost as it opened gives way, and its quality stays', async () => {
  const { on, last, video, player, proofs } = await proving(() => undefined)
  const open = player.open.bind(player)
  player.open = async (url, ...rest) =>
    url.endsWith('/0') ? 'media_stalled' : open(url, ...rest)
  on.hears({ ...title, code: 'again' })
  await settle()
  expect(video.url).toBe('https://private.example/1')
  expect(last('state')).toMatchObject({ source: 2 })
  expect(proofs()).toEqual([
    [1080, 'announced'],
    [720, 'played'],
    [480, 'announced'],
  ])
})

test('a file the debrid was slow to open keeps its quality, and is not asked for again by itself', async () => {
  const rows = [1080, 720, 480].map((resolution, index) => ({
    ...files[0],
    resolution,
    next: index + 1,
    fileId: 'abc'[index]!,
    audio: ['en'],
  }))
  const { on, last, of, player } = chromecast({
    receber: () => ({
      household: 'casa-do-bruno',
      name: 'Casa do Bruno',
      playback: true,
      profiles: [
        {
          person: 'bruno',
          name: 'Bruno',
          playbackProfile: {
            ...tastes,
            preferredAudioLanguage: 'en',
            onlyAudioLanguages: true,
            audioLanguages: ['en'],
          },
        },
      ],
    }),
    // The server passes over the first, which is slow, until it is told to.
    resolver: ({ failedFiles, manual, from }) => {
      const gone = new Set(failedFiles as string[])
      const slow = !manual && !gone.has('a')
      const row = manual
        ? rows[Number(from)]
        : rows.slice(1).find(({ fileId }) => !gone.has(fileId))
      return row
        ? {
            ...listed({ from: row.next - 1 }),
            fileId: row.fileId,
            sourceDetails: rows,
            ...(slow && { failures: { a: 'file_stalled' } }),
          }
        : 404
    },
  })
  on.hears(title)
  await settle()
  const state = () => last('state')!
  expect(state()).toMatchObject({
    source: 2,
    qualities: [1080, 720, 480],
    qualityProofs: ['announced', 'played', 'announced'],
  })
  player.heard({ failed: 'media_error' })
  await settle()
  expect(of('resolver').at(-1)).toMatchObject({ failedFiles: ['b', 'a'] })
  expect(state()).toMatchObject({ source: 3, qualities: [1080, 480] })
  await vi.advanceTimersByTimeAsync(2500)
  on.hears({ ...state(), type: 'quality', value: 1080 })
  await settle()
  expect(state()).toMatchObject({ source: 1, quality: 1080 })
})

/** Only Portuguese starts by itself, and its one file was slow with one key and
 * refused by the other: the sender hears the question. */
async function askedOnCast() {
  vi.stubGlobal('fetch', async () => Response.json({ code: 'one-time' }))
  const receiver = chromecast({
    receber: () => ({
      household: 'casa-do-bruno',
      name: 'Casa do Bruno',
      playback: true,
      profiles: [
        {
          person: 'bruno',
          name: 'Bruno',
          playbackProfile: {
            ...tastes,
            preferredAudioLanguage: 'pt-BR',
            onlyAudioLanguages: true,
            audioLanguages: ['pt-BR'],
          },
        },
      ],
    }),
    resolver: (body) =>
      (body.acceptedAudio as string[]).includes('en')
        ? { ...listed({ from: 1 }), fileId: 'b', audio: ['en'] }
        : Response.json(SLOW_LAST_FILE, { status: 404 }),
  })
  const { connection, connect } = castLink(
    { household: 'casa-do-bruno', person: 'bruno' },
    receiver.cast.context,
    () => title.named,
  )
  const { link } = connection
  link.follow(connection.viewer)
  await connect()
  link.control(link.state().tvs![0]!.id)
  link.send({ type: 'title', film: title.film, position: title.position })
  await settle()
  const now = () => remoteNow(link.state().screen, link.state().frame)
  expect(receiver.shows.at(-1)).toMatchObject({
    view: { at: 'ask', asks: SLOW_LAST_FILE.asks },
  })
  expect(now().loading?.choices).toEqual([
    'Tentar de novo',
    'Inglês',
    'Cancelar',
  ])
  expect(receiver.of('resolver')).toHaveLength(1)
  expect(receiver.video.url).toBe('')
  const choose = async (value: string) => {
    link.send({ type: 'choose', value })
    await settle()
  }
  return { ...receiver, now, choose }
}

test('an empty Cast selection is explained even during a converter outage', async () => {
  const { on, last, shows } = chromecast({
    resolver: () =>
      Response.json(
        {
          error: 'no_source',
          conversionMessage: 'O conversor do Real-Debrid está fora do ar.',
        },
        { status: 404 },
      ),
  })
  on.hears(title)
  await settle()
  const why =
    'Nenhuma fonte deste título combina com o áudio, a qualidade e a reprodução do perfil.'
  expect(shows.at(-1)).toMatchObject({ failure: why })
  expect(last('idle')).toMatchObject({ failed: { why } })
})

async function failedConversion(status: number, reason: object) {
  const receiver = chromecast({
    resolver: ({ from }) =>
      from === 0
        ? {
            url: 'file',
            next: 1,
            download: 'a',
            sourceDetails: [{ next: 1, codec: 'HEVC' }],
          }
        : Response.json({ error: 'no_source', ...reason }, { status: 404 }),
    conversao: () => status,
  })
  receiver.on.hears(title)
  await settle()
  return receiver
}

test.each([
  'Ainda estamos verificando o conversor do Real-Debrid.',
  'Não conseguimos verificar o conversor do Real-Debrid.',
  'O conversor do Real-Debrid está fora do ar.',
])(
  'Cast and its remote explain a failed conversion without a language prompt: %s',
  async (why) => {
    const { shows, last, video } = await failedConversion(503, {
      conversionMessage: why,
    })
    expect(shows.at(-1)).toMatchObject({ failure: why })
    expect(last('idle')).toMatchObject({ failed: { why } })
    expect(video.playing).toBe(false)
  },
)

test('a refusal explains the same language choice on Cast and its phone without starting another voice', async () => {
  const message = 'Quer assistir em outro idioma?'
  const asks = { message, languages: [{ label: 'Inglês', code: 'en' }] }
  const { shows, last, video } = await failedConversion(451, { asks })
  const pick =
    'O conversor do Real-Debrid recusou este arquivo. Tente outra fonte. ' +
    message
  expect(shows.at(-1)).toMatchObject({
    view: { at: 'ask', asks: { message: pick } },
  })
  expect(last('idle')).toMatchObject({
    loading: { pick, choices: ['Tentar de novo', 'Inglês', 'Cancelar'] },
  })
  expect(video.playing).toBe(false)
})

const retry = { type: 'choose', value: 'Tentar de novo' }

function retryOnCast(again: Answers[string]) {
  let first = true
  return chromecast({
    resolver: (body) => {
      if (!first) return again(body)
      first = false
      return Response.json(SLOW_LAST_FILE, { status: 404 })
    },
  })
}

test('a single Cast retry keeps the episode, voice and position within its grant (#5539)', async () => {
  const { on, video, of } = retryOnCast(listed)
  on.hears({ ...title, episodeId: 'tt9050704', season: 2, episode: 1 })
  await settle()
  on.hears(retry)
  on.hears(retry)
  await settle()
  expect(of('receber')).toHaveLength(1)
  expect(of('resolver')).toHaveLength(2)
  expect(of('resolver')[1]).toMatchObject({
    from: 0,
    season: 2,
    episode: 1,
    audio: 'original',
  })
  expect(video).toMatchObject({ playing: true, position: title.position })
})

test.each(['cancel', 'shutdown', 'expired'])(
  'a Cast retry cannot start or save progress after %s (#5539)',
  async (end) => {
    const late = Promise.withResolvers<Response>()
    const { on, of, video, shows } = retryOnCast(() => late.promise)
    on.hears(title)
    await settle()
    on.hears(retry)
    await settle()
    expect(of('resolver')).toHaveLength(2)
    if (end === 'cancel') on.hears({ type: 'choose', value: 'Cancelar' })
    if (end === 'shutdown') on.event('shutdown')
    late.resolve(
      end === 'expired'
        ? castResponse(401)
        : Response.json(listed({ from: 0 })),
    )
    await settle()
    expect(
      shows.some((shown) => typeof shown === 'object' && shown.failure),
    ).toBe(end === 'expired')
    on.hears(retry)
    await settle()
    expect(of('resolver')).toHaveLength(2)
    expect(video.url).toBe('')
    expect(of('posicao').some((body) => 'position' in body)).toBe(false)
  },
)

test('after a last file that was only slow the sender takes another language, and Cast plays it', async () => {
  const { of, video, choose, now } = await askedOnCast()
  await choose('Inglês')
  expect(of('resolver')).toHaveLength(2)
  expect(of('resolver')[1]).toMatchObject({ acceptedAudio: ['en', 'pt-BR'] })
  expect(video).toMatchObject({
    url: 'https://private.example/1',
    playing: true,
  })
  expect(now().loading).toBeUndefined()
})

test('after a last file that was only slow the sender declines, and Cast requests nothing', async () => {
  const { of, video, choose, now } = await askedOnCast()
  await choose('Cancelar')
  await vi.advanceTimersByTimeAsync(60_000)
  expect(of('resolver')).toHaveLength(1)
  // It never gets the answer in steps, whose `advance` names a slow file.
  expect(of('resolver')[0]).not.toHaveProperty('step')
  expect(video.url).toBe('')
  expect(now().loading).toBeUndefined()
})

test('both copies of 720p fail on Cast: 1080p is not asked for, and the film goes on', async () => {
  const rows = [480, 720, 720, 1080].map((resolution, index) => ({
    ...files[0],
    resolution,
    next: index + 1,
    fileId: 'abcd'[index]!,
    audio: ['en'],
  }))
  const { on, last, of, video } = chromecast({
    resolver: (body) =>
      body.manual ? 404 : { ...listed(body), fileId: 'a', sourceDetails: rows },
  })
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'quality', value: 720 })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(
    of('resolver').map(
      ({
        exactQuality,
        anyAudio,
        manual,
        from,
        expectedFile,
        failedFiles,
      }) => ({
        exactQuality,
        anyAudio,
        manual,
        from,
        expectedFile,
        failedFiles,
      }),
    ),
  ).toEqual([
    { from: 0, failedFiles: [] },
    { manual: true, from: 1, expectedFile: 'b', failedFiles: [] },
    { manual: true, from: 2, expectedFile: 'c', failedFiles: [] },
  ])
  expect(video).toMatchObject({
    url: 'https://private.example/0',
    playing: true,
  })
  expect(last('state')).toMatchObject({
    quality: 480,
    qualities: [1080, 480],
    pick: 'Esta fonte não está disponível. Escolha outra.',
  })
})

const NEXT_ONE = {
  episode: 'tt9000602',
  season: 1,
  number: 2,
  code: 'T1E2',
  title: 'Parte 2',
}
type Row = {
  fileId: string
  resolution: number
  audio?: string
  codec?: string
  toFetch?: true
  release?: string
}
/** The film at 147 s in the first of `rows`, on a receiver that plays none of
 * the files in `dead`. The server opens none in `refused`, and ranks the rest as
 * `sources.ts` does: in the order of the list, or the language asked for before
 * any other, and in each from a quality down and then up. */
async function castFrom(
  rows: Row[],
  film?: Parameters<typeof castTv>[0]['film'],
  {
    originalAudio,
    ...playbackProfile
  }: Partial<typeof tastes> & {
    onlyAudioLanguages?: boolean
    audioLanguages?: string[]
    /** What the server says the title was made in. */
    originalAudio?: string[]
  } = {},
  converter: (download: unknown) => object | number = () => ({ audio: [] }),
  /** What the grant says of the place; an older server leaves it out. */
  place?: { position: number },
) {
  const refused = new Set<string>()
  /** What the next requests get instead of a file. */
  const replies: (Response | Promise<Response>)[] = []
  /** After how long each one fails; without it, at the end of its time. */
  const dead = new Map<string, { after?: number; why: string }>()
  let person = 'bruno'
  const listing: {
    next: number
    fileId: string
    resolution: number
    audio: string[]
  }[] = []
  /** Files that the addons list from now on. */
  const lists = (...more: Row[]) => {
    for (const { audio = 'en', ...row } of more)
      listing.push({
        ...files[0],
        ...row,
        next: listing.length + 1,
        audio: [audio],
      })
  }
  lists(...rows)
  function openedBy(body: Body) {
    if (body.manual) return listing.find((d) => d.fileId === body.expectedFile)
    const gone = new Set(body.failedFiles as string[] | undefined)
    const picked = body.exactQuality as number | undefined
    const place = (height: number) =>
      !picked ? 0 : height > picked ? 9999 + height : picked - height
    const accepted = body.acceptedAudio as string[] | undefined
    const only = body.requestedAudio ? [body.requestedAudio] : accepted
    const away = ([audio]: string[]) =>
      Number(picked && body.audio !== 'original' && audio !== body.audio)
    return listing
      .filter(
        ({ fileId, next, resolution, audio }) =>
          next > Number(body.from) &&
          !gone.has(fileId) &&
          resolution <= Number(body.maxResolution) &&
          (!only || only.includes(audio[0]!)),
      )
      .sort(
        (a, b) =>
          away(a.audio) - away(b.audio) ||
          place(a.resolution) - place(b.resolution),
      )
      .find(({ fileId }) => !refused.has(fileId))
  }
  const receiver = chromecast(
    {
      ...((Object.keys(playbackProfile).length > 0 || place) && {
        receber: () => ({
          household: 'casa-do-bruno',
          playback: true,
          ...(place && {
            place: {
              status: 200,
              body: { position: place.position, revisions: [7] },
            },
          }),
          profiles: [
            {
              person,
              name: person,
              playbackProfile: { ...tastes, ...playbackProfile },
            },
          ],
        }),
      }),
      resolver: (body) => {
        const reply = replies.shift()
        if (reply) return reply
        const file = openedBy(body)
        if (!file || refused.has(file.fileId)) return 404
        return {
          url: 'https://private.example/' + file.fileId,
          next: file.next,
          fileId: file.fileId,
          originalAudio,
          sourceDetails: listing,
          ...(film ? { download: file.fileId } : { converts: false }),
          ...(body.successor === true && { nextEpisode: NEXT_ONE }),
        }
      },
      conversao: ({ download }) => converter(download),
    },
    fakeCast(),
    film,
  )
  const { on, last, player, video, of } = receiver
  const { open } = player
  player.open = async (url, at, film, limit = 0) => {
    const reason = await open(url, at, film)
    const fails = dead.get(url.at(-1)!)
    if (!fails) return reason
    const { after = limit, why } = fails
    if (after) await new Promise((resolve) => setTimeout(resolve, after))
    return why
  }
  on.hears(title)
  await settle()
  video.position = 147_000
  const says = async (type: string, value?: number) => {
    await vi.advanceTimersByTimeAsync(2500)
    on.hears({ ...last('state'), type, value })
    await settle()
  }
  return {
    ...receiver,
    refused,
    replies,
    watches: (name: string) => void (person = name),
    lists,
    dead,
    says,
    picksVoice: (name: string) => {
      const names = last('state')!.audioNames as string[]
      return says('audio', names.indexOf(name) + 1)
    },
    plays: () => video.url.at(-1),
    state: () => last('state')!,
    breaks: async () => {
      player.heard({ failed: 'media_decoding' })
      await settle()
    },
    /** What the last requests of the resolver ask for. */
    asks: () =>
      of('resolver').map((body) =>
        Object.fromEntries(
          [
            'exactQuality',
            'anyAudio',
            'requestedAudio',
            'manual',
            'from',
            'expectedFile',
            'failedFiles',
          ]
            .filter((name) => body[name] !== undefined)
            .map((name) => [name, body[name]]),
        ),
      ),
    /** What the sender was told of the pick, each once. */
    notices: () => [
      ...new Set(
        on.said
          .filter(({ type, pick }) => type === 'state' && pick)
          .map(({ pick }) => pick),
      ),
    ],
  }
}
const IN_TIME = { why: 'media_stalled' }
const AT_ONCE = { after: 0, why: 'media_decoding' }
const FULL = { fileId: 'a', resolution: 1080 }
const [B, C, D] = ['b', 'c', 'd'].map((fileId) => ({ fileId, resolution: 720 }))
const LOW = { fileId: 'z', resolution: 480 }

test.each(['playing', 'paused'])(
  'over a film in 1080p, %s, 480p takes over on Cast once the server refused every copy of 720p',
  async (how) => {
    const cast = await castFrom([FULL, B!, C!, LOW])
    const { says, state, refused, video, asks, plays, notices } = cast
    refused.add('b').add('c')
    await says('subtitles', 0)
    if (how === 'paused') await says('pause')
    const opened = vi.spyOn(cast.player, 'open')
    await says('quality', 720)
    // The film was taken out once, for the file that plays.
    expect(opened.mock.calls.map(([url]) => url.at(-1))).toEqual(['z'])
    expect(asks().slice(1)).toEqual([
      { manual: true, from: 1, expectedFile: 'b', failedFiles: [] },
      { manual: true, from: 2, expectedFile: 'c', failedFiles: [] },
      { manual: true, from: 3, expectedFile: 'z', failedFiles: [] },
    ])
    expect(plays()).toBe('z')
    expect(video).toMatchObject({
      position: 147_000,
      playing: how === 'playing',
      subtitles: '',
    })
    expect(state()).toMatchObject({
      quality: 480,
      source: 4,
      position: 147_000,
      playing: how === 'playing',
      selectedAudio: 1,
      audioNames: ['Inglês'],
      selectedSubtitles: 0,
      pick: 'Nenhuma fonte em 720p abriu. Tocando em 480p.',
    })
    expect(notices()).toEqual([
      'Mudando para a qualidade 720p…',
      'Nenhuma fonte em 720p abriu. Tocando em 480p.',
    ])
  },
)

const AIRED = { episodeId: 'tt9000601', season: 1, episode: 1 }

// The nearest height plays by itself in an episode too (#5985).
test.each(['playing', 'paused'])(
  'over an episode in 1080p, %s, 480p takes over on Cast once no copy of 720p opened',
  async (how) => {
    const cast = await castFrom([FULL, B!, C!, LOW])
    const { on, says, state, refused, video, plays, notices } = cast
    cast.player.height = (label = 0) => label
    on.hears({ ...title, ...AIRED, code: 'episode' })
    await settle()
    video.position = 147_000
    refused.add('b').add('c')
    await says('subtitles', 0)
    if (how === 'paused') await says('pause')
    await says('quality', 720)
    expect(plays()).toBe('z')
    expect(state()).toMatchObject({
      quality: 480,
      position: 147_000,
      playing: how === 'playing',
      audioNames: ['Inglês'],
      selectedSubtitles: 0,
      pick: 'Nenhuma fonte em 720p abriu. Tocando em 480p.',
    })
    expect(notices()).toEqual([
      'Mudando para a qualidade 720p…',
      'Nenhuma fonte em 720p abriu. Tocando em 480p.',
    ])
  },
)

test('an episode whose picked quality breaks on Cast goes on in the nearest height', async () => {
  const cast = await castFrom([FULL, B!, LOW])
  cast.player.height = (label = 0) => label
  cast.on.hears({ ...title, ...AIRED, code: 'episode' })
  await settle()
  await cast.says('quality', 720)
  expect(cast.plays()).toBe('b')
  await cast.breaks()
  expect(cast.plays()).toBe('z')
  // An old app sends the other fields too: this one says that it is the TV.
  expect(cast.of('resolver').at(-1)).toMatchObject({
    exactQuality: 720,
    anyAudio: true,
    nearestQuality: true,
  })
})

test.each([{}, AIRED])(
  'a profile on original audio gets no dub on Cast in another height than the picked one (%o)',
  async (episode) => {
    const rows = [
      { ...FULL, audio: 'ja' },
      { ...B!, audio: 'ja' },
      { fileId: 'y', resolution: 540, audio: 'en' },
      { ...LOW, audio: 'ja' },
    ]
    const cast = await castFrom(rows, undefined, {
      preferredAudioLanguage: 'original',
      originalAudio: ['ja'],
    })
    cast.player.height = (label = 0) => label
    cast.on.hears({ ...title, ...episode, code: 'original' })
    await settle()
    await cast.says('quality', 720)
    expect(cast.plays()).toBe('b')
    await cast.breaks()
    expect(cast.plays()).toBe('z')
    await cast.breaks()
    expect(cast.plays()).toBe('a')
    expect(cast.of('resolver').some((body) => body.expectedFile === 'y')).toBe(
      false,
    )
    // Listed, it is left out before anything is asked for: the debrid would
    // download it first. An episode asks for the voice that plays alone.
    const picks = cast.asks().filter((asked) => asked.exactQuality === 720)
    expect(picks.length).toBeGreaterThan(0)
    for (const { failedFiles, requestedAudio } of picks)
      expect([requestedAudio, ...(failedFiles as string[])]).toContain(
        'episodeId' in episode ? 'ja' : 'y',
      )
  },
)

test('one copy of 720p still being prepared has its turn on Cast before 480p', async () => {
  const waits = { ready: false }
  const rows = [FULL, B!, LOW].map((row, index) => ({
    ...files[0],
    ...row,
    next: index + 1,
    audio: ['en'],
  }))
  const { on, last, of } = chromecast({
    resolver: ({ from }) => {
      const row = rows[Number(from)]!
      if (row.fileId === 'b' && !waits.ready) return 409
      return { ...listed({ from }), fileId: row.fileId, sourceDetails: rows }
    },
  })
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'quality', value: 720 })
  await settle()
  waits.ready = true
  await vi.advanceTimersByTimeAsync(10_000)
  expect(of('resolver').map(({ from }) => from)).toEqual([0, 1, 1])
  expect(last('state')).toMatchObject({ quality: 720 })
})

// One <video> holds the film and the file that opens (#4839).
test('a copy that fails in the receiver takes the film away, for 20 s each and 60 s in all', async () => {
  const cast = await castFrom([
    FULL,
    B!,
    C!,
    D!,
    { fileId: 'e', resolution: 720 },
  ])
  const { says, state, dead, video, plays, notices } = cast
  for (const each of 'bcde') dead.set(each, IN_TIME)
  await says('quality', 720)
  for (const each of ['b', 'c', 'd']) {
    expect(plays()).toBe(each)
    // The remote holds the place and the quality of the film meanwhile.
    expect(state()).toMatchObject({
      quality: 1080,
      position: 147_000,
      pick: 'Mudando para a qualidade 720p…',
    })
    await vi.advanceTimersByTimeAsync(19_999)
    expect(plays()).toBe(each)
    await vi.advanceTimersByTimeAsync(1)
  }
  expect(plays()).toBe('a')
  expect(video).toMatchObject({ position: 147_000, playing: true })
  expect(notices()).toEqual([
    'Mudando para a qualidade 720p…',
    'A qualidade 720p não abriu. Continua na Fonte 1.',
  ])
})

/** The film converted, in its second voice: German. */
const twoVoices = () => {
  let voice = 0
  return async () => () => ({
    start: () => undefined,
    stop: () => undefined,
    voices: {
      names: ['Inglês', 'Alemão'],
      languages: ['en', 'de'],
      language: () => ['en', 'de'][voice]!,
      on: () => voice,
      hear: (at: number, applied?: (ok: boolean) => void) => {
        voice = at
        applied?.(true)
      },
    },
  })
}
const german = (row: Row) => ({ ...row, audio: 'de' })
const CONVERTED = { ...FULL, codec: 'HEVC' }

// The condition of #4839: the picture leaves, and all of it comes back.
test.each(
  ['playing', 'paused'].flatMap((how) =>
    [1, 0].flatMap((subtitle) => [
      { how, subtitle, when: 'at once', copies: 1, fails: AT_ONCE, ms: 0 },
      {
        how,
        subtitle,
        // Its two ways, as it is and converted.
        when: 'after 40 s',
        copies: 1,
        fails: IN_TIME,
        ms: 40_000,
      },
      {
        how,
        subtitle,
        when: 'after 60 s',
        copies: 4,
        fails: IN_TIME,
        ms: 60_000,
      },
    ]),
  ),
)(
  'the film comes back $how at its place, with its voice and subtitle $subtitle, once the picked quality ($copies) failed in the receiver $when',
  async ({ how, subtitle, copies, fails, ms }) => {
    const picked = [B!, C!, D!, { fileId: 'e', resolution: 720 }]
      .slice(0, copies)
      .map(german)
    const cast = await castFrom([CONVERTED, ...picked], twoVoices())
    const { says, state, dead, video, player, plays, notices } = cast
    for (const { fileId } of picked) dead.set(fileId, fails)
    await says('audio', 2)
    await says('subtitles', subtitle)
    if (how === 'paused') await says('pause')
    const before = state()
    const starts = vi.spyOn(player, 'play')
    await says('quality', 720)
    await vi.advanceTimersByTimeAsync(Math.max(0, ms - 1))
    expect(plays() === 'a').toBe(ms === 0)
    await vi.advanceTimersByTimeAsync(1)
    expect(plays()).toBe('a')
    // A paused film does not play for a moment on its way back.
    expect(starts).toHaveBeenCalledTimes(how === 'playing' ? 1 : 0)
    const kept = { position: 147_000, playing: how === 'playing' }
    expect(video).toMatchObject({
      ...kept,
      subtitles: subtitle ? '/api/legendas/a.vtt' : '',
    })
    // All that it says is as before, but for the notice, and for a quality
    // whose last copy does not play here.
    const { sample: _, pick, ...after } = state()
    const { sample: _before, pick: _none, ...was } = before
    const gone = fails === AT_ONCE
    expect(after).toEqual({
      ...was,
      ...kept,
      selectedAudio: 2,
      selectedSubtitles: subtitle,
      quality: 1080,
      qualities: gone ? [1080] : [1080, 720],
      qualityProofs: gone ? ['played'] : ['played', 'announced'],
    })
    expect(pick).toBe('A qualidade 720p não abriu. Continua na Fonte 1.')
    expect(notices().slice(-2)).toEqual([
      'Mudando para a qualidade 720p…',
      pick,
    ])
  },
)

test.each([
  { does: [['pause']], position: 147_000, playing: false },
  { does: [['pause'], ['play']], position: 147_000, playing: true },
  { does: [['seek', 300_000]], position: 300_000, playing: true },
  {
    does: [['seek', 300_000], ['pause'], ['seek', 200_000]],
    position: 200_000,
    playing: false,
  },
] as { does: [string, number?][]; position: number; playing: boolean }[])(
  'the film comes back as the sender left it while the picked file was tried: $does',
  async ({ does, position, playing }) => {
    const { on, says, state, dead, video, plays } = await castFrom([FULL, B!])
    dead.set('b', IN_TIME)
    await says('quality', 720)
    for (const [type, to] of does) {
      await vi.advanceTimersByTimeAsync(2500)
      on.hears({ ...state(), type, ...(to && { position: to }) })
      await settle()
    }
    expect(plays()).toBe('b')
    expect(state()).toMatchObject({ position, playing })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(plays()).toBe('a')
    expect(video).toMatchObject({ position, playing })
    expect(state()).toMatchObject({ position, playing, quality: 1080 })
  },
)

// A file may only start from a whole picture near the place.
test('the film that comes back may be up to a second from where it was, and further off it is not taken for it', async () => {
  const back = async (off: number) => {
    const cast = await castFrom([FULL, B!])
    cast.dead.set('b', AT_ONCE)
    const { open } = cast.player
    cast.player.open = async (url, at, ...rest) =>
      open(url, url.endsWith('/a') ? at - off : at, ...rest)
    await cast.says('quality', 720)
    return cast
  }
  const near = await back(1000)
  expect(near.plays()).toBe('a')
  expect(near.state()).toMatchObject({ position: 146_000, quality: 1080 })
  const far = await back(1001)
  expect(far.last('idle')).toMatchObject({
    failed: { why: expect.stringMatching(/^Tentamos 2 fontes/) as string },
  })
})

test('a film that does not come back gives way to the quality below, from its place', async () => {
  const cast = await castFrom([FULL, B!, C!, D!, LOW])
  const { says, state, dead, video, plays, asks } = cast
  // The time of the pick ends with them.
  for (const each of 'bcd') dead.set(each, IN_TIME)
  dead.set('a', AT_ONCE)
  await says('quality', 720)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(plays()).toBe('z')
  expect(asks().at(-1)).toEqual({
    exactQuality: 720,
    anyAudio: true,
    from: 0,
    failedFiles: ['b', 'c', 'd', 'a'],
  })
  expect(video).toMatchObject({ position: 147_000, playing: true })
  expect(state()).toMatchObject({
    quality: 480,
    pick: 'Nenhuma fonte em 720p abriu. Tocando em 480p.',
  })
})

test('a film that does not come back, with nothing else to play, ends in a failure that is said, and its place is kept', async () => {
  const cast = await castFrom([FULL, B!])
  const { says, dead, of, last, shows, video } = cast
  for (const each of 'ab') dead.set(each, AT_ONCE)
  await says('quality', 720)
  const why = expect.stringMatching(
    /^Tentamos 2 fontes .* nenhuma abriu nesta TV/,
  ) as string
  expect(last('idle')).toMatchObject({ failed: { film: title.film, why } })
  expect(shows.at(-1)).toMatchObject({ failure: why })
  expect(video.url).toBe('')
  expect(of('posicao').at(-1)).toMatchObject({ position: 147_000 })
})

test('the sender hears the pick, and then the film as it was', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ code: 'one-time' }))
  const at = await castFrom([FULL, B!])
  const { connection, connect } = castLink(
    { household: 'casa-do-bruno', person: 'bruno' },
    at.cast.context,
    () => title.named,
  )
  const { link } = connection
  link.follow(connection.viewer)
  await connect()
  link.control(link.state().tvs![0]!.id)
  await at.says('pause')
  at.dead.set('b', IN_TIME)
  const remote = liveController(link.send)
  const now = () => {
    const { frame } = link.state()
    if (frame?.type !== 'state') throw new Error('nothing plays')
    remote.receive(frame)
    const lists = playbackLists(frame, remote)
    const on = (icon: string) =>
      lists
        .find((list) => list.icon === icon)
        ?.options.find(({ selected }) => selected)?.label
    const { pick, position, playing, buffering, waiting } = frame
    return {
      quality: on('quality'),
      subtitle: on('subtitles'),
      pick,
      position,
      playing,
      buffering,
      waiting,
    }
  }
  const film = {
    quality: '1080p',
    subtitle: 'Português (Brasil)',
    position: 147_000,
    playing: false,
    buffering: false,
    waiting: undefined,
  }
  await vi.advanceTimersByTimeAsync(2500)
  now()
  remote.command(
    at.state() as Parameters<typeof remote.command>[0],
    'quality',
    720,
  )
  await settle()
  expect(now()).toEqual({
    ...film,
    pick: 'Mudando para a qualidade 720p…',
    waiting: true,
  })
  await vi.advanceTimersByTimeAsync(20_000)
  expect(now()).toEqual({
    ...film,
    pick: 'A qualidade 720p não abriu. Continua na Fonte 1.',
  })
})

test('a picked quality that breaks on Cast goes to its other copy, then down, and up only once nothing below is left', async () => {
  const cast = await castFrom([
    FULL,
    B!,
    C!,
    LOW,
    { fileId: 'k', resolution: 2160 },
    { fileId: 'g', resolution: 900 },
  ])
  const { says, state, breaks, plays, asks, of, shows } = cast
  await says('quality', 720)
  expect(plays()).toBe('b')
  const held = {
    exactQuality: 720,
    anyAudio: true,
    from: 0,
  }
  await breaks()
  expect(plays()).toBe('c')
  expect(asks().at(-1)).toEqual({ ...held, failedFiles: ['b'] })
  expect(state().pick).toBeUndefined()
  for (const [file, quality, gone] of [
    ['z', 480, ['b', 'c']],
    ['g', 900, ['b', 'c', 'z']],
    ['a', 1080, ['b', 'c', 'z', 'g']],
  ] as const) {
    await breaks()
    expect(plays()).toBe(file)
    expect(asks().at(-1)).toEqual({ ...held, failedFiles: gone })
    expect(state()).toMatchObject({
      quality,
      pick: `Nenhuma fonte em 720p abriu. Tocando em ${quality}p.`,
    })
  }
  // The TV says it too.
  expect(shows.at(-1)).toMatchObject({
    view: { pick: 'Nenhuma fonte em 720p abriu. Tocando em 1080p.' },
  })
  await breaks()
  // The 4K is above what the device takes, and nothing is asked for twice.
  expect(plays()).toBeUndefined()
  expect(of('resolver').every((body) => body.maxResolution === 1080)).toBe(true)
  expect(cast.last('idle')).toMatchObject({
    failed: { why: expect.stringMatching(/não abriu nenhum arquivo/) },
  })
})

const VOICES = [
  FULL,
  B!,
  { fileId: 'x', resolution: 480, audio: 'de' },
  { fileId: 'y', resolution: 480 },
]
/** A language and a height in each name. The film plays in English, though she
 * asks for German. */
const inLanguage = (...names: string[]): Row[] =>
  names.map((name) => {
    const [audio, height] = name.split('-')
    return { fileId: name, resolution: Number(height), audio }
  })
const EVERY = inLanguage(
  'en-1080',
  'en-900',
  'en-720',
  'en-480',
  'de-1080',
  'de-900',
  'de-720',
  'de-480',
)
const german1st = { preferredAudioLanguage: 'de' }
const inFrench = inLanguage('fr-1080', 'fr-720', 'fr-480')

/** What plays, and then what takes over each time it breaks, to the end. */
async function untilNothing(cast: Awaited<ReturnType<typeof castFrom>>) {
  const played: string[] = []
  while (cast.video.url && played.length < 40) {
    played.push(cast.video.url.split('/').at(-1)!)
    await cast.breaks()
  }
  return played
}

// "Sempre priorize o áudio" (#4669).
test.each([
  {
    who: 'with every language',
    only: false,
    order: [
      'de-720',
      'de-480',
      'de-900',
      'de-1080',
      'en-720',
      'en-480',
      'en-900',
      'en-1080',
    ],
  },
  {
    who: 'with "Só estes" German',
    only: true,
    order: ['de-720', 'de-480', 'de-900', 'de-1080'],
  },
])(
  'a picked quality on Cast $who goes down and up in the language she asks for, not in the one that played',
  async ({ only, order }) => {
    const cast = await castFrom(EVERY, undefined, {
      ...german1st,
      onlyAudioLanguages: only,
      audioLanguages: ['de'],
    })
    const { says, asks, of } = cast
    // Only the first one of a title that does not say what it is in.
    await says('quality', 720)
    expect(await untilNothing(cast)).toEqual(order)
    expect(asks().some((body) => body.requestedAudio)).toBe(false)
    const after = of('resolver').slice(2)
    expect(
      after.every(({ audio, marksAudio }) => audio === 'de' && marksAudio),
    ).toBe(true)
    // An ordinary row never brings another language into "Só estes".
    expect(new Set(after.map((body) => String(body.acceptedAudio)))).toEqual(
      new Set([only ? 'de' : 'undefined']),
    )
  },
)

test.each([false, true])(
  'the voice she picked is the only one that plays on Cast after she picks a quality ("Só estes": %s)',
  async (only) => {
    const cast = await castFrom([...EVERY, ...inFrench], undefined, {
      ...german1st,
      onlyAudioLanguages: only,
      audioLanguages: ['de', 'fr'],
    })
    const { says, asks, of, last } = cast
    await cast.picksVoice('Francês')
    expect(cast.video.url).toMatch(/fr-1080$/)
    await says('quality', 720)
    expect(await untilNothing(cast)).toEqual(['fr-720', 'fr-480', 'fr-1080'])
    const held = asks().filter(({ exactQuality }) => exactQuality)
    expect(held.map((body) => body.requestedAudio)).toEqual(['fr', 'fr', 'fr'])
    expect(of('resolver').at(-1)!.acceptedAudio).toBeUndefined()
    expect(last('idle')).toMatchObject({
      failed: { why: expect.stringMatching(/não abriu nenhum/) as string },
    })
  },
)

// Cast orders its own list, so a worse file never comes first (#4669).
test.each(['playing', 'paused'])(
  'over a film in 720p, %s, with a 480p in the list, only the 1080p is tried on Cast, and the film comes back',
  async (how) => {
    const rows = [B!, LOW, FULL].map(german)
    const cast = await castFrom(rows, undefined, german1st)
    const { says, dead, video, player, notices, asks } = cast
    if (how === 'paused') await says('pause')
    const opened = vi.spyOn(player, 'open')
    const urls = () => opened.mock.calls.map(([url]) => url.at(-1))
    const film = { position: 147_000, playing: how === 'playing' }
    dead.set('a', AT_ONCE)
    await says('quality', 1080)
    expect(urls()).toEqual(['a', 'b'])
    expect(video).toMatchObject({
      ...film,
      url: expect.stringMatching(/b$/) as string,
    })
    expect(notices()).toEqual([
      'Mudando para a qualidade 1080p…',
      'A qualidade 1080p não abriu. Continua na Fonte 1.',
    ])
    const requests = asks().length
    await vi.advanceTimersByTimeAsync(60_000)
    expect(asks()).toHaveLength(requests)
  },
)

test('sent again after its only file stopped, a title plays it on Cast at the first tap', async () => {
  const cast = await castFrom([FULL])
  await cast.breaks()
  expect(cast.last('idle')).toMatchObject({ failed: { film: title.film } })
  cast.on.hears({ ...title, code: 'again' })
  await settle()
  expect(cast.plays()).toBe('a')
  expect(cast.asks().at(-1)).toEqual({ from: 0, failedFiles: [] })
})

// Down to the film's own place in the order: one above her pick only over a film
// in another language, before any other in it (#4669).
test.each([
  { film: 'de-1080', left: ['de-720', 'en-720'], plays: 'de-1080' },
  { film: 'en-1080', left: ['de-720', 'de-900', 'en-720'], plays: 'de-900' },
  { film: 'en-1080', left: ['de-720', 'en-720'], plays: 'en-720' },
  { film: 'de-1080', left: ['de-720', 'de-480', 'en-720'], plays: 'de-480' },
])(
  'over a film in $film, with $left and the German 720p refused, $plays plays on Cast',
  async ({ film, left, plays }) => {
    const rows = inLanguage(film, ...left)
    const { says, refused, video } = await castFrom(rows, undefined, german1st)
    refused.add('de-720')
    await says('quality', 720)
    expect(video.url.split('/').at(-1)).toBe(plays)
  },
)

/** A converted film in German alone, as the file is said to be. */
const HEARS_GERMAN = {
  start: () => undefined,
  stop: () => undefined,
  voices: {
    names: ['Alemão'],
    languages: ['de'],
    language: () => 'de',
    on: () => 0,
    hear: () => undefined,
  },
}
const oneVoice = async () => () => HEARS_GERMAN
/** How each way to open a file goes, by the file and, for the converted one,
 * "converted": after how long it is ready or fails; at once when not named. */
type Ways = Record<string, { ready: number } | { fails: number }>
const HANGS = { fails: Infinity }
const DEAD = { fails: 0 }
/** A cast whose files the converter has too. A file `opens` either as it is
 * first, or converted first, when its name does not say that it plays. */
async function castWays(
  rows: Row[],
  {
    ways,
    opens = 'as it is',
    film = oneVoice,
    says = 200,
  }: {
    ways: Ways
    opens?: string
    film?: Parameters<typeof castFrom>[1]
    says?: number
  },
) {
  const release = opens === 'as it is' ? 'Film.x264.AAC2.0' : 'Film.x264'
  const [playing, ...others] = rows
  const cast = await castFrom(
    [
      playing!,
      ...others.map((row) => (row.audio === 'de' ? { ...row, release } : row)),
    ],
    film,
    german1st,
    () => (says === 200 ? { audio: [] } : says),
  )
  cast.refused.add('de-720')
  // The one <video> has the size of the file that is in it.
  const inIt = () => rows.find(({ fileId }) => fileId === fileIn(cast))
  cast.player.height = () => inIt()?.resolution ?? 0
  const { open } = cast.player
  const opened: string[] = []
  const start = Date.now()
  const at: Record<string, number> = {}
  cast.player.open = async (...asked) => {
    const [url, , converted, limit = Infinity] = asked
    const way = url.split('/').at(-1)! + (converted ? ' converted' : '')
    opened.push(way)
    at[way] = Date.now() - start
    const reason = await open(...asked)
    const goes = ways[way] ?? { ready: 0 }
    const after = 'fails' in goes ? goes.fails : goes.ready
    const ms = Math.min(after, limit)
    if (ms) await new Promise((done) => setTimeout(done, ms))
    if (after > limit) return 'media_stalled'
    return 'fails' in goes ? 'media_decoding' : reason
  }
  return { cast, opened, at }
}
/** The two ways of a file, in the order that they are tried. */
const waysOf = (id: string, opens: string) =>
  opens === 'as it is' ? [id, `${id} converted`] : [`${id} converted`, id]
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const ABOVE = 'de-900'
const CONVERTS = 'de-900 converted'
/** A film in English, with 720p in German refused and in English ready. */
const above = (...more: string[]) =>
  inLanguage('en-1080', 'de-720', ABOVE, ...more, 'en-720')

// A file above her pick, over a film in another language, has its turn whole:
// both ways it may play, and only then a file in English (#4669).
test.each<{ opens: string; ways: Ways; says?: number; tries: string[] }>([
  { opens: 'as it is', ways: {}, tries: [ABOVE] },
  { opens: 'as it is', ways: { [ABOVE]: DEAD }, tries: [ABOVE, CONVERTS] },
  {
    opens: 'as it is',
    ways: { [ABOVE]: DEAD, [CONVERTS]: DEAD },
    tries: [ABOVE, CONVERTS, 'en-720'],
  },
  {
    opens: 'as it is',
    ways: { [ABOVE]: DEAD },
    says: 503,
    tries: [ABOVE, 'en-720'],
  },
  {
    opens: 'as it is',
    ways: { [ABOVE]: DEAD },
    says: 451,
    tries: [ABOVE, 'en-720'],
  },
  { opens: 'converted', ways: {}, tries: [CONVERTS] },
  { opens: 'converted', ways: {}, says: 503, tries: [ABOVE] },
  { opens: 'converted', ways: { [CONVERTS]: DEAD }, tries: [CONVERTS, ABOVE] },
  {
    opens: 'converted',
    ways: { [ABOVE]: DEAD, [CONVERTS]: DEAD },
    tries: [CONVERTS, ABOVE, 'en-720'],
  },
])(
  'over a film in another language on Cast, a higher file in hers that opens $opens has each way at once, with $ways and the converter saying $says: $tries',
  async ({ opens, ways, says, tries }) => {
    const { cast, opened } = await castWays(above(), { ways, opens, says })
    await cast.says('quality', 720)
    expect(opened).toEqual(tries)
    expect(fileIn(cast)).toBe(tries.at(-1)!.split(' ')[0])
  },
)

// "Até 20 segundos por modo, com possível interrupção de 40 segundos por
// arquivo." (the Owner, 2026-12-28, #4669)
test.each<{ opens: string; ways: Ways; tries: string[]; more?: string }>([
  {
    opens: 'converted',
    ways: { [CONVERTS]: HANGS, [ABOVE]: { ready: 12_000 } },
    tries: [CONVERTS, ABOVE],
  },
  {
    opens: 'as it is',
    ways: { [ABOVE]: HANGS, [CONVERTS]: { ready: 12_000 } },
    tries: [ABOVE, CONVERTS],
  },
  {
    opens: 'converted',
    ways: { [CONVERTS]: HANGS, [ABOVE]: HANGS, 'de-1080 converted': DEAD },
    more: 'de-1080',
    tries: [CONVERTS, ABOVE, 'de-1080 converted', 'de-1080'],
  },
  {
    opens: 'as it is',
    ways: {
      [ABOVE]: HANGS,
      [CONVERTS]: HANGS,
      'de-1080': DEAD,
      'de-1080 converted': DEAD,
      'en-720': { ready: 12_000 },
    },
    more: 'de-1080',
    tries: [ABOVE, CONVERTS, 'de-1080', 'de-1080 converted', 'en-720'],
  },
])(
  'each way of a file has 20 s of its own on Cast, and then the next one is tried: $tries',
  async ({ opens, ways, more, tries }) => {
    const rows = above(...(more ? [more] : []))
    const { cast, opened, at } = await castWays(rows, { ways, opens })
    await cast.says('quality', 720)
    const from = at[tries[0]!]!
    await pass(60_000)
    expect(opened).toEqual(tries)
    const silent = Object.values(ways).filter((way) => way === HANGS).length
    const times = tries.map((way) => at[way]! - from)
    expect(times).toEqual(tries.map((_, i) => Math.min(i, silent) * 20_000))
    expect(fileIn(cast)).toBe(tries.at(-1)!.split(' ')[0])
    expect(cast.video.playing).toBe(true)
  },
)

test('a converted copy over a film has its 20 s on Cast after one that the converter did not give', async () => {
  const waits: (number | undefined)[] = []
  const film: Parameters<typeof castFrom>[1] =
    async () =>
    (_, { patience }) => {
      waits.push(patience?.())
      return HEARS_GERMAN
    }
  const { cast } = await castWays(above('de-1080'), {
    film,
    opens: 'converted',
    ways: { [ABOVE]: DEAD, [CONVERTS]: HANGS },
  })
  await cast.says('quality', 720)
  await pass(20_000)
  expect(fileIn(cast)).toBe('de-1080')
  expect(waits).toEqual([undefined, undefined])
})

/** `castWays` with a player that runs each converted film as the real one does,
 * and what the receiver counts of them (#4758). */
async function counting(rows: Row[], ways: Ways) {
  let works = () => {}
  const { cast, ...rest } = await castWays(rows, {
    ways,
    opens: 'converted',
    film: async () => (_, given) => ({
      ...HEARS_GERMAN,
      start: () => void (works = () => given.works?.()),
    }),
  })
  const { open } = cast.player
  let running: Parameters<Player['open']>[2]
  const leaves = () => {
    running?.stop()
    running = undefined
  }
  cast.player.open = async (url, at, film, limit) => {
    leaves()
    running = film
    const video = { error: null as object | null }
    film?.start(video as HTMLVideoElement, at, () => undefined)
    const reason = await open(url, at, film, limit)
    if (running !== film) return reason
    if (reason === 'media_decoding') video.error = {}
    if (reason) leaves()
    else if (film) works()
    return reason
  }
  const counts = () =>
    cast.of('desfecho').filter((body) => 'conversion' in body)
  return { cast, ...rest, counts }
}
const counted = (ended: string, ms: number) => ({
  conversion: { mode: 'cast', ended, ms, wait: 20, waiting: false },
})

test('each conversion of a pick on Cast is counted once, with the 20 s it had, and changes nothing of the pick', async () => {
  const rows = above('de-1000', 'de-1080')
  const { cast, opened, at, counts } = await counting(rows, {
    [CONVERTS]: HANGS,
    [ABOVE]: DEAD,
    'de-1000 converted': HANGS,
    'de-1000': DEAD,
    'de-1080 converted': { ready: 12_000 },
  })
  await cast.says('quality', 720)
  await pass(90_000)
  const tries = [CONVERTS, ABOVE, 'de-1000 converted', 'de-1000']
  expect(opened).toEqual([...tries, 'de-1080 converted'])
  const from = at[CONVERTS]!
  expect(opened.map((way) => at[way]! - from)).toEqual([
    0, 20_000, 20_000, 40_000, 40_000,
  ])
  // Nothing else goes with them: no title, file, link or name.
  expect(counts()).toEqual([
    counted('silent', 20_000),
    counted('silent', 20_000),
    counted('answered', 12_000),
  ])
})

test('a conversion that the minute of the pick cut short on Cast is not counted, as nobody left it and its time was not whole', async () => {
  const { ways, copies } = copiesThat(
    [
      [HANGS, HANGS],
      [{ fails: 13_000 }, DEAD],
      [HANGS, HANGS],
    ],
    'converted',
  )
  const { cast, opened, at, counts } = await counting([FULL, ...copies], ways)
  await cast.says('quality', 720)
  await pass(120_000)
  expect(opened.slice(0, -1)).toEqual([
    'b converted',
    'b',
    'c converted',
    'c',
    'd converted',
  ])
  expect(at['d converted']! - at['b converted']!).toBe(53_000)
  expect(cast.plays()).toBe('a')
  expect(counts()).toEqual([
    counted('silent', 20_000),
    counted('failed', 13_000),
  ])
})

test('a conversion she cancels on Cast is one she left, and the same file picked again is no other one', async () => {
  const { ways, copies } = copiesThat([[HANGS, HANGS]], 'converted')
  const { cast, opened, counts } = await counting([FULL, ...copies], ways)
  await cast.says('quality', 720)
  await pass(5000)
  cast.on.hears({ ...cast.state(), type: 'cancel' })
  await settle()
  expect(counts()).toEqual([counted('left', 5000)])
  await cast.says('quality', 720)
  await pass(40_000)
  expect(opened.filter((way) => way === 'b converted')).toHaveLength(2)
  expect(counts()).toHaveLength(1)
})

test('a converted film that comes back after a pick on Cast is the conversion that was counted', async () => {
  const { ways, copies } = copiesThat([[HANGS, DEAD]], 'converted')
  const { cast, opened, counts } = await counting(
    [FULL, ...copies, { fileId: 'c', resolution: 480, audio: 'de' }],
    ways,
  )
  await cast.says('quality', 480)
  await pass(1000)
  expect(counts()).toEqual([counted('answered', 0)])
  await cast.says('quality', 720)
  await pass(30_000)
  expect(opened.slice(-3)).toEqual(['b converted', 'b', 'c converted'])
  expect(cast.plays()).toBe('c')
  expect(counts()).toEqual([counted('answered', 0), counted('silent', 20_000)])
})

const NOT_OPENED = 'A qualidade 720p não abriu. Continua na Fonte 1.'
const CANCELLED = 'Troca cancelada.'
type Way = Ways[string]
/** Copies of 720p in German, and what becomes of the first and the second way
 * of each one. */
function copiesThat(goes: [Way, Way][], opens: string) {
  const ways: Ways = {}
  const copies = goes.map((each, at) => {
    const fileId = 'bcd'[at]!
    const [first, second] = waysOf(fileId, opens)
    ways[first!] = each[0]
    ways[second!] = each[1]
    return { fileId, resolution: 720, audio: 'de' }
  })
  return { ways, copies }
}
const MODES = ['as it is', 'converted']

const ENDINGS: {
  ends: string
  goes: [Way, Way][]
  ms: number
  says: string
}[] = [
  { ends: 'both ways fail', goes: [[DEAD, DEAD]], ms: 0, says: NOT_OPENED },
  { ends: 'both hang', goes: [[HANGS, HANGS]], ms: 40_000, says: NOT_OPENED },
  {
    ends: 'the 60 s end in the first way of a file',
    goes: [
      [HANGS, HANGS],
      [{ fails: 5000 }, DEAD],
      [HANGS, HANGS],
    ],
    ms: 60_000,
    says: NOT_OPENED,
  },
  {
    ends: 'the 60 s end in the second way of a file',
    goes: [
      [HANGS, HANGS],
      [{ fails: 5000 }, HANGS],
      [DEAD, DEAD],
    ],
    ms: 60_000,
    says: NOT_OPENED,
  },
  {
    ends: 'she cancels in the first way',
    goes: [[HANGS, HANGS]],
    ms: 5000,
    says: CANCELLED,
  },
  {
    ends: 'she cancels in the second way',
    goes: [[HANGS, HANGS]],
    ms: 25_000,
    says: CANCELLED,
  },
]

test.each(
  ENDINGS.flatMap((ending) =>
    MODES.flatMap((opens) =>
      ['playing', 'paused'].map((how) => ({ ...ending, opens, how })),
    ),
  ),
)(
  'the film comes back $how on Cast as it was, and it is said once, when $ends, for files that open $opens first',
  async ({ goes, opens, how, ms, says }) => {
    const { ways, copies } = copiesThat(goes, opens)
    const { cast, opened } = await castWays(
      [CONVERTED, ...copies, { fileId: 'e', resolution: 720 }],
      { ways, opens, film: twoVoices() },
    )
    await cast.says('audio', 2)
    await cast.says('subtitles', 1)
    if (how === 'paused') await cast.says('pause')
    // Until its next report.
    await pass(2500)
    // The list of qualities may lose the one that did not open.
    const same = {
      position: 147_000,
      playing: how === 'playing',
      quality: 1080,
      source: 1,
      selectedAudio: 2,
      selectedSubtitles: 1,
    }
    expect(cast.state()).toMatchObject(same)
    await cast.says('quality', 720)
    await pass(Math.max(0, ms - 1))
    // It says that it changes, never that a file is being prepared.
    const pick = 'Mudando para a qualidade 720p…'
    const during = { waiting: true, quality: 1080, source: 1, pick }
    expect(cast.plays() === 'a').toBe(ms === 0)
    expect(ms ? cast.state() : during).toMatchObject(during)
    expect(cast.notices().join()).not.toContain('preparando')
    if (says === CANCELLED) cast.on.hears({ ...cast.state(), type: 'cancel' })
    await pass(1)
    const tried = opened.length
    expect(opened.at(-1)).toBe('a converted')
    // Nothing starts after it, and nothing is said again.
    await pass(120_000)
    expect(opened).toHaveLength(tried)
    expect(opened).not.toContain('e')
    expect(cast.plays()).toBe('a')
    expect(cast.video).toMatchObject({
      position: 147_000,
      playing: how === 'playing',
      subtitles: '/api/legendas/a.vtt',
    })
    expect(cast.state()).toMatchObject({ ...same, pick: says })
    expect(cast.state()).not.toHaveProperty('waiting')
    expect(cast.notices().filter((said) => said === says)).toHaveLength(1)
  },
)

const SOON = { ready: 9000 }
const LATES: { late: string; goes: [Way, Way][]; ms: number; asks?: object }[] =
  [
    { late: 'its 20 s', goes: [[{ ready: 21_000 }, DEAD]], ms: 20_000 },
    { late: 'its 20 s', goes: [[DEAD, { ready: 21_000 }]], ms: 20_000 },
    {
      late: 'the 60 s',
      goes: [
        [HANGS, HANGS],
        [{ fails: 5000 }, { ready: 18_000 }],
      ],
      ms: 60_000,
    },
    {
      late: 'the 60 s',
      goes: [
        [HANGS, { fails: 5000 }],
        [HANGS, DEAD],
        [{ ready: 18_000 }, DEAD],
      ],
      ms: 60_000,
    },
    ...[
      { late: 'a cancel', asks: { type: 'cancel' } },
      { late: 'another pick', asks: { type: 'quality', value: 480 } },
      { late: 'a pick of the film', asks: { type: 'quality', value: 1080 } },
    ].flatMap((row): (typeof LATES)[number][] => [
      { ...row, goes: [[SOON, DEAD]], ms: 5000 },
      { ...row, goes: [[DEAD, SOON]], ms: 5000 },
    ]),
  ]

// What gets ready after its time, or once she left it, opens nothing.
test.each(LATES.flatMap((row) => MODES.map((opens) => ({ ...row, opens }))))(
  'a file that is ready only after $late takes no place on Cast, when it opens $opens first ($goes)',
  async ({ late, goes, ms, asks, opens }) => {
    const { ways, copies } = copiesThat(goes, opens)
    const other = late === 'another pick'
    const { cast } = await castWays(
      [german(FULL), ...copies, ...(asks ? [german(LOW)] : [])],
      { opens, ways },
    )
    await cast.says('quality', 720)
    await pass(ms - 1)
    if (asks) cast.on.hears({ ...cast.state(), ...asks })
    await pass(1)
    const plays = other ? 'z' : 'a'
    expect(cast.plays()).toBe(plays)
    const { pick } = cast.state()
    await pass(5000)
    expect(cast.plays()).toBe(plays)
    expect(cast.state()).toMatchObject({
      pick,
      quality: other ? 480 : 1080,
      playing: true,
    })
  },
)

test('another pick during one is placed by the height of the film on Cast, not of the file being tried, and one that opens has its own', async () => {
  const rows = [german(LOW), german(FULL), german(B!)]
  const { cast, opened } = await castWays(
    [...rows, { fileId: 'y', resolution: 360, audio: 'de' }],
    { ways: { a: SOON, b: DEAD, 'b converted': DEAD } },
  )
  const picks = async (value: number) => {
    cast.on.hears({ ...cast.state(), type: 'quality', value })
    await pass(0)
  }
  await picks(1080)
  await pass(5000)
  await picks(720)
  // 360p comes after a film in 480p.
  expect(opened).toEqual(['a', 'b', 'b converted', 'z'])
  expect(cast.state()).toMatchObject({ quality: 480, source: 1 })
  await picks(1080)
  await pass(9000)
  expect(cast.state()).toMatchObject({ quality: 1080, source: 2 })
  await picks(1080)
  expect(opened.slice(4)).toEqual(['a'])
})

test.each(
  [
    { how: 'cancels', cancels: true },
    { how: 'picks another quality', cancels: false },
  ].flatMap((row) => MODES.map((opens) => ({ ...row, opens }))),
)(
  'a file that opens $opens first has its turn later on Cast when she $how before it opened, and one that failed in every way has not',
  async ({ cancels, opens }) => {
    const { ways, copies } = copiesThat(
      [
        [DEAD, DEAD],
        [DEAD, HANGS],
      ],
      opens,
    )
    const { cast, opened } = await castWays(
      [german(FULL), ...copies, german(LOW)],
      { ways, opens },
    )
    await cast.says('quality', 720)
    await pass(5000)
    if (cancels) cast.on.hears({ ...cast.state(), type: 'cancel' })
    await pass(0)
    cast.on.hears({ ...cast.state(), type: 'quality', value: 480 })
    await pass(0)
    expect(cast.plays()).toBe('z')
    for (const way of waysOf('c', opens)) ways[way] = { ready: 0 }
    const before = opened.length
    await cast.breaks()
    expect(cast.plays()).toBe('c')
    expect(opened.slice(before).join()).not.toContain('b')
  },
)

test('with nothing left in the voice she picked the film stays on Cast, and it is said', async () => {
  const cast = await castFrom(
    [...EVERY, ...inFrench.slice(0, 2)],
    undefined,
    german1st,
  )
  const { says, state, refused, video, notices } = cast
  await cast.picksVoice('Francês')
  refused.add('fr-720')
  await says('quality', 720)
  expect(video.url).toMatch(/fr-1080$/)
  expect(state()).toMatchObject({ quality: 1080 })
  expect(notices().at(-1)).toBe(
    'Esta fonte não está disponível. Escolha outra.',
  )
})

test.each([
  { voice: undefined, hers: 'de' },
  { voice: 'Francês', hers: 'fr' },
])(
  'a row marked "só em inglês" plays in English on Cast for that playback alone (voice she picked: $voice)',
  async ({ voice, hers }) => {
    const rows = [
      ...inLanguage('en-1080', 'en-720', 'en-480', 'de-1080', 'de-480'),
      ...inLanguage('fr-1080', 'fr-480'),
    ]
    const cast = await castFrom(rows, undefined, {
      ...german1st,
      onlyAudioLanguages: true,
      audioLanguages: ['de', 'fr'],
    })
    const { on, says, state, breaks, of } = cast
    cast.player.height = () => Number(cast.video.url.split('-').at(-1))
    if (voice) await cast.picksVoice(voice)
    expect(state()).toMatchObject({
      qualities: [1080, 720, 480],
      qualityNotes: ['', 'só em inglês', ''],
    })
    await says('quality', 720)
    expect(cast.video.url).toMatch(/en-720$/)
    await breaks()
    // English goes on being the first one, and hers come after it.
    expect(cast.video.url).toMatch(/en-480$/)
    expect(of('resolver').at(-1)).toMatchObject({
      audio: 'en',
      acceptedAudio: ['en', 'de', 'fr'],
      marksAudio: true,
    })
    expect(of('resolver').at(-1)!.requestedAudio).toBeUndefined()
    // An ordinary row goes back to the voice she picked, or to hers.
    await says('quality', 1080)
    expect(cast.video.url).toMatch(new RegExp(hers + '-1080$'))
    const goesBack = () => {
      expect(of('resolver').at(-1)).toMatchObject({
        audio: 'de',
        acceptedAudio: ['de', 'fr'],
      })
      expect(of('resolver').at(-1)).not.toHaveProperty('exactQuality')
    }
    // The same title again, another one, and the next episode.
    const first = { episodeId: 'tt9000601', season: 1, episode: 1 }
    for (const more of [{}, { film: 'tt9000102' }, first]) {
      on.hears({ ...title, ...more, code: 'again' })
      await settle()
      goesBack()
    }
    await says('quality', 720)
    expect(cast.video.url).toMatch(/en-720$/)
    await says('next')
    expect(of('resolver').at(-1)).toMatchObject({ season: 1, episode: 2 })
    goesBack()
  },
)

/** `count` copies of each of `names`, one after another. */
const copiesOf = (count: number, ...names: string[]) =>
  names.flatMap((name) =>
    inLanguage(...Array<string>(count).fill(name)).map((row, copy) => ({
      ...row,
      fileId: `${name}-${copy + 1}`,
    })),
  )
const numbered = (name: string, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, at) => `${name}-${from + at}`)
const fileIn = ({ video }: { video: { url: string } }) =>
  video.url.split('/').at(-1)!
/** She picked 720p over a film in English, and asks for German. */
async function manyInHers(
  count: number,
  ...more: Parameters<typeof castFrom> extends [Row[], ...infer Rest]
    ? Rest
    : never
) {
  const [film, profile = german1st, converter] = more
  const cast = await castFrom(
    [
      ...inLanguage('en-1080'),
      ...copiesOf(count, 'de-720'),
      ...inLanguage('en-720'),
    ],
    film,
    profile,
    converter,
  )
  await cast.says('quality', 720)
  return cast
}
/** What opens from now on, and how many were on their way at once. */
function openings(cast: Awaited<ReturnType<typeof castFrom>>) {
  const files: string[] = []
  let now = 0
  let most = 0
  const { open } = cast.player
  cast.player.open = async (...asked) => {
    files.push(asked[0].split('/').at(-1)!)
    most = Math.max(most, ++now)
    return open(...asked).finally(() => (now -= 1))
  }
  return { files, most: () => most }
}
const timesUp = (...slow: string[]) =>
  Response.json(
    {
      error: 'no_source',
      left: true,
      failures: Object.fromEntries(slow.map((id) => [id, 'file_stalled'])),
    },
    { status: 404 },
  )
const sendsAgain = async (
  { on }: Awaited<ReturnType<typeof castFrom>>,
  more: object = {},
) => {
  on.hears({ ...title, ...more, code: 'again' })
  await settle()
}

// "Continua tentando o idioma que pediu até esgotar as opções" (#4669): the
// eight of the automatic list (#4783) do not end a picked quality.
test('the tenth copy in hers plays on Cast, and the one in English is never asked for', async () => {
  const cast = await manyInHers(10)
  const { files } = openings(cast)
  for (const file of numbered('de-720', 1, 9)) {
    expect(fileIn(cast)).toBe(file)
    await cast.breaks()
  }
  expect(fileIn(cast)).toBe('de-720-10')
  expect(files).toEqual(numbered('de-720', 2, 10))
  expect(cast.of('resolver').at(-1)!.failedFiles).toEqual(
    numbered('de-720', 1, 9),
  )
})

test('another language plays on Cast only once every copy in hers failed, however many', async () => {
  const cast = await manyInHers(20)
  expect(await untilNothing(cast)).toEqual([
    ...numbered('de-720', 1, 20),
    'en-720',
    'en-1080',
  ])
})

test('over a film that does not come back, the copies fail one at a time on Cast, past eight, before the one in English', async () => {
  const cast = await castFrom(
    [
      ...inLanguage('en-1080'),
      ...copiesOf(12, 'de-720'),
      ...inLanguage('en-720'),
    ],
    undefined,
    german1st,
  )
  const { files, most } = openings(cast)
  const { open } = cast.player
  cast.player.open = async (...asked) =>
    (await open(...asked)) ??
    (asked[0].endsWith('en-720') ? undefined : 'media_error')
  await cast.says('quality', 720)
  expect(files).toEqual([...numbered('de-720', 1, 12), 'en-720'])
  expect(most()).toBe(1)
})

test('past eight copies in the voice she picked, no other language plays on Cast, and it says why', async () => {
  const cast = await castFrom(
    [
      ...inLanguage('en-1080', 'fr-1080'),
      ...copiesOf(10, 'fr-720'),
      ...inLanguage('en-720', 'de-720'),
    ],
    undefined,
    german1st,
  )
  await cast.picksVoice('Francês')
  await cast.says('quality', 720)
  expect(await untilNothing(cast)).toEqual([
    ...numbered('fr-720', 1, 10),
    'fr-1080',
  ])
  expect(cast.last('idle')).toMatchObject({
    failed: { why: expect.stringMatching(/não abriu nenhum/) as string },
  })
})

test('what the server skips and what the converter refused cost no turn on Cast, and are not asked for again', async () => {
  const bad = numbered('de-720', 2, 7)
  const cast = await castFrom(
    [
      ...inLanguage('en-1080'),
      ...copiesOf(18, 'de-720').map((row) =>
        bad.includes(row.fileId) ? { ...row, codec: 'HEVC' } : row,
      ),
      ...inLanguage('en-720'),
    ],
    twoVoices(),
    german1st,
    (download) => (bad.includes(download as string) ? 451 : { audio: [] }),
  )
  for (const file of numbered('de-720', 8, 9)) cast.refused.add(file)
  await cast.says('quality', 720)
  // Each one plays direct and then converted.
  const played = [...new Set(await untilNothing(cast))]
  expect(played.slice(0, 11)).toEqual([
    'de-720-1',
    ...numbered('de-720', 10, 18),
    'en-720',
  ])
  const converted = cast
    .of('conversao')
    .map(({ download }) => download as string)
    .filter((download) => bad.includes(download))
  expect(converted).toEqual(bad)
})

test.each(['Cancelar', 'another title'])(
  '%s after eight copies ends the search on Cast, which says until then that it goes on',
  async (how) => {
    const cast = await manyInHers(12)
    for (const _ of numbered('de-720', 1, 8)) await cast.breaks()
    expect(fileIn(cast)).toBe('de-720-9')
    let answers = () => {}
    cast.replies.push(
      new Promise((resolve) => {
        answers = () => resolve(timesUp())
      }),
    )
    await cast.breaks()
    // The TV and the remote both say that it looks for another one.
    expect(cast.shows.at(-1)).toMatchObject({ view: { at: 'loading' } })
    expect(cast.last('idle')).toMatchObject({
      loading: { film: title.film, choices: ['Cancelar'] },
    })
    const asked = cast.of('resolver').length
    if (how === 'Cancelar') {
      cast.on.hears({ type: 'choose', value: 'Cancelar' })
      await settle()
    } else await sendsAgain(cast, { film: 'tt9000102' })
    answers()
    await vi.advanceTimersByTimeAsync(60_000)
    const after = cast.of('resolver').slice(asked)
    expect(after.some(({ exactQuality }) => exactQuality)).toBe(false)
    expect(after.every(({ film }) => film === 'tt9000102')).toBe(true)
    // It was no end by time: the same title begins anew.
    await sendsAgain(cast)
    expect(cast.asks().at(-1)).toEqual({ from: 0, failedFiles: [] })
  },
)

// A search can take minutes: 45 s at most for each file (#4669).
test('the TV counts each copy that hangs, and the remote can end the search all along, past eight, on Cast', async () => {
  const cast = await manyInHers(12)
  const { files, most } = openings(cast)
  const { open } = cast.player
  cast.player.open = async (...asked) => {
    const [url] = asked
    await open(...asked)
    await new Promise((resolve) => setTimeout(resolve, 45_000))
    return url && 'media_stalled'
  }
  await cast.breaks()
  for (const tried of Array.from({ length: 10 }, (_, at) => at)) {
    expect(cast.shows.at(-1)).toMatchObject({ view: { at: 'loading', tried } })
    expect(cast.last('idle')).toMatchObject({
      loading: { film: title.film, choices: ['Cancelar'] },
    })
    await vi.advanceTimersByTimeAsync(45_000)
  }
  expect(files).toEqual(numbered('de-720', 2, 12))
  expect(most()).toBe(1)
  const asked = cast.of('resolver').length
  cast.on.hears({ type: 'choose', value: 'Cancelar' })
  await vi.advanceTimersByTimeAsync(120_000)
  expect(cast.of('resolver')).toHaveLength(asked)
  expect(cast.video.url).toBe('')
})

test('when the time ends with copies in hers left no other language plays on Cast, and the title sent again goes on with them', async () => {
  const cast = await manyInHers(12)
  cast.replies.push(timesUp('de-720-2', 'de-720-3'))
  await cast.breaks()
  expect(cast.video.url).toBe('')
  expect(cast.last('idle')).toMatchObject({ failed: { film: title.film } })
  await sendsAgain(cast)
  expect(fileIn(cast)).toBe('de-720-4')
  expect(cast.asks().at(-1)).toEqual({
    exactQuality: 720,
    anyAudio: true,
    from: 0,
    failedFiles: numbered('de-720', 1, 3),
  })
  // Hers to the end, then the others, and then once the ones that were slow,
  // before the one above what she picked (#6253).
  expect(await untilNothing(cast)).toEqual([
    ...numbered('de-720', 4, 12),
    'en-720',
    ...numbered('de-720', 2, 3),
    'en-1080',
  ])
  // Nothing is left: the next one begins anew.
  await sendsAgain(cast)
  expect(cast.asks().at(-1)).toEqual({ from: 0, failedFiles: [] })
})

test.each([
  ['another title', { film: 'tt9000102' }],
  ['another episode', { episodeId: 'tt9000601', season: 1, episode: 1 }],
])(
  'a search that ended by time is forgotten on Cast with %s',
  async (_, other) => {
    const cast = await manyInHers(12)
    cast.replies.push(timesUp())
    await cast.breaks()
    for (const sent of [other, {}]) {
      await sendsAgain(cast, sent)
      expect(cast.asks().at(-1)).toEqual({ from: 0, failedFiles: [] })
    }
  },
)

test('another person starts the title anew on Cast after a search that ended by time', async () => {
  const cast = await manyInHers(12)
  cast.replies.push(timesUp())
  await cast.breaks()
  cast.watches('ana')
  await sendsAgain(cast)
  expect(cast.of('resolver').at(-1)).toMatchObject({ attendees: ['ana'] })
  expect(cast.asks().at(-1)).toEqual({ from: 0, failedFiles: [] })
})

test('a list that changed since the search ended by time keeps what had its turn on Cast, and a new file has its own', async () => {
  const cast = await manyInHers(12)
  cast.replies.push(timesUp())
  await cast.breaks()
  cast.lists(...inLanguage('de-480'))
  await sendsAgain(cast)
  expect(await untilNothing(cast)).toEqual([
    ...numbered('de-720', 2, 12),
    'de-480',
    'en-720',
    'en-1080',
  ])
})

const unavailable = () =>
  Response.json({ error: 'provider_unavailable' }, { status: 503 })

test('a quality she picks on Cast after another one ended by time has all of its files', async () => {
  const low = ['v', 'w', 'x'].map((fileId) => ({ fileId, resolution: 480 }))
  const cast = await castFrom([FULL, B!, ...low])
  for (const each of 'bvwx') cast.dead.set(each, IN_TIME)
  const { files } = openings(cast)
  await cast.says('quality', 720)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(files).toEqual(['b', 'v', 'w', 'a'])
  await cast.says('quality', 480)
  expect(files.at(-1)).toBe('v')
})

/** A film in 1080p whose copies of 720p hang: the time of a pick ends with E
 * never tried. Then she does `next`, and what a new pick of 720p opens. */
async function picksAgain(
  next: (cast: Awaited<ReturnType<typeof castFrom>>) => Promise<void>,
) {
  const cast = await castFrom(
    [
      FULL,
      B!,
      C!,
      D!,
      { fileId: 'e', resolution: 720 },
      LOW,
      { fileId: 'f', resolution: 480, audio: 'fr' },
    ],
    undefined,
    { preferredAudioLanguage: 'en' },
  )
  for (const each of 'bcdef') cast.dead.set(each, IN_TIME)
  cast.dead.set('z', AT_ONCE)
  await cast.says('quality', 720)
  await vi.advanceTimersByTimeAsync(60_000)
  await next(cast)
  await vi.advanceTimersByTimeAsync(60_000)
  const { files } = openings(cast)
  await cast.says('quality', 720)
  return files[0]
}

test.each<[string, Parameters<typeof picksAgain>[0]]>([
  ['another quality', (cast) => cast.says('quality', 480)],
  [
    'another voice, though the service failed',
    (cast) => {
      cast.replies.push(unavailable())
      return cast.picksVoice('Francês')
    },
  ],
  [
    'another source, though the service failed',
    (cast) => {
      cast.replies.push(unavailable())
      return cast.says('source', 7)
    },
  ],
  [
    'a quality that opened',
    async (cast) => {
      cast.dead.delete('e')
      await cast.says('quality', 720)
      expect(cast.plays()).toBe('e')
      await cast.says('quality', 1080)
      expect(cast.plays()).toBe('a')
    },
  ],
])(
  'a search that ended by time begins anew on Cast after %s, and only then',
  async (_, next) => {
    expect(await picksAgain(next)).toBe('b')
    expect(await picksAgain(async () => {})).toBe('e')
  },
)

/** Copies by IDs as the server gives them, which end in the letters. */
const opaque = (heights: Record<string, number>) =>
  Object.entries(heights).map(([letter, resolution]) => ({
    fileId: letter.repeat(64),
    resolution,
  }))
/** The film takes 9.5 s to open from here on, which #4929 remembers. */
function opensSlowly(cast: Awaited<ReturnType<typeof castFrom>>) {
  const { open } = cast.player
  cast.player.open = (url, ...asked) => {
    if (url.endsWith('a')) vi.advanceTimersByTime(9500)
    return open(url, ...asked)
  }
}

test('a slow open is told only to the next play on Cast, with what a search that ended by time had gone through (#4929)', async () => {
  const cast = await castFrom(opaque({ a: 1080, b: 720, c: 720, d: 720 }))
  opensSlowly(cast)
  await sendsAgain(cast)
  const own = cast.of('resolver').length
  await cast.says('quality', 720)
  await cast.breaks()
  expect(cast.plays()).toBe('c')
  cast.replies.push(timesUp())
  await cast.breaks()
  // Every request of one play says the same: what it knew as it began.
  const said = cast.of('resolver').slice(own - 1)
  expect(said.length).toBeGreaterThan(3)
  for (const { observed } of said) expect(observed).toEqual(promptly('a'))
  await sendsAgain(cast)
  expect(cast.plays()).toBe('d')
  expect(cast.of('resolver').at(-1)).toMatchObject({
    exactQuality: 720,
    failedFiles: ['b'.repeat(64), 'c'.repeat(64)],
    observed: slowly('a'),
  })
})

// Only what the receiver opens by itself says how a file opens (#4961).
test.each([
  ['opens', undefined, 'b'],
  ['fails', AT_ONCE, 'a'],
  ['takes its whole time', IN_TIME, 'a'],
  ['is left while it opens', { after: 19_000, why: 'media_stalled' }, 'a'],
])(
  'a file that a pick of quality tries on Cast and that %s says nothing of how it opens',
  async (how, dead, on) => {
    const cast = await castFrom(opaque({ a: 1080, b: 720 }))
    if (dead) cast.dead.set('b', dead)
    await cast.says('quality', 720)
    if (how.startsWith('is left')) await cast.says('cancel')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(cast.plays()).toBe(on)
    await sendsAgain(cast)
    expect(cast.of('resolver').at(-1)!.observed).toEqual(promptly('a'))
  },
)

test('the files that a picked quality goes on to by itself say how they opened on Cast, and only automatic resumes are said to be ones', async () => {
  const cast = await castFrom(opaque({ a: 1080, b: 720, c: 720, d: 720 }))
  const automatic = () =>
    cast
      .of('resolver')
      .filter(({ manual }) => !manual)
      .map(({ resumed }) => resumed)
  await cast.says('quality', 720)
  cast.dead.set('c', AT_ONCE)
  await cast.breaks()
  expect(cast.plays()).toBe('d')
  cast.replies.push(timesUp())
  await cast.breaks()
  expect(automatic()).toEqual([true, false, false, false])
  // The title sent again goes on with her pick: that is none either.
  await sendsAgain(cast)
  expect(automatic().at(-1)).toBe(false)
  expect(cast.of('resolver').at(-1)).toMatchObject({
    exactQuality: 720,
    failedFiles: ['b', 'c', 'd'].map((letter) => letter.repeat(64)),
  })
  // D opened soon, and then broke.
  expect(cast.of('resolver').at(-1)!.observed).toEqual({
    ...promptly('a'),
    ...failing('c'),
  })
  // Her pick is over, and a file that breaks gives way by itself.
  await sendsAgain(cast, { film: 'tt9000102' })
  await cast.breaks()
  expect(automatic().slice(-2)).toEqual([true, true])
})

test('the wait for a download is no slow open on Cast, and each look says that it waits', async () => {
  const cast = await castFrom(opaque({ a: 1080, b: 720 }))
  const look = (status: number, error: string) =>
    Response.json({ error, fileId: 'a'.repeat(64) }, { status })
  cast.replies.push(
    look(409, 'preparing'),
    look(502, 'provider_unavailable'),
    look(409, 'preparing'),
  )
  await sendsAgain(cast)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(cast.plays()).toBe('a')
  const waits = () => cast.of('resolver').map(({ waiting }) => waiting)
  expect(waits()).toEqual([undefined, undefined, true, true, true])
  await cast.breaks()
  expect(waits().at(-1)).toBeUndefined()
  await sendsAgain(cast)
  expect(cast.of('resolver').at(-1)!.observed).toEqual(promptly('b'))
})

test('the 15 minutes of a slow open end no search, and its end forgets no slow open, on Cast (#4929)', async () => {
  const rows = opaque({ a: 1080, b: 720, c: 720, d: 720, e: 720 })
  const cast = await castFrom(rows)
  for (const each of 'bcde') cast.dead.set(each, IN_TIME)
  opensSlowly(cast)
  await sendsAgain(cast)
  await sendsAgain(cast, { film: title.film })
  expect(cast.of('resolver').at(-1)).toMatchObject({ observed: slowly('a') })
  await cast.says('quality', 720)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(cast.plays()).toBe('a')
  await vi.advanceTimersByTimeAsync(16 * 60_000)
  const { files } = openings(cast)
  await cast.says('quality', 720)
  expect(files.map((file) => file.at(-1))).toEqual(['e'])
  await vi.advanceTimersByTimeAsync(60_000)
  await sendsAgain(cast)
  expect(cast.of('resolver').at(-1)!.observed).toBeUndefined()
})

// The place comes once, with the grant (#4929); the film moves on.
test.each([
  ['with its place', { position: 90_000 }],
  ['from an older server, without it', undefined],
])(
  'a grant %s: a pick, the film that comes back, a file that breaks and the title sent again all go on from where the film is on Cast',
  async (_, place) => {
    const cast = await castFrom(
      [FULL, B!, C!, D!],
      undefined,
      undefined,
      undefined,
      place,
    )
    const reads = () =>
      cast.of('posicao').filter((body) => !('position' in body)).length
    await sendsAgain(cast, { position: place?.position })
    expect(cast.video.position).toBe(place?.position ?? 0)
    const begun = reads()
    expect(begun).toBe(place ? 0 : 2)
    const at: [string, number][] = []
    const { open } = cast.player
    cast.player.open = (url, position, ...more) => {
      at.push([url.at(-1)!, position])
      return open(url, position, ...more)
    }
    cast.video.position = 147_000
    cast.dead.set('b', AT_ONCE)
    cast.dead.set('c', AT_ONCE)
    cast.dead.set('d', AT_ONCE)
    await cast.says('quality', 720)
    cast.video.position = 180_000
    cast.dead.delete('c')
    await cast.says('source', 3)
    cast.video.position = 210_000
    cast.dead.set('c', AT_ONCE)
    await cast.breaks()
    expect(at).toEqual([
      ['b', 147_000],
      ['c', 147_000],
      ['d', 147_000],
      ['a', 147_000],
      ['c', 180_000],
      ['b', 210_000],
      ['c', 210_000],
      ['d', 210_000],
    ])
    expect(reads()).toBe(begun)
    expect(cast.last('idle')).toHaveProperty('failed')
    // Nothing says a place this time but the site, which has the last one.
    const { position } = cast.of('posicao').at(-1)!
    expect(position).toBe(210_000)
    if (place) place.position = 210_000
    at.length = 0
    await sendsAgain(cast, { position: undefined })
    expect(at[0]).toEqual(['a', place ? 210_000 : 0])
  },
)

test('Cast retries in the chosen voice with automatic quality (#5539)', async () => {
  const cast = await castFrom([...EVERY, ...inFrench], undefined, german1st)
  await cast.picksVoice('Francês')
  expect(fileIn(cast)).toBe('fr-1080')
  cast.replies.push(Response.json(SLOW_LAST_FILE, { status: 404 }))
  await cast.breaks()
  cast.on.hears(retry)
  await settle()
  expect(cast.of('resolver').at(-1)).toMatchObject({
    audio: 'fr',
    requestedAudio: 'fr',
    failedFiles: [],
  })
  expect(fileIn(cast)).toBe('fr-1080')
  expect(cast.video.position).toBe(147_000)
})

test('retry gives the picked quality another chance in the chosen voice (#5539)', async () => {
  const cast = await castFrom([...EVERY, ...inFrench], undefined, german1st)
  await cast.picksVoice('Francês')
  await cast.says('quality', 720)
  expect(fileIn(cast)).toBe('fr-720')
  cast.replies.push(Response.json(SLOW_LAST_FILE, { status: 404 }))
  await cast.breaks()
  expect(cast.last('idle')).toMatchObject({
    loading: { choices: ['Tentar de novo', 'Inglês', 'Cancelar'] },
  })
  cast.on.hears(retry)
  await settle()
  expect(cast.of('resolver').at(-1)).toMatchObject({
    exactQuality: 720,
    requestedAudio: 'fr',
    failedFiles: [],
  })
  expect(fileIn(cast)).toBe('fr-720')
  expect(cast.video.position).toBe(147_000)
})

test('another language that she takes plays from where the film is on Cast, and not from the place of the grant', async () => {
  const cast = await castFrom(
    inLanguage('de-1080', 'en-1080'),
    undefined,
    { ...german1st, onlyAudioLanguages: true, audioLanguages: ['de'] },
    undefined,
    { position: 60_000 },
  )
  expect(fileIn(cast)).toBe('de-1080')
  cast.replies.push(
    Response.json(
      {
        error: 'no_source',
        asks: { languages: [{ code: 'en', label: 'Inglês' }] },
      },
      { status: 404 },
    ),
  )
  await cast.breaks()
  cast.refused.add('de-1080')
  cast.on.hears({ type: 'choose', value: 'Inglês' })
  await settle()
  expect(fileIn(cast)).toBe('en-1080')
  expect(cast.video.position).toBe(147_000)
  // The place of the grant is read once: the site says what it has now.
  const reads = cast.of('posicao').filter((body) => !('position' in body))
  expect(reads).toHaveLength(1)
  await cast.says('pause')
  expect(cast.of('posicao').at(-1)!.revisions).not.toEqual([7])
})

test('a pick over a film that ended by time goes on with the next copy on Cast', async () => {
  const cast = await castFrom([
    FULL,
    B!,
    C!,
    D!,
    { fileId: 'e', resolution: 720 },
  ])
  for (const each of 'bcde') cast.dead.set(each, IN_TIME)
  const { files } = openings(cast)
  await cast.says('quality', 720)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(files).toEqual(['b', 'c', 'd', 'a'])
  files.length = 0
  await cast.says('quality', 720)
  await vi.advanceTimersByTimeAsync(20_000)
  // The one with no turn yet, and then the ones that may open by now.
  expect(files).toEqual(['e', 'b'])
  await vi.advanceTimersByTimeAsync(40_000)
  expect(fileIn(cast)).toBe('a')
})

test('Cast reports the verdict at eight files without offering another voice (#5538)', async () => {
  const why = 'O conversor do Real-Debrid está fora do ar.'
  const { on, of, shows, last } = chromecast({
    resolver: ({ from, askOnly }) => {
      if (askOnly)
        return Response.json(
          { error: 'no_source', conversionMessage: why },
          { status: 404 },
        )
      const next = Number(from) + 1
      return {
        url: 'file' + next,
        next,
        download: 'download' + next,
        sourceDetails: [{ next, codec: 'HEVC' }],
      }
    },
    conversao: () => 503,
  })
  on.hears(title)
  await settle()
  expect(of('resolver')).toHaveLength(9)
  expect(of('resolver').at(-1)).toMatchObject({ from: 8, askOnly: true })
  expect(of('resolver').at(-1)).not.toHaveProperty('acceptedAudio')
  expect(of('conversao').length).toBeGreaterThan(0)
  expect(shows.at(-1)).toMatchObject({ failure: why })
  expect(last('idle')).toMatchObject({ failed: { why } })
})

test('an automatic play still stops at eight files on Cast (#4783)', async () => {
  const cast = await castFrom(copiesOf(12, 'de-720'), undefined, german1st)
  expect(await untilNothing(cast)).toEqual(numbered('de-720', 1, 8))
  expect(cast.of('resolver')).toHaveLength(8)
})

// The converter's refusal of a file holds for the title, also in the list that a
// picked quality starts (#4783, #4669).
test('a file the converter refused is not asked of it again once a picked quality breaks', async () => {
  const cast = await castFrom(
    [{ fileId: 'r', resolution: 480, codec: 'HEVC' }, FULL, B!, LOW],
    twoVoices(),
    undefined,
    (download) => (download === 'r' ? 451 : { audio: [] }),
  )
  const refusals = () =>
    cast.of('conversao').filter(({ download }) => download === 'r')
  expect(cast.plays()).toBe('a')
  expect(refusals()).toHaveLength(1)
  await cast.says('quality', 720)
  expect(cast.plays()).toBe('b')
  await cast.breaks()
  expect(cast.plays()).toBe('z')
  // By hand, under the link that this list gives it: refused all the same.
  const asked = cast.of('resolver').length
  await cast.says('source', 1)
  expect(cast.of('resolver')).toHaveLength(asked)
  expect(cast.plays()).toBe('z')
  expect(cast.notices().at(-1)).toMatch(
    /^O serviço de debrid bloqueou o arquivo/,
  )
  await cast.breaks()
  expect(refusals()).toHaveLength(1)
})

test('a converted copy without the voice she picked never plays, in the pick and after it breaks', async () => {
  const has: Record<string, string[]> = { a: ['en', 'de'], c: ['en', 'de'] }
  const rows = [FULL, ...[B!, C!, LOW].map(german)]
  const cast = await castFrom(
    rows.map((row) => ({ ...row, codec: 'HEVC' })),
    async () =>
      ({ download }, { languages }) => {
        const spoken = has[download] ?? ['en']
        const wanted = languages.find((tag) => spoken.includes(tag))
        let voice = wanted ? spoken.indexOf(wanted) : 0
        return {
          start: () => undefined,
          stop: () => undefined,
          voices: {
            names: spoken,
            languages: spoken,
            language: () => spoken[voice]!,
            on: () => voice,
            hear: (at: number, applied?: (ok: boolean) => void) => {
              voice = at
              applied?.(true)
            },
          },
        }
      },
    { preferredAudioLanguage: 'en' },
  )
  await cast.says('audio', 2)
  const opened = vi.spyOn(cast.player, 'open')
  await cast.says('quality', 720)
  expect(cast.plays()).toBe('c')
  await cast.breaks()
  // The copy in 480p turns out to have English alone.
  expect(opened.mock.calls.map(([url]) => url.at(-1))).toEqual(['c'])
  expect(cast.last('idle')).toMatchObject({
    failed: { why: expect.any(String) as string },
  })
})

test('a source she picks ends the picked quality on Cast', async () => {
  const { says, breaks, asks } = await castFrom(VOICES)
  await says('quality', 720)
  await says('source', 4)
  await breaks()
  expect(asks().at(-1)).not.toHaveProperty('exactQuality')
})

test('Cast waits for a file to download once the time ended on a slow one, and plays it', async () => {
  let ready = false
  const { on, of, last, video } = chromecast({
    resolver: () =>
      ready
        ? { ...listed({ from: 1 }), fileId: 'b' }
        : Response.json(
            { error: 'preparing', failures: SLOW_LAST_FILE.failures },
            { status: 409 },
          ),
  })
  on.hears(title)
  await vi.advanceTimersByTimeAsync(20_000)
  expect(of('resolver')).toHaveLength(3)
  expect(last('idle')).toMatchObject({ loading: { film: title.film } })
  ready = true
  await vi.advanceTimersByTimeAsync(10_000)
  expect(video).toMatchObject({
    url: 'https://private.example/1',
    playing: true,
    position: 60_000,
  })
})

test('a file she picked is not replaced on Cast when it was only slow', async () => {
  const { says, of, last, video } = await proving(() =>
    Response.json(
      { error: 'no_source', failures: { d: 'file_stalled' } },
      { status: 404 },
    ),
  )
  await says('source', 4)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(of('resolver').map((body) => body.from)).toEqual([0, 3])
  expect(video.url).toBe('https://private.example/0')
  expect(last('state')).toMatchObject({
    source: 1,
    pick: 'Esta fonte não está disponível. Escolha outra.',
  })
})

test('where another language may play, Cast goes on by itself after a file that was only slow', async () => {
  const { on, of, last, video, shows } = chromecast({
    resolver: () => ({
      ...listed({ from: 1 }),
      fileId: 'b',
      audio: ['en'],
      failures: SLOW_LAST_FILE.failures,
    }),
  })
  on.hears(title)
  await settle()
  expect(of('resolver')).toHaveLength(1)
  expect(video).toMatchObject({
    url: 'https://private.example/1',
    playing: true,
  })
  expect(JSON.stringify(shows)).not.toContain('"at":"ask"')
  // The quality of the slow file is still offered.
  expect(last('state')).toMatchObject({ source: 2, qualities: [1080, 720] })
})

test('a file that stops on pause gives way paused, and the picture of the next one counts', async () => {
  const { last, proofs, says, player, video } = await proving(() => undefined)
  await says('pause')
  player.heard({ failed: 'media_error' })
  await settle()
  expect(video).toMatchObject({
    url: 'https://private.example/1',
    playing: false,
  })
  expect(last('state')).toMatchObject({ playing: false })
  expect(proofs()).toEqual([
    [720, 'played'],
    [480, 'announced'],
  ])
})

test.each(['another title', 'the next episode'])(
  'what a play learned of its qualities does not reach %s',
  async (next) => {
    const { on, proofs, says, player, video } = await proving((fileId) =>
      fileId === 'd' ? 404 : undefined,
    )
    player.height = () => [1080, 720, 720, 480][Number(video.url.at(-1))] ?? 0
    on.hears({
      ...title,
      code: 'episode',
      episodeId: 'tt9000601',
      season: 1,
      episode: 1,
    })
    await settle()
    await says('quality', 720)
    await says('quality', 480)
    expect(proofs()).toEqual([
      [1080, 'played'],
      [720, 'played'],
    ])
    if (next === 'the next episode') await says('next')
    else on.hears({ ...title, code: 'another' })
    await settle()
    expect(proofs()).toEqual(UNTRIED)
  },
)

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
  let lost: ((reason: string) => void) | undefined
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
      conversao: () => ({ audio: [] }),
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
  lost!('media_error')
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
      conversao: () => ({ audio: [] }),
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
      conversao: () => ({ audio: [] }),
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

test('Cast skips uncertain audio and incompatible containers, then keeps the seek on a manual direct pick (#5496)', async () => {
  const rows = [
    { ...files[0], next: 1, audio: ['de'] },
    { ...files[0], next: 2, audio: ['en'] },
    { ...files[0], next: 3, audio: ['en'] },
    { ...files[1], next: 4, audio: ['en'] },
  ]
  const { on, last, of, video } = chromecast({
    resolver: ({ from }) => {
      const next = Number(from) + 1
      return {
        url:
          next === 2
            ? 'second.mkv?signature=hidden'
            : 'direct-' + next + '.mp4',
        next,
        sourceDetails: rows,
        audio: next === 1 ? ['en', 'de'] : ['en'],
        ...(next >= 3 && { download: 'convertible' }),
      }
    },
  })
  on.hears(title)
  await settle()
  expect(video).toMatchObject({ url: 'direct-3.mp4', position: title.position })
  on.hears({ ...last('state'), type: 'seek', position: 147_000 })
  await settle()
  on.hears({ ...last('state'), type: 'source', value: 4 })
  await settle()
  expect(video).toMatchObject({ url: 'direct-4.mp4', position: 147_000 })
  expect(of('conversao')).toEqual([])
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
      conversao: () => ({ audio: [] }),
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
      conversao: () => ({ audio: [] }),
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

test('the badge never comes over the film while another file she picked is tried on Chromecast', async () => {
  const { on, shows, last, player } = chromecast({
    resolver: (body) =>
      body.manual
        ? Response.json({ error: 'preparing', fileId: 'b' }, { status: 409 })
        : { ...listed(body), details: { brazilianRating: '14' } },
  })
  // The film starts too slow to show it, and she picks before it runs well.
  const { now } = player
  let buffering = true
  player.now = () => ({ ...now(), buffering })
  on.hears(title)
  await settle()
  expect(shows.at(-1)).toMatchObject({ view: { at: 'playing' } })
  on.hears({ ...last('state'), type: 'source', value: 2 })
  await vi.advanceTimersByTimeAsync(10_000)
  buffering = false
  await vi.advanceTimersByTimeAsync(20_000)
  expect(last('state')).toMatchObject({ playing: true, waiting: true })
  expect(shows.at(-1)).toMatchObject({ bar: false, view: { at: 'playing' } })
  expect(
    shows.filter((show) => typeof show === 'object' && show.rating),
  ).toEqual([])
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

const OWN = `/api/legendas/${'a'.repeat(32)}.vtt`
const FITTED = `/api/legendas/${'f'.repeat(32)}.vtt`
/** A Chromecast whose subtitle was found by the title alone, and what the
 * server says of its time. */
function offTime(
  fits: (body: Body) => object | number,
  autosync = true,
  more: object[] = [],
  /** What the server knows of it as the file opens. */
  known: object = {},
  fileId = '9'.repeat(64),
) {
  const mistimed = {
    id: 'a',
    url: OWN,
    language: 'pt-BR',
    match: 'imdb',
    ...known,
  }
  return chromecast({
    receber: () => ({
      household: 'casa-do-bruno',
      name: 'Casa do Bruno',
      playback: true,
      profiles: [
        {
          person: 'bruno',
          name: 'Bruno',
          playbackProfile: { ...tastes, subtitleAutosync: autosync },
        },
      ],
    }),
    resolver: (body) => ({
      ...(defaults.resolver!(body) as object),
      sourceDetails: [{ next: 1, resolution: 1080, codec: 'H.264', fileId }],
      fileLines: 'opened',
    }),
    legendas: (body) =>
      body.alignment ? fits(body) : { subtitles: [mistimed, ...more] },
  })
}

test('a subtitle in the time of another release is changed for the corrected one, and the film goes on (#5449)', async () => {
  const { on, last, video, of } = offTime(() => ({
    answer: 'fitted',
    url: FITTED,
  }))
  on.hears(title)
  await settle()
  expect(of('legendas')[1]).toMatchObject({
    film: 'tt9000101',
    alignment: { subtitle: 'a'.repeat(32), fileLines: 'opened' },
  })
  expect(video).toMatchObject({
    subtitles: FITTED,
    playing: true,
    position: 60_000,
  })
  expect(last('state')).toMatchObject({
    selectedSubtitles: 1,
    pick: 'Legenda sincronizada automaticamente',
    subtitleSettings: { synced: true },
  })
  // Said once, and not for as long as the film plays.
  await vi.advanceTimersByTimeAsync(20_000)
  on.event('senderconnected')
  expect(last('state')).not.toHaveProperty('pick')
  expect(of('legendas')).toHaveLength(2)
})

test('the delay she set stays on the corrected subtitle, and Desfazer brings the first time back for good (#5449)', async () => {
  const answer = Promise.withResolvers<object>()
  const { on, last, video, of } = offTime(() => answer.promise)
  on.hears(title)
  await settle()
  const says = (type: string, value?: number) =>
    on.hears({ ...last('state'), type, value })
  says('subtitleDelay', 1)
  video.delay = 0
  answer.resolve({ answer: 'fitted', url: FITTED })
  await settle()
  expect(video).toMatchObject({ subtitles: FITTED, delay: 100 })
  says('subtitleUndo')
  await settle()
  expect(video).toMatchObject({ subtitles: OWN, delay: 100, playing: true })
  expect(last('state')!.subtitleSettings).toEqual({ scale: 125, delay: 100 })
  says('subtitles', 0)
  says('subtitles', 1)
  await settle()
  expect(video.subtitles).toBe(OWN)
  expect(of('legendas')).toHaveLength(2)
})

test('opened again, the file has the subtitle as she put it back, for 7 days (#5828)', async () => {
  const fitted = () => ({ answer: 'fitted', url: FITTED })
  const first = offTime(fitted)
  first.on.hears(title)
  await settle()
  first.on.hears({ ...first.last('state'), type: 'subtitleUndo' })
  await settle()
  expect(first.video.subtitles).toBe(OWN)
  // The server has its time by now, and that of another one.
  const settled = { url: FITTED, raw: OWN, synced: true, kept: true }
  const other = {
    id: 'b',
    url: OTHER_FITTED,
    raw: OTHER,
    language: 'pt-BR',
    match: 'imdb',
    synced: true,
  }
  for (const known of [{}, settled]) {
    const { on, last, video, of } = offTime(fitted, true, [other], known)
    on.hears(title)
    await settle()
    expect(video.subtitles).toBe(OWN)
    await goesOn(video, 200)
    expect(video.subtitles).toBe(OWN)
    expect(last('state')).not.toHaveProperty('pick')
    expect(of('legendas')).toHaveLength(1)
  }
  const another = offTime(fitted, true, [], {}, '8'.repeat(64))
  another.on.hears(title)
  await settle()
  expect(another.video.subtitles).toBe(FITTED)
  vi.setSystemTime(Date.now() + 7 * 24 * 3_600_000)
  const later = offTime(fitted)
  later.on.hears(title)
  await settle()
  expect(later.video.subtitles).toBe(FITTED)
})

test('a subtitle already right, or that nothing tells the time of, stays as it is (#5449)', async () => {
  for (const said of [
    { answer: 'right' },
    { answer: 'unsure', why: 'no index' },
  ]) {
    const { on, last, video, of } = offTime(() => said)
    on.hears(title)
    await settle()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(video.subtitles).toBe(OWN)
    expect(last('state')).not.toHaveProperty('pick')
    expect(of('legendas')).toHaveLength(2)
  }
})

test('a server that could not read the file is asked again, three times at most (#5449)', async () => {
  let asked = 0
  const { on, video, of } = offTime(() =>
    ++asked < 3
      ? { answer: 'unsure', why: 'unread' }
      : { answer: 'fitted', url: FITTED },
  )
  on.hears(title)
  await settle()
  expect(video.subtitles).toBe(OWN)
  await vi.advanceTimersByTimeAsync(61_000)
  expect(video.subtitles).toBe(FITTED)
  const other = offTime(() => 503)
  other.on.hears(title)
  await settle()
  await vi.advanceTimersByTimeAsync(300_000)
  expect(other.of('legendas')).toHaveLength(4)
  expect(of('legendas')).toHaveLength(4)
})

const OTHER = `/api/legendas/${'b'.repeat(32)}.vtt`
const OTHER_FITTED = `/api/legendas/${'d'.repeat(32)}.vtt`
/** Two of the language, and one of another: the first fits nothing. */
const another = (answer: object, autosync = true) =>
  offTime(
    ({ alignment }) =>
      'others' in (alignment as object)
        ? answer
        : (alignment as { subtitle: string }).subtitle === 'a'.repeat(32)
          ? { answer: 'unsure', why: 'no clear fit' }
          : { answer: 'right' },
    autosync,
    [
      { id: 'b', url: OTHER, language: 'pt-BR', match: 'imdb' },
      {
        id: 'e',
        url: `/api/legendas/${'e'.repeat(32)}.vtt`,
        language: 'en',
        match: 'imdb',
      },
    ],
  )
/** The film goes on, as its clock and the page's see it. */
async function goesOn(video: { position: number }, seconds: number) {
  for (let i = 0; i < seconds; i += 5) {
    video.position += 5000
    await vi.advanceTimersByTimeAsync(5000)
  }
}

test('after two minutes with no time another subtitle of the language takes its place, and the sender brings the first one back (#5462)', async () => {
  const { on, last, video, of } = another({
    answer: 'another',
    subtitle: 'b'.repeat(32),
    url: OTHER_FITTED,
    sure: true,
  })
  on.hears(title)
  await settle()
  await goesOn(video, 115)
  expect(video.subtitles).toBe(OWN)
  await goesOn(video, 10)
  expect(of('legendas').at(-1)).toMatchObject({
    film: 'tt9000101',
    alignment: {
      subtitle: 'a'.repeat(32),
      others: ['b'.repeat(32)],
      fileLines: 'opened',
    },
  })
  expect(video).toMatchObject({ subtitles: OTHER_FITTED, playing: true })
  expect(last('state')).toMatchObject({
    selectedSubtitles: 2,
    pick: 'A legenda estava fora de tempo e foi trocada por outra. Para voltar, abra Legenda.',
    subtitleSettings: { synced: true, replaced: true },
  })
  const asked = of('legendas').length
  await goesOn(video, 300)
  expect(of('legendas')).toHaveLength(asked)
  on.hears({ ...last('state'), type: 'subtitleUndo' })
  await settle()
  expect(video.subtitles).toBe(OWN)
  expect(last('state')).toMatchObject({ selectedSubtitles: 1 })
  expect(last('state')!.subtitleSettings).not.toHaveProperty('replaced')
  // Brought back by her: it stays, and nothing more is told.
  await goesOn(video, 400)
  expect(video.subtitles).toBe(OWN)
  expect(last('state')).not.toHaveProperty('pick')
})

test('with none better it is told once, and one picked on the sender is never changed (#5462)', async () => {
  const off =
    'Ainda não deu para acertar o tempo da legenda. Você pode ajustar em Legenda.'
  for (const picks of [false, true]) {
    const { on, last, video, of } = another({ answer: 'none' })
    on.hears(title)
    await settle()
    if (picks) {
      on.hears({ ...last('state'), type: 'subtitles', value: 1 })
      await settle()
    }
    const said: unknown[] = []
    for (let i = 0; i < 60; i++) {
      await goesOn(video, 10)
      const { pick } = last('state') as { pick?: string }
      if (pick && pick !== said.at(-1)) said.push(pick)
    }
    expect(said).toEqual([off])
    expect(video.subtitles).toBe(OWN)
    const { others } = of('legendas').at(-1)!.alignment as { others: string[] }
    expect(others).toEqual(picks ? [] : ['b'.repeat(32)])
  }
  const { on, video, of } = another({ answer: 'none' }, false)
  on.hears(title)
  await settle()
  await goesOn(video, 300)
  expect(of('legendas')).toHaveLength(1)
})

/** Two files of an episode, and the one after it. Each list has the same two
 * subtitles, whose fit to the file `fits` says. */
function severalFiles(
  fits: (alignment: Body) => object | Promise<object>,
  subtitles = (): object[] =>
    [OWN, OTHER].map((url) => ({
      id: url,
      url,
      language: 'pt-BR',
      match: 'imdb',
    })),
) {
  const fileOf = ({ episode, from }: Body) =>
    `${String(episode)}-${Number(from) + 1}`
  const cast = chromecast({
    receber: () => ({
      household: 'casa-do-bruno',
      name: 'Casa do Bruno',
      playback: true,
      profiles: [
        {
          person: 'bruno',
          name: 'Bruno',
          playbackProfile: { ...tastes, subtitleAutosync: true },
        },
      ],
    }),
    resolver: (body) => ({
      ...listed(body),
      sourceDetails: files.slice(0, 2),
      fileLines: fileOf(body),
      ...(body.episode === 1 && {
        nextEpisode: { episode: 'tt9000602', season: 1, number: 2 },
      }),
    }),
    legendas: ({ alignment }) =>
      alignment ? fits(alignment as Body) : { subtitles: subtitles() },
  })
  const questions = () =>
    cast
      .of('legendas')
      .filter(({ alignment }) => alignment && 'others' in (alignment as Body))
  return { ...cast, questions }
}
const FIRST_EPISODE = {
  ...title,
  film: 'tt9000600',
  episodeId: 'tt9000601',
  season: 1,
  episode: 1,
}
const FOUND = {
  answer: 'another',
  subtitle: 'b'.repeat(32),
  url: OTHER_FITTED,
  sure: true,
}

test.each(['the next episode', 'the next file'])(
  '%s begins with none of the times of the one before (#5457, #5345)',
  async (next) => {
    const late = Promise.withResolvers<object>()
    const swap = Promise.withResolvers<object>()
    const { on, last, video, player, questions } = severalFiles(
      ({ fileLines, others }) => {
        if (fileLines !== '1-1') return { answer: 'unsure', why: 'no index' }
        return others ? swap.promise : late.promise
      },
    )
    on.hears(FIRST_EPISODE)
    await settle()
    await goesOn(video, 125)
    expect(questions()).toHaveLength(1)
    if (next === 'the next episode')
      on.hears({ ...last('state'), type: 'next' })
    else player.heard({ failed: 'media_error' })
    await settle()
    // What was asked of the file before is answered only now.
    late.resolve({ answer: 'fitted', url: FITTED })
    swap.resolve(FOUND)
    await settle()
    expect(video).toMatchObject({ subtitles: OWN, playing: true })
    expect(last('state')!.subtitleSettings).not.toHaveProperty('synced')
    // And the two minutes are of this one alone.
    await goesOn(video, 115)
    expect(questions()).toHaveLength(1)
    await goesOn(video, 10)
    expect(questions()).toHaveLength(2)
    expect(questions()[1]).toMatchObject(
      next === 'the next episode'
        ? { episode: 2, alignment: { fileLines: '2-1' } }
        : { episode: 1, alignment: { fileLines: '1-2' } },
    )
  },
)

test('a subtitle that was right for a file is looked after again in the next one (#5457, #5345)', async () => {
  const { on, video, player, questions } = severalFiles(
    ({ fileLines, others }) => {
      if (others) return FOUND
      return fileLines === '1-1'
        ? { answer: 'right' }
        : { answer: 'unsure', why: 'no clear fit' }
    },
  )
  on.hears(FIRST_EPISODE)
  await settle()
  await goesOn(video, 200)
  expect(questions()).toHaveLength(0)
  player.heard({ failed: 'media_error' })
  await settle()
  await goesOn(video, 125)
  expect(questions()).toHaveLength(1)
  expect(video.subtitles).toBe(OTHER_FITTED)
})

test('the subtitle that took the place of another goes on in the next file, in a time of its own there, and she can go back (#5462, #5607)', async () => {
  const { on, last, video, player, questions } = severalFiles(
    ({ fileLines, others }) =>
      others && fileLines === '1-1'
        ? FOUND
        : others
          ? { answer: 'none' }
          : { answer: 'unsure', why: 'no clear fit' },
  )
  on.hears(FIRST_EPISODE)
  await settle()
  await goesOn(video, 125)
  expect(video.subtitles).toBe(OTHER_FITTED)
  on.hears({ ...last('state'), type: 'subtitleDelay', value: 1 })
  player.heard({ failed: 'media_error' })
  await settle()
  expect(video).toMatchObject({ subtitles: OTHER, delay: 0 })
  expect(last('state')).toMatchObject({
    selectedSubtitles: 2,
    subtitleSettings: { replaced: true, delay: 0 },
  })
  expect(last('state')!.pick ?? '').not.toMatch(/foi trocada/)
  await goesOn(video, 115)
  expect(questions()).toHaveLength(1)
  await goesOn(video, 10)
  expect(questions()[1]).toMatchObject({
    alignment: { subtitle: 'b'.repeat(32), others: [], fileLines: '1-2' },
  })
  on.hears({ ...last('state'), type: 'subtitleUndo' })
  await settle()
  expect(video.subtitles).toBe(OWN)
  expect(last('state')!.subtitleSettings).not.toHaveProperty('replaced')
})

test('one that has its time in the next file comes before the one that took its place, and her own pick before both (#5462, #5607)', async () => {
  for (const [picks, time] of [
    [false, { synced: true }],
    // One Casa confirmed it for that file, and it is still checked.
    [false, { kept: true }],
    [true, { synced: true }],
  ] as const) {
    let aligned = false
    // The next file lists the first one in its time, under another id.
    const { on, last, video, player } = severalFiles(
      ({ others }) =>
        others ? FOUND : { answer: 'unsure', why: 'no clear fit' },
      () => [
        {
          id: aligned ? 'aligned' : 'a',
          url: aligned ? FITTED : OWN,
          ...(aligned && { raw: OWN, ...time }),
          language: 'pt-BR',
          match: 'imdb',
        },
        {
          id: aligned ? 'renamed' : 'b',
          url: OTHER,
          language: 'pt-BR',
          match: 'imdb',
        },
      ],
    )
    on.hears(FIRST_EPISODE)
    await settle()
    if (picks) on.hears({ ...last('state'), type: 'subtitles', value: 2 })
    else await goesOn(video, 125)
    await settle()
    expect(video.subtitles).toBe(picks ? OTHER : OTHER_FITTED)
    aligned = true
    player.heard({ failed: 'media_error' })
    await settle()
    expect(video.subtitles).toBe(picks ? OTHER : FITTED)
    expect(last('state')!.subtitleSettings).not.toHaveProperty('replaced')
  }
})

test('each episode tells once that no subtitle has a time (#5457, #5345)', async () => {
  const { on, last, video } = severalFiles(({ others }) =>
    others ? { answer: 'none' } : { answer: 'unsure', why: 'no clear fit' },
  )
  on.hears(FIRST_EPISODE)
  await settle()
  for (let episode = 1; episode <= 2; episode++) {
    await goesOn(video, 125)
    expect(last('state')!.pick).toMatch(/^Ainda não deu para acertar/)
    if (episode === 1) on.hears({ ...last('state'), type: 'next' })
    await settle()
  }
})

test('with Sincronização automática off nothing is asked or moved (#5449)', async () => {
  const { on, video, of } = offTime(() => ({ url: FITTED }), false)
  on.hears(title)
  await settle()
  expect(video.subtitles).toBe(OWN)
  expect(of('legendas')).toHaveLength(1)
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

test('Cast uses the aligned URL of the new edition without the previous delay', async () => {
  const original = {
    id: 'dialogue',
    language: 'pt-BR',
    match: 'imdb',
    url: 'original.vtt',
  }
  let subtitles: object[] = [original]
  const { on, last, video } = chromecast({
    receber: () => ({
      household: 'casa-do-bruno',
      playback: true,
      profiles: [
        {
          person: 'bruno',
          name: 'Bruno',
          playbackProfile: { ...tastes, subtitleAutosync: true },
        },
      ],
    }),
    resolver: (body) => ({
      ...listed(body),
      sourceDetails: files.slice(0, 3).map((file) => ({
        ...file,
        codec: 'H.264',
        release: 'Film.AAC',
      })),
    }),
    legendas: () => ({ subtitles }),
  })
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'subtitles', value: 1 })
  on.hears({ ...last('state'), type: 'subtitleDelay', value: 1 })
  expect(video).toMatchObject({ subtitles: 'original.vtt', delay: 100 })
  subtitles = [
    { ...original, id: 'guess', url: 'guess.vtt', sameRelease: true },
    {
      ...original,
      id: 'aligned',
      url: 'shifted.vtt',
      raw: original.url,
      synced: true,
    },
  ]
  on.hears({ ...last('state'), type: 'source', value: 2 })
  await settle()
  expect(video).toMatchObject({
    playing: true,
    subtitles: 'shifted.vtt',
    delay: 0,
  })
  expect(last('state')!.subtitleSettings).toMatchObject({ delay: 0 })
  subtitles = []
  on.hears({ ...last('state'), type: 'source', value: 3 })
  await settle()
  expect(last('state')).toMatchObject({ source: 3 })
  expect(last('state')).not.toHaveProperty('subtitles')
  expect(video).toMatchObject({ playing: true, subtitles: '' })
})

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

test('with no place in the grant, as a server or a receiver of before has it, the site is asked for it once and the film opens there', async () => {
  const { on, of, video } = chromecast({
    resolver: listed,
    posicao: () => ({ position: 90_000, revisions: [1] }),
  })
  on.hears({ ...title, position: undefined })
  await settle()
  expect(of('posicao').filter((body) => !('position' in body))).toHaveLength(1)
  expect(video).toMatchObject({ position: 90_000, playing: true })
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

const originalCastSource = (body: Body) => ({
  ...listed(body),
  originalAudio: ['ja'],
  audio: ['ja'],
  sourceDetails: [
    { ...files[0], audio: ['ja'] },
    { ...files[1], audio: ['pt-BR'] },
  ],
})

test.each([true, false])(
  'from the site: one Web Receiver controls playback and progress (legacy: %s) (#5590)',
  async (legacy) => {
    const opened = await webPlayback(legacy)
    expect(opened).toHaveBeenCalledOnce()
  },
)

test('a failed Connect launch uses the Web Receiver on the next explicit choice (#5577)', async () => {
  await webPlayback(false, async (cast, connect) => {
    configureCast(cast.context, '0A1B2C3D', true)
    expect(cast.device.options).toMatchObject({
      androidReceiverCompatible: true,
    })
    cast.device.refuses = 'session_error'
    expect(await connect()).toMatchObject({ is: 'failed' })
    expect(cast.device.options).toMatchObject({
      androidReceiverCompatible: false,
      resumeSavedSession: false,
    })
    const confirm = vi.fn<() => boolean>(() => false)
    vi.stubGlobal('confirm', confirm)
    expect(await connect()).toEqual({ is: 'cancelled' })
    expect(confirm).toHaveBeenCalledOnce()
    confirm.mockReturnValue(true)
    cast.device.refuses = 'cancel'
    expect(await connect()).toEqual({ is: 'cancelled' })
    expect(cast.last('title')).toBeUndefined()
    cast.device.refuses = undefined
  })
})

function connectToTv() {
  let codes = 0
  vi.stubGlobal('fetch', async () => Response.json({ code: String(++codes) }))
  const { cast, video, player, of } = chromecast({
    resolver: originalCastSource,
    legendas: () => ({ subtitles: [] }),
  })
  configureCast(cast.context, '0A1B2C3D', true)
  const viewer = { household: 'casa-do-bruno', person: 'bruno' }
  const accepted: BrowserLink[] = []
  let local = true
  const start = async () => {
    const hand = casting(
      viewer,
      {
        now: () => ({
          film: title.film,
          details: title.named,
          tv: { viewer, accepted: (link) => void accepted.push(link) },
          tell: () => undefined,
          player: {
            video: () => null,
            toTv: {
              ...storyPlayer.toTv,
              ready: () => true,
              hold: async () => {
                local = false
                return title.position
              },
              goOn: () => void (local = true),
            },
          },
        }),
        offer: () => undefined,
        show: () => undefined,
      },
      cast.context,
    )
    await hand.start()
    await settle()
  }
  return { cast, video, player, of, accepted, start, local: () => local }
}

test.each(['rejection', 'timeout'])(
  'Connect %s returns local control before one Web playback on the same TV (#5577)',
  async (failure) => {
    const { cast, video, player, of, accepted, start, local } = connectToTv()
    const web = cast.device.hears
    const play = vi.spyOn(player, 'play')
    cast.device.hears = undefined
    await start()
    const late = cast.delayed()
    expect(local()).toBe(false)
    if (failure === 'timeout') await vi.advanceTimersByTimeAsync(15_000)
    else {
      cast.says({ type: 'open' })
      cast.says({ type: 'idle' })
      await settle()
      cast.says({ type: 'title', answer: 'declined', launchFailed: true })
    }
    await settle()
    expect(Boolean(cast.last('title'))).toBe(failure === 'rejection')
    expect(local()).toBe(true)
    expect(cast.device.stopped).toBe(true)
    expect(cast.device.options).toMatchObject({
      androidReceiverCompatible: false,
    })
    cast.device.hears = web
    cast.device.refuses = 'cancel'
    await start()
    late({ type: 'title', answer: 'opening' })
    expect(local()).toBe(true)
    expect(accepted).toHaveLength(0)
    expect(play).not.toHaveBeenCalled()
    cast.device.refuses = undefined
    await start()
    late({ type: 'idle' })
    late({ type: 'title', answer: 'opening' })
    await settle()
    expect(local()).toBe(false)
    expect(video.playing).toBe(true)
    expect(accepted).toHaveLength(1)
    expect(video.url).toBe('https://private.example/0')
    expect(video.subtitles).toBe('')
    expect(of('receber')).toHaveLength(1)
    video.position = 510_000
    cast.reconnect()
    await vi.advanceTimersByTimeAsync(3000)
    const { link } = accepted[0]!
    const frame = link.state().frame
    if (frame?.type !== 'state') throw new Error('nothing plays')
    link.send({ type: 'pause', nonce: frame.nonce })
    await settle()
    expect(video.playing).toBe(false)
    expect(play).toHaveBeenCalledOnce()
    expect(of('posicao').filter((body) => 'position' in body)).toMatchObject([
      { position: 510_000 },
    ])
    link.release()
  },
)

async function openWebPlayback(
  legacy: boolean,
  beforeChoice?: (
    cast: ReturnType<typeof fakeCast>,
    connect: ReturnType<typeof castLink>['connect'],
  ) => Promise<void>,
) {
  vi.stubGlobal('fetch', async () => Response.json({ code: 'one-time' }))
  const { cast, video, of, on, player } = chromecast({
    resolver: originalCastSource,
    ...(legacy && { legendas: () => ({ subtitles: [] }) }),
  })
  const opened = vi.spyOn(player, 'open')
  if (legacy) {
    // Older receivers ignore the sender's start stamp and never echo it.
    cast.device.tells = false
    cast.device.hears = (message) => {
      const { start: _, ...frame } = message as Body
      on.hears(frame)
    }
  }
  const { connection, connect } = castLink(
    { household: 'casa-do-bruno', person: 'bruno' },
    cast.context,
    () => ({ title: 'O Farol' }),
  )
  const { link } = connection
  const ended = vi.fn<() => void>()
  connection.ends!(ended)
  link.follow(connection.viewer)
  await beforeChoice?.(cast, connect)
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
  return { cast, video, of, on, opened, link, ended, remote, says }
}

async function webPlayback(
  legacy: boolean,
  beforeChoice?: Parameters<typeof openWebPlayback>[1],
) {
  const { cast, video, of, on, opened, link, ended, remote, says } =
    await openWebPlayback(legacy, beforeChoice)
  expect(says()).toMatchObject({ film: 'tt9000101', playing: true })
  expect(on.said.some(({ type }) => type === 'start')).toBe(!legacy)
  expect(of('receber')).toHaveLength(1)
  expect(of('resolver')).toMatchObject([
    { from: 0, capabilities: { cast: true } },
  ])
  expect(opened).toHaveBeenCalledOnce()
  expect(video.url).toBe('https://private.example/0')
  expect(video.subtitles).toBe(legacy ? '' : '/api/legendas/a.vtt')
  remote.command(says(), 'seek', 500_000)
  expect(video.position).toBe(500_000)
  await vi.advanceTimersByTimeAsync(3000)
  const stale = says()
  const late = cast.delayed()
  video.position = 510_000
  cast.reconnect()
  await settle()
  late({ type: 'idle' })
  expect(says()).toMatchObject({ position: 510_000 })
  expect(video.subtitles).toBe(legacy ? '' : '/api/legendas/a.vtt')
  expect(opened).toHaveBeenCalledOnce()
  expect(of('receber')).toHaveLength(1)
  link.send({ type: 'pause', nonce: stale.nonce })
  expect(cast.last('pause')).toBeUndefined()
  remote.command(says(), 'pause')
  expect(video.playing).toBe(false)
  await vi.advanceTimersByTimeAsync(3000)
  remote.command(says(), 'play')
  await settle()
  expect(video.playing).toBe(true)
  expect(of('posicao').filter((body) => 'position' in body)).toMatchObject([
    { position: 500_000 },
    { position: 510_000 },
  ])

  link.release()
  expect(cast.device.stopped).toBe(true)
  expect(ended).toHaveBeenCalledOnce()
  expect(link.state().tv).toBeUndefined()

  cast.resume()
  cast.end()
  expect(ended).toHaveBeenCalledTimes(2)
  return opened
}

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

const SERVICE =
  'O serviço do Finder falhou ao buscar a fonte. Espere um minuto e tente novamente.'
const page = (status: number, headers = {}) =>
  new Response('<html>private</html>', { status, headers })
const lost = (): never => {
  throw new TypeError('Failed to fetch')
}

/** A title sent from the site, with what the TV and the remote say of it. */
async function sentTo(resolver: Answers['resolver']) {
  vi.stubGlobal('fetch', async () => Response.json({ code: 'one-time' }))
  const receiver = chromecast({ resolver })
  const { connection, connect } = castLink(
    { household: 'casa-do-bruno', person: 'bruno' },
    receiver.cast.context,
    () => title.named,
  )
  const { link } = connection
  link.follow(connection.viewer)
  await connect()
  link.control(link.state().tvs![0]!.id)
  link.send({ type: 'title', film: title.film, position: title.position })
  await settle()
  return {
    ...receiver,
    link,
    remote: () => remoteNow(link.state().screen, link.state().frame).failed,
    failures: () =>
      receiver.shows.flatMap((shown) =>
        typeof shown === 'object' && shown.failure ? [shown.failure] : [],
      ),
  }
}

test.each([
  ['an HTML 502', () => page(502), SERVICE],
  ['an empty 502', () => new Response(null, { status: 502 }), SERVICE],
  ['an empty 503', () => new Response(null, { status: 503 }), SERVICE],
  ['an empty 504', () => new Response(null, { status: 504 }), SERVICE],
  [
    'a 502 cut short',
    () =>
      new Response(
        new ReadableStream({ start: (cut) => cut.error(new TypeError('cut')) }),
        { status: 502 },
      ),
    SERVICE,
  ],
  [
    'a success cut short',
    () =>
      new Response(
        new ReadableStream({ start: (cut) => cut.error(new TypeError('cut')) }),
      ),
    'A conexão com o Finder caiu. Tente novamente.',
  ],
  [
    'a reason of the gateway itself',
    () => Response.json({ error: 'Bad Gateway' }, { status: 502 }),
    SERVICE,
  ],
  [
    'an error of another shape',
    () => Response.json({ error: { code: 502 } }, { status: 502 }),
    SERVICE,
  ],
  [
    'a header that names no provider',
    () => page(502, { 'X-Finder-Error': 'file_restricted' }),
    SERVICE,
  ],
  [
    'a provider named beside a replaced body',
    () => page(502, { 'X-Finder-Error': 'provider_unavailable' }),
    'O serviço de debrid não respondeu. Não tentamos de novo sozinhos: tente daqui a alguns minutos.',
  ],
  [
    'a structured refusal',
    () => 451,
    'O serviço de debrid bloqueou o arquivo. Consulte “Onde assistir” na ficha do título para procurar uma opção autorizada.',
  ],
  [
    'an unreadable success',
    () => page(200),
    'O Finder respondeu com um erro inesperado. Tente novamente; se continuar, atualize o app ou a página.',
  ],
  ['no reply', lost, 'A conexão com o Finder caiu. Tente novamente.'],
])(
  'the TV and the remote say why after %s (#4671)',
  async (_, resolver, why) => {
    const { failures, remote, on } = await sentTo(resolver)
    expect(failures().at(-1)).toBe(why)
    expect(remote()).toMatchObject({ film: title.film, why })
    expect(JSON.stringify(on.said)).not.toContain('private')
  },
)

const LATE =
  'O Finder demorou demais para responder. Confira a conexão e tente novamente.'
const never = () => new Promise<never>(() => undefined)

test('a search past its limit says that the Finder took too long, on the TV and the remote (#4671)', async () => {
  const { failures, remote } = await sentTo(never)
  await vi.advanceTimersByTimeAsync(89_999)
  expect(failures()).toEqual([])
  await vi.advanceTimersByTimeAsync(1)
  expect(failures().at(-1)).toBe(LATE)
  expect(remote()).toMatchObject({ film: title.film, why: LATE })
})

test('a search cancelled before its limit shows no error, then or later (#4671)', async () => {
  const { link, failures, remote, shows } = await sentTo(never)
  await vi.advanceTimersByTimeAsync(60_000)
  link.send({ type: 'key', key: 'back', action: 'down' })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(failures()).toEqual([])
  expect(remote()).toBeUndefined()
  expect(shows.at(-1)).toBe('waiting')
})

test('a pick that meets a gateway page keeps the film, and tells only the status (#4671)', async () => {
  const { on, last, video, of } = chromecast({
    resolver: (body) => (body.manual ? page(502) : listed(body)),
  })
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'source', value: 2 })
  await settle()
  expect(last('state')).toMatchObject({ source: 1, pick: SERVICE })
  expect(video).toMatchObject({
    url: 'https://private.example/0',
    playing: true,
  })
  expect(of('desfecho').filter((body) => body.trouble)).toEqual([
    { trouble: 'source', status: 502 },
  ])
})

test('a title cancelled before a gateway page arrives shows no error (#4671)', async () => {
  const late = Promise.withResolvers<Response>()
  const { link, failures, remote, shows } = await sentTo(() => late.promise)
  link.send({ type: 'key', key: 'back', action: 'down' })
  await settle()
  late.resolve(page(502))
  await settle()
  expect(failures()).toEqual([])
  expect(remote()).toBeUndefined()
  expect(shows.at(-1)).toBe('waiting')
})

test('unreadable replies around the film do not stop it (#4671)', async () => {
  const { on, last, video } = chromecast({
    legendas: () => page(200),
    desfecho: () => page(502),
  })
  on.hears(title)
  await settle()
  expect(video.playing).toBe(true)
  expect(last('state')).not.toHaveProperty('subtitles')
})

test('an unreadable grant is declined, and the next title still plays (#4671)', async () => {
  let there = false
  const grant = castRequests({}).request
  const { on, last, video } = chromecast({
    receber: async () =>
      there
        ? ((await (
            await grant('/api/tv/receber', {
              headers: { 'x-finder-device': 'chromecast' },
              body: '{}',
            })
          ).json()) as object)
        : page(200),
  })
  on.hears(title)
  await settle()
  expect(last('title')).toMatchObject({ answer: 'declined' })
  there = true
  on.hears(title)
  await settle()
  expect(video.playing).toBe(true)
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

test.each([
  ['the debrid still downloads', {}],
  ['nobody can tell of, with its question on the screen', { unknown: true }],
])(
  'a title that takes the place of one %s ends its looks and its question (#4669, #4921)',
  async (_, more) => {
    const { on, last, video, of, shows } = chromecast({
      resolver: ({ film }) =>
        film === second.film
          ? { url: 'second', next: 1 }
          : Response.json(
              { error: 'preparing', fileId: 'a', ...more },
              { status: 409 },
            ),
    })
    on.hears({ ...title, replace: false }, 'tab')
    await vi.advanceTimersByTimeAsync(20_000)
    const looks = () =>
      of('resolver').filter(({ film }) => film === title.film).length
    expect(looks()).toBeGreaterThan(0)
    on.hears({ ...second, replace: true }, 'phone')
    await settle()
    expect(video).toMatchObject({ url: 'second', playing: true })
    const before = looks()
    const screens = shows.length
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    expect(looks()).toBe(before)
    expect(last('state')).toMatchObject({ film: second.film })
    expect(JSON.stringify(shows.slice(screens))).not.toContain('Próxima fonte')
    expect(sentBy(on, 'replaced')).toEqual([
      ['tab', { type: 'replaced', film: title.film }],
    ])
  },
)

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

test.each([true, false])(
  'a file that the debrid says it downloads is waited for past the minute, over a film that plays (%s), and takes over by itself',
  async (playing) => {
    let ready = false
    const { on, last, video, of } = chromecast({
      resolver: (body) => {
        if (!body.manual || ready) return listed(body)
        const look = { error: 'preparing', fileId: 'b' }
        return Response.json(look, { status: 409 })
      },
    })
    on.hears(title)
    await settle()
    video.playing = playing
    on.hears({ ...last('state'), type: 'source', value: 2 })
    await vi.advanceTimersByTimeAsync(20 * 60_000)
    expect(last('state')).toMatchObject({ source: 1, waiting: true, playing })
    expect(video.url).toBe('https://private.example/0')
    // Her press covers it at every look, and no other file is asked for.
    const looks = of('resolver').filter(({ manual }) => manual)
    expect(new Set(looks.map(({ from }) => from))).toEqual(new Set([1]))
    expect(looks.every(({ pressed }) => pressed === true)).toBe(true)
    ready = true
    await vi.advanceTimersByTimeAsync(10_000)
    expect(last('state')).toMatchObject({ source: 2, playing })
    expect(last('state')).not.toHaveProperty('waiting')
  },
)

test('only the first look at a picked file begins its wait, and each pick has one', async () => {
  const { last, looks, asks, pick } = await looksAtSecond(() => downloads())
  const flags = () => asks().map(({ waiting }) => waiting)
  await vi.advanceTimersByTimeAsync(20_000)
  expect(looks()).toBe(3)
  expect(flags()).toEqual([undefined, true, true])
  pick()
  await vi.advanceTimersByTimeAsync(10_000)
  expect(last('state')).toMatchObject({ source: 1, waiting: true })
  expect(flags().slice(3)).toEqual([undefined, true])
})

test('when nobody can tell how the picked file goes, the film stays and she picks again', async () => {
  const { on, last, video, of } = chromecast({
    resolver: (body) =>
      body.manual
        ? Response.json(
            { error: 'preparing', fileId: 'b', unknown: true },
            { status: 409 },
          )
        : listed(body),
  })
  on.hears(title)
  await settle()
  on.hears({ ...last('state'), type: 'source', value: 2 })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(last('state')).toMatchObject({
    source: 1,
    sources: [1, 2],
    pick: 'O serviço de debrid não diz como está o arquivo. A Fonte 2 não abriu. Continua na Fonte 1.',
  })
  expect(video.url).toBe('https://private.example/0')
  expect(of('resolver').filter(({ manual }) => manual)).toHaveLength(1)
})

const NO_ANSWER: [string, () => Response][] = [
  ...[502, 503, 504].map(
    (status) =>
      [String(status), () => new Response('gateway', { status })] as [
        string,
        () => Response,
      ],
  ),
  [
    'the network',
    () => {
      throw new TypeError('fetch failed')
    },
  ],
]
/** A pick of Fonte 2 over the film, and what each look at it gets. */
async function looksAtSecond(answers: (at: number) => Response | undefined) {
  let looks = 0
  const { on, last, video, of } = chromecast({
    resolver: (body) =>
      (body.manual ? answers(looks++) : undefined) ?? listed(body),
  })
  on.hears(title)
  await settle()
  const pick = () => on.hears({ ...last('state'), type: 'source', value: 2 })
  pick()
  await settle()
  const asks = () => of('resolver').filter(({ manual }) => manual)
  return { last, video, looks: () => looks, asks, pick }
}
const downloads = () =>
  Response.json({ error: 'preparing', fileId: 'b' }, { status: 409 })

test.each(NO_ANSWER)(
  'one look that gets no answer (%s) does not end the wait over a film',
  async (_, lost) => {
    const { last, video, looks } = await looksAtSecond((at) =>
      [downloads, lost, downloads, lost, downloads][at]?.(),
    )
    await vi.advanceTimersByTimeAsync(10_000)
    expect(looks()).toBe(2)
    expect(last('state')).toMatchObject({
      source: 1,
      waiting: true,
      pick: preparingNote('playing'),
    })
    expect(video.url).toBe('https://private.example/0')
    await vi.advanceTimersByTimeAsync(40_000)
    expect(looks()).toBe(6)
    expect(last('state')).toMatchObject({ source: 2 })
    expect(video.url).toBe('https://private.example/1')
  },
)

test.each(NO_ANSWER)(
  'looks that get no answer (%s) count in the minute of the pick, and the film stays',
  async (_, lost) => {
    const { last, video, looks } = await looksAtSecond((at) =>
      at < 3 ? downloads() : lost(),
    )
    // The fourth look is the first that says nothing.
    await vi.advanceTimersByTimeAsync(30_000 + 59_000)
    expect(last('state')).toMatchObject({ source: 1, waiting: true })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(last('state')).not.toHaveProperty('waiting')
    expect(last('state')).toMatchObject({ source: 1, playing: true })
    const asked = looks()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(looks()).toBe(asked)
    expect(video.url).toBe('https://private.example/0')
  },
)

test('the TV says that it waits for a download, and the sender has the answers once nobody can tell (#4669)', async () => {
  let look: object = {}
  const { on, last, of, shows, video } = chromecast({
    resolver: (body) =>
      (body.failedFiles as string[]).length
        ? listed(body)
        : Response.json(
            { error: 'preparing', fileId: 'b', ...look },
            { status: 409 },
          ),
  })
  const choices = () => (last('idle')!.loading as { choices: string[] }).choices
  on.hears(title)
  await settle()
  await vi.advanceTimersByTimeAsync(20 * 60_000)
  expect(shows.at(-1)).toMatchObject({
    view: { at: 'loading', preparing: 'film' },
  })
  expect(choices()).toEqual(['Cancelar'])
  look = { unknown: true }
  await vi.advanceTimersByTimeAsync(10_000)
  expect(shows.at(-1)).toMatchObject({
    view: {
      at: 'ask',
      asks: { message: 'O serviço de debrid não diz como está o arquivo.' },
    },
  })
  expect(choices()).toEqual(['Tentar novamente', 'Próxima fonte', 'Cancelar'])
  const looks = of('resolver').length
  await vi.advanceTimersByTimeAsync(10 * 60_000)
  expect(of('resolver')).toHaveLength(looks)
  look = {}
  on.hears({ type: 'choose', value: 'Tentar novamente' })
  await settle()
  expect(of('resolver')).toHaveLength(looks + 1)
  expect(choices()).toEqual(['Cancelar'])
  look = { unknown: true }
  await vi.advanceTimersByTimeAsync(10_000)
  on.hears({ type: 'choose', value: 'Próxima fonte' })
  await settle()
  expect(of('resolver').at(-1)).toMatchObject({
    failedFiles: ['b'],
    pressed: true,
  })
  expect(video).toMatchObject({ url: 'https://private.example/0' })
})

/** The debrid downloads the file, and then no look gets an answer: the receiver
 * gives each up after a minute and a half. */
const silent = () => {
  let looks = 0
  return chromecast({
    resolver: () =>
      looks++ ? new Promise<never>(() => undefined) : downloads(),
  })
}
const GIVES_UP_MS = 90_000

test('on Cast she is asked once 2 minutes went by with no answer, however long each look takes (#4669)', async () => {
  const { on, last, of } = silent()
  const choices = () => (last('idle')!.loading as { choices: string[] }).choices
  on.hears(title)
  await settle()
  await vi.advanceTimersByTimeAsync(2 * (10_000 + GIVES_UP_MS) - 1000)
  expect(choices()).toEqual(['Cancelar'])
  await vi.advanceTimersByTimeAsync(1000)
  expect(choices()).toEqual(['Tentar novamente', 'Próxima fonte', 'Cancelar'])
  expect(of('resolver')).toHaveLength(3)
})

test('"Cancelar" during a look that gets no answer ends the wait on Cast (#4669)', async () => {
  const { on, of } = silent()
  on.hears(title)
  await settle()
  await vi.advanceTimersByTimeAsync(20_000)
  expect(of('resolver')).toHaveLength(2)
  on.hears({ type: 'choose', value: 'Cancelar' })
  await vi.advanceTimersByTimeAsync(10 * 60_000)
  expect(of('resolver')).toHaveLength(2)
})

test('"Cancelar" in the sender ends the wait for a download on Cast (#4669)', async () => {
  const { on, of } = chromecast({
    resolver: () => Response.json({ error: 'preparing' }, { status: 409 }),
  })
  on.hears(title)
  await settle()
  on.hears({ type: 'choose', value: 'Cancelar' })
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  expect(of('resolver')).toHaveLength(1)
})

test('a quality picked again, after nobody could tell of the copy that downloads, waits for that copy again and not for one in English', async () => {
  const { says, replies, asks, plays, state } = await castFrom(
    [
      { ...FULL, audio: 'de' },
      { ...B!, audio: 'de', toFetch: true },
      { ...C!, audio: 'en' },
    ],
    undefined,
    german1st,
  )
  for (const each of [1, 2]) {
    replies.push(
      Response.json(
        { error: 'preparing', fileId: 'b', unknown: true },
        { status: 409 },
      ),
    )
    await says('quality', 720)
    const picks = asks().filter(({ manual }) => manual)
    expect(picks.map(({ expectedFile }) => expectedFile)).toEqual(
      Array.from({ length: each }, () => 'b'),
    )
    expect(plays()).toBe('a')
    expect(state().pick).toMatch('não diz como está o arquivo')
  }
})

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
    pick: 'O serviço de debrid está preparando o arquivo. O filme fica em pausa, e a troca acontece quando ele estiver pronto.',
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

test('Cast starts before the captions and ignores signs and generic Portuguese when full PT-BR arrives', async () => {
  let send!: (answer: object) => void
  const { on, last, video } = chromecast({
    resolver: listed,
    legendas: () =>
      new Promise<object>((resolve) => {
        send = resolve
      }),
  })
  on.hears(title)
  await settle()
  expect(video.playing).toBe(true)
  expect(video.subtitles).toBe('')
  video.position = 54000
  send({
    subtitles: [
      { id: 'a', language: 'pt', match: 'hash', url: '/pt.vtt' },
      {
        id: 'b',
        language: 'pt-BR',
        match: 'hash',
        release: 'Signs & Songs',
        url: '/signs.vtt',
      },
      { id: 'c', language: 'pt-BR', match: 'imdb', url: '/full.vtt' },
    ],
  })
  await settle()
  expect(video.subtitles).toBe('/full.vtt')
  expect(video.position).toBe(54000)
  expect(last('state')).toMatchObject({ selectedSubtitles: 3 })
})

test('a late automatic callback cannot re-enable subtitles after an off command', async () => {
  const { on, last, player } = chromecast()
  let finish: ((ok: boolean) => void) | undefined
  player.subtitles = (url, applied) => {
    if (url) finish = applied
    else applied(true)
  }
  on.hears(title)
  await settle()
  on.hears({ type: 'hello' })
  on.hears({ ...last('state'), type: 'subtitles', value: 0 })
  finish!(true)
  await settle()
  expect(last('state')).toMatchObject({ selectedSubtitles: 0 })
})

function motorServer(version: string) {
  const bytes = Uint8Array.from({ length: 2 ** 20 }, (_, i) => i % 251)
  const reads: Body[] = []
  let running: AbortSignal | undefined
  function localCast(body: Body, signal: AbortSignal) {
    if (version === 'failed') return new Response(null, { status: 422 })
    if (
      version === 'stalled' ||
      (version === 'disconnect' && body.ticket === 'stream')
    ) {
      running = signal
      return new Promise<Response>((_, fail) =>
        signal.addEventListener('abort', () => fail(new TypeError())),
      )
    }
    if (body.ticket === 'stream') return new Response(bytes)
    return Response.json({
      duration: 900,
      audio: [{ track: '2', language: 'en' }],
    })
  }
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    if (String(input).endsWith('/filmes')) {
      if (version === 'missing') throw new TypeError()
      return Response.json({
        service: 'filmes-motor',
        ready: true,
        cast: version !== 'old',
      })
    }
    const body = JSON.parse(init.body as string) as Body
    if (String(input).endsWith('/filmes/cast'))
      return localCast(body, init.signal!)
    if (!body.motor) return Response.json({ code: 'one-time' })
    reads.push(body)
    return Response.json({ ticket: body.track ? 'stream' : 'info' })
  })
  function verify(requests: number, played?: Uint8Array) {
    const streams = requests === 2
    const current = version === 'current'
    expect(reads).toHaveLength(requests)
    expect(reads[1]?.track).toBe(streams ? '2' : undefined)
    expect(reads[1]?.at).toBe(streams ? 60 : undefined)
    expect(played?.length).toBe(current ? bytes.length : undefined)
    expect(played?.every((value, i) => value === bytes[i])).toBe(
      current ? true : undefined,
    )
  }
  return { verify, aborted: () => running?.aborted }
}

test.each([
  { version: 'current', requests: 2, aborted: undefined },
  { version: 'old', requests: 0, aborted: undefined },
  { version: 'missing', requests: 0, aborted: undefined },
  { version: 'stalled', requests: 1, aborted: true },
  { version: 'disconnect', requests: 2, aborted: false },
  { version: 'failed', requests: 1, aborted: undefined },
])(
  'a $version Motor delivers only the requested stream or yields to conversion',
  async ({ version, requests, aborted }) => {
    localStorage.setItem('finder-motor', '1')
    onTestFinished(() => localStorage.removeItem('finder-motor'))
    const send = vi.fn<Parameters<typeof receiveFailures>[0]['send']>()
    onTestFinished(receiveFailures({ leaves: async () => true, send }))
    const server = motorServer(version)
    let played: Uint8Array | undefined
    const { cast, of, on } = chromecast(
      {
        resolver: () => ({
          url: 'movie.mkv',
          castMedia: 'a'.repeat(43),
          download: 'a',
          remux: true,
          next: 1,
          sourceDetails: [files[0]],
        }),
        conversao: () => ({ audio: [] }),
      },
      fakeCast(),
      async () => asyncFilm,
    )
    const asyncFilm: typeof import('./converted-film').convertedFilm = (
      _,
      options,
    ) => {
      if (options.motor)
        void options
          .motor('2', 60, new AbortController().signal)
          .then((response) => response.arrayBuffer())
          .then((out) => {
            played = new Uint8Array(out)
          })
      return HEARS_GERMAN
    }
    cast.device.hears = (message) => on.hears(message, 'sender')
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
    if (version === 'disconnect') {
      link.send({ type: 'title', film: 'tt9000102', position: 0 })
      await settle()
    }
    expect(cast.last('title')).toMatchObject({
      film: version === 'disconnect' ? 'tt9000102' : title.film,
      replace: false,
    })
    if (version === 'stalled') await vi.advanceTimersByTimeAsync(7100)
    expect(
      send.mock.calls.some(
        ([failure]) => failure.steps?.[0]?.reason === 'motor_timeout',
      ),
    ).toBe(version === 'stalled')
    expect(of('conversao')).toHaveLength(requests === 2 ? 0 : 1)
    server.verify(requests, played)
    expect(
      cast.device.messages.every(
        (frame) => JSON.stringify(frame).length < 65536,
      ),
    ).toBe(true)
    expect(server.aborted()).toBe(aborted)
    cast.end()
    expect(server.aborted()).toBe(aborted === undefined ? undefined : true)
  },
)

const motorMedia = 'b'.repeat(43)
const germanMotor = { duration: 900, audio: [{ track: '1', language: 'de' }] }

test('a direct Cast failure can use the authorized PC without a remote conversion', async () => {
  const { on, of, player, video, last } = chromecast(
    {
      resolver: ({ from }) =>
        from
          ? 404
          : {
              url: 'film.mp4',
              next: 1,
              castMedia: motorMedia,
              converts: false,
              sourceDetails: [files[0]],
            },
    },
    fakeCast(),
    oneVoice,
  )
  const open = player.open
  player.open = async (...args) => (args[2] ? open(...args) : 'media_error')
  on.hears({ ...title, motor: true }, 'sender')
  await settle()
  const probe = last('motor')
  expect(probe?.media).toBe(motorMedia)
  on.hears({ type: 'motorReply', id: probe!.id, info: germanMotor }, 'sender')
  await settle()
  expect(video).toMatchObject({ playing: true, position: 60_000 })
  expect(of('conversao')).toHaveLength(0)
})

test('a picked Cast source keeps its position through direct and PC failures before remote playback', async () => {
  const { on, of, player, video, last } = chromecast(
    {
      resolver: (body) => ({
        ...listed(body),
        converts: true,
        castMedia: motorMedia,
        download: 'selected',
      }),
      conversao: () => germanMotor,
    },
    fakeCast(),
    oneVoice,
  )
  const open = player.open
  const positions: number[] = []
  player.open = async (...args) => {
    if (args[0].endsWith('/1')) {
      positions.push(args[1])
      if (positions.length < 3) return 'media_error'
    }
    return open(...args)
  }
  on.hears({ ...title, motor: true }, 'sender')
  await settle()
  video.position = 138_000
  on.hears({ ...last('state'), type: 'source', value: 2 }, 'sender')
  await settle()
  const probe = last('motor')
  expect(probe?.media).toBe(motorMedia)
  on.hears({ type: 'motorReply', id: probe!.id, info: germanMotor }, 'sender')
  await settle()
  expect(of('conversao')).toMatchObject([{ download: 'selected' }])
  expect(positions).toEqual([138_000, 138_000, 138_000])
  expect(last('state')).toMatchObject({ source: 2, playing: true })
})

test.each(['de', 'en', 451])(
  'after PC playback breaks, remote Cast recovery with %s keeps the last voice or explains the failure',
  async (answer) => {
    const { on, of, player, video, last } = chromecast(
      {
        resolver: ({ from }) =>
          from
            ? 404
            : {
                url: 'film.mp4',
                next: 1,
                castMedia: motorMedia,
                download: 'film',
                sourceDetails: [files[0]],
              },
        conversao: () =>
          answer === 451 ? 451 : { audio: [{ language: answer }] },
      },
      fakeCast(),
      async () => (_, options) => {
        if (options.motor) return HEARS_GERMAN
        const language =
          answer === 'de' && options.languages[0] === 'de' ? 'de' : 'en'
        return {
          ...HEARS_GERMAN,
          voices: { ...HEARS_GERMAN.voices, language: () => language },
        }
      },
    )
    const open = player.open
    player.open = async (...args) => (args[2] ? open(...args) : 'media_error')
    on.hears({ ...title, motor: true }, 'sender')
    await settle()
    on.hears(
      { type: 'motorReply', id: last('motor')!.id, info: germanMotor },
      'sender',
    )
    await settle()
    expect(video.playing).toBe(true)
    video.position = 192_000
    player.heard({ failed: 'media_stalled' })
    await settle()
    expect(of('conversao')).toHaveLength(1)
    const why = expect.stringContaining(answer === 451 ? 'recusou' : 'idioma')
    const success = {
      playing: true,
      source: 1,
      position: 192_000,
      audioNames: ['Alemão'],
    }
    expect(last(answer === 'de' ? 'state' : 'idle')).toMatchObject(
      answer === 'de' ? success : { failed: { why } },
    )
  },
)

test('the selected PC file resumes remotely after the sender loses its Motor', async () => {
  const { on, of, player, video, last } = chromecast(
    {
      resolver: (body) => ({
        ...listed(body),
        converts: true,
        castMedia: motorMedia,
        download: 'selected',
      }),
      conversao: () => germanMotor,
    },
    fakeCast(),
    oneVoice,
  )
  on.hears({ ...title, motor: true }, 'sender')
  await settle()
  on.hears({ ...last('state'), type: 'source', value: 3 }, 'sender')
  await settle()
  on.hears(
    { type: 'motorReply', id: last('motor')!.id, info: germanMotor },
    'sender',
  )
  await settle()
  expect(last('state')).toMatchObject({ source: 3, playing: true })
  video.position = 165_000
  player.heard({ failed: 'media_error' })
  await settle()
  expect(of('conversao')).toMatchObject([{ download: 'selected' }])
  expect(last('state')).toMatchObject({
    source: 3,
    playing: true,
    position: 165_000,
  })
})

test('Cast exhausts known direct and authorized PC choices before remote conversion', async () => {
  const sourceDetails = [{ ...files[2], next: 1 }, files[1]]
  const { on, player, video, last, of } = chromecast(
    {
      resolver: ({ from }) =>
        from === 0 || from === 1
          ? {
              next: from + 1,
              sourceDetails,
              url: from ? 'direct.mp4' : 'other.mkv',
              download: from ? 'direct' : 'other',
              castMedia: from ? motorMedia : undefined,
            }
          : 404,
      conversao: () => germanMotor,
    },
    fakeCast(),
    oneVoice,
  )
  on.hears({ ...title, motor: true }, 'sender')
  await settle()
  expect(video.url).toBe('direct.mp4')
  player.heard({ failed: 'media_error' })
  await settle()
  expect(last('motor')).toMatchObject({ media: motorMedia })
  expect(of('conversao')).toHaveLength(0)
  on.hears(
    { type: 'motorReply', id: last('motor')!.id, info: germanMotor },
    'sender',
  )
  await settle()
  expect(video.playing).toBe(true)
  expect(last('state')).toMatchObject({ source: 2 })
})

test('without a PC a resolved non-MP4 yields to another direct Cast file before conversion', async () => {
  const { on, of, video } = chromecast(
    {
      resolver: ({ from }) =>
        from === 0 || from === 1
          ? {
              next: from + 1,
              sourceDetails: files.slice(0, 2),
              url: from ? 'direct.mp4' : 'unexpected.mkv',
              download: from ? 'direct' : 'other',
            }
          : 404,
      conversao: () => germanMotor,
    },
    fakeCast(),
    oneVoice,
  )
  on.hears(title)
  await settle()
  expect(video.url).toBe('direct.mp4')
  expect(of('conversao')).toHaveLength(0)
})

test('a replacement title cancels PC discovery and ignores its late reply without remote work', async () => {
  const { on, of, video, last } = chromecast(
    {
      resolver: ({ film }) =>
        film === title.film
          ? {
              url: 'film.mkv',
              next: 1,
              castMedia: motorMedia,
              download: 'old',
              sourceDetails: [files[0]],
            }
          : { url: 'next.mp4', next: 1, sourceDetails: [files[0]] },
      conversao: () => germanMotor,
    },
    fakeCast(),
    oneVoice,
  )
  on.hears({ ...title, motor: true }, 'sender')
  await settle()
  const id = last('motor')!.id
  on.hears(
    { ...title, replace: true, code: 'another', film: 'tt9000102' },
    'sender',
  )
  await settle()
  expect(last('motor')).toEqual({ type: 'motor', id })
  on.hears({ type: 'motorReply', id, info: germanMotor }, 'sender')
  await vi.advanceTimersByTimeAsync(7100)
  expect(of('conversao')).toHaveLength(0)
  expect(video).toMatchObject({ url: 'next.mp4', playing: true })
  expect(
    of('posicao').filter(
      (body) => body.film === title.film && 'position' in body,
    ),
  ).toEqual([])
})

test('a PC stream that cannot open yields to the next PC file before remote conversion', async () => {
  const second = 'c'.repeat(43)
  const { on, of, player, video, last } = chromecast(
    {
      resolver: ({ from }) =>
        from === 0 || from === 1
          ? {
              next: from + 1,
              sourceDetails: files.slice(0, 2),
              url: from ? 'second.mkv' : 'first.mkv',
              download: from ? 'second' : 'first',
              castMedia: from ? second : motorMedia,
            }
          : 404,
      conversao: () => germanMotor,
    },
    fakeCast(),
    oneVoice,
  )
  const open = player.open
  player.open = async (...args) =>
    args[0] === 'first.mkv' ? 'media_error' : open(...args)
  on.hears({ ...title, motor: true }, 'sender')
  await settle()
  for (const media of [motorMedia, second]) {
    expect(of('conversao')).toHaveLength(0)
    expect(last('motor')).toMatchObject({ media })
    on.hears(
      { type: 'motorReply', id: last('motor')!.id, info: germanMotor },
      'sender',
    )
    await settle()
  }
  expect(video).toMatchObject({ playing: true, position: 60_000 })
  expect(last('state')).toMatchObject({ source: 2 })
  expect(of('conversao')).toHaveLength(0)
})
