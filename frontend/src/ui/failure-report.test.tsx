// @vitest-environment happy-dom
// A play that fails says so to the server, and plays, recovers and fails the
// same whether or not a report leaves (#2924).
import { playingNow, receiveFailures } from '@filmes/finder/failure-report'
import { siteFailures } from '@filmes/finder/web-failure-report'
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { filmingVideo } from './filming-video.fixture'
import { film } from './film-props.fixture'

const file = (next: number, id: string) => ({
  next,
  fileId: id.repeat(64),
  release: `Mare.Baixa.${id}.1080p.mkv`,
  codec: 'HEVC',
  size: 1000,
  resolution: 1080,
  audio: ['pt-BR'],
  addons: ['torrentio'],
})
const FILES = [file(1, 'a'), file(2, 'b')]
const LINK = 'https://link.example/d/T0K3N'

type Body = Record<string, unknown>
let posted: Body[]
let asked: number
/** Where each question went, the link test's too: who was watching is in it. */
let askedFor: Set<string>
/** What `/api/falhas` answers: to the question, and to a report. */
let reports: { ask: () => Promise<Response>; keep: () => Promise<Response> }
let resolver: (body: Body) => Response
/** What the page gets when it reads a link itself. */
let link: (url: string) => Promise<Response>
let read: string[]

beforeEach(() => {
  localStorage.clear()
  read = []
  link = () => Promise.reject(new TypeError('Failed to fetch'))
  posted = []
  asked = 0
  askedFor = new Set()
  reports = {
    ask: async () => Response.json({ automatic: true }),
    keep: async () => new Response(null, { status: 204 }),
  }
  resolver = ({ failedFiles = [] }) => {
    const left = FILES.find(
      (f) => !(failedFiles as string[]).includes(f.fileId),
    )
    return left
      ? Response.json({
          ...left,
          url: `${LINK}/${left.next}`,
          linkId: 'link',
          sources: [1, 2],
          sourceDetails: FILES,
          remaining: 2 - left.next,
        })
      : Response.json({ error: 'no_source' }, { status: 404 })
  }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/falhas')) {
      if (!init) {
        asked++
        askedFor.add(url)
        return reports.ask()
      }
      posted.push(JSON.parse(init.body as string) as Body)
      return reports.keep()
    }
    if (url.endsWith('resolver'))
      return resolver(JSON.parse(init!.body as string) as Body)
    if (url.startsWith(LINK)) {
      read.push(url)
      return link(url)
    }
    return Response.json({ position: 0, revisions: [1] })
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(navigator, 'serviceWorker')
  Reflect.deleteProperty(navigator, 'locks')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const settled = () => act(() => new Promise((done) => setTimeout(done)))

function open(props: FilmPlayerProps = film) {
  const { result } = renderHook(() => usePlayer(props, () => {}))
  return {
    player: () => result.current,
    /** The file on the screen breaks. */
    breaks: async () => {
      const { next } = result.current.source!
      await act(() => result.current.play(next, true))
    },
  }
}

/** The steps of the play; a link's test runs beside them, at no set place. */
const ordered = (steps: Body[]) => steps.filter((s) => s.step !== 'link_test')

/** Plays, breaks both files, and tells what she saw at each step. */
async function brokenPlay() {
  const { player, breaks } = open()
  const seen = () => {
    const { source, pending, failure } = player()
    return {
      url: source?.url,
      note: source?.note,
      pending,
      message: failure?.message,
      actions: failure?.actions,
    }
  }
  const steps = []
  await act(() => player().play(0))
  steps.push(seen())
  await breaks()
  steps.push(seen())
  await breaks()
  steps.push(seen())
  await settled()
  steps.push(seen())
  return steps
}

function reporting() {
  const stop = receiveFailures(siteFailures('20261120.101500-7ac8dd0a4'))
  return { [Symbol.dispose]: stop }
}

it('says the title, the last file, the version and the steps once the play ends, not on a recovery', async () => {
  using _ = reporting()
  const steps = await brokenPlay()
  expect(steps[1]).toMatchObject({ url: `${LINK}/2` })
  expect(steps[2]!.message).toContain('As tentativas automáticas terminaram')

  expect([...askedFor]).toEqual(['/api/falhas?quem=bruno'])
  expect(posted).toHaveLength(1)
  expect(posted[0]).toMatchObject({
    watchers: ['bruno'],
    report: {
      client: 'site',
      operation: 'playback',
      code: 'media_error',
      version: '20261120.101500-7ac8dd0a4',
      film: film.film,
      file: {
        id: 'b'.repeat(64),
        name: 'Mare.Baixa.b.1080p.mkv',
        container: 'mkv',
        codec: 'hevc',
        provider: 'torrentio',
        route: 'debrid',
      },
      audio: 'pt-BR',
    },
  })
  const { report } = posted[0] as { report: { steps: Body[] } }
  expect(ordered(report.steps).map((s) => s.step)).toEqual([
    'start',
    'source',
    'left_file',
    'media',
    'recovery',
    'replacement',
    'source',
    'left_file',
    'media',
  ])
  expect(JSON.stringify(posted)).not.toContain('T0K3N')
})

it('says why the Motor gave no more of the film (#6022)', async () => {
  using _ = reporting()
  const { player, breaks } = open()
  await act(() => player().play(0))
  await breaks()
  act(() => player().segments.lost('segment_timeout', 504))
  await breaks()
  await settled()
  const { report } = posted[0] as { report: { steps: Body[] } }
  expect(report.steps).toContainEqual(
    expect.objectContaining({
      step: 'episode_remux',
      reason: 'segment_timeout',
      status: 504,
    }),
  )
})

it('plays, recovers and fails the same with the reports on, off, refused or out of reach', async () => {
  const without = await brokenPlay()
  cleanup()
  expect(asked).toBe(0)
  const never = () => new Promise<Response>(() => {})
  const down = () => Promise.reject(new TypeError('offline'))
  const cases = {
    on: {},
    off: { ask: async () => Response.json({ automatic: false }) },
    refused: { keep: async () => Response.json({}, { status: 403 }) },
    broken: { ask: async () => new Response('<html>', { status: 502 }) },
    down: { ask: down },
    'down after asking': { keep: down },
    silent: { ask: never },
  }
  const usual = { ...reports }
  using _ = reporting()
  for (const [name, answers] of Object.entries(cases)) {
    localStorage.clear()
    posted = []
    reports = { ...usual, ...answers }
    expect({ name, steps: await brokenPlay() }).toEqual({
      name,
      steps: without,
    })
    cleanup()
    // Nothing leaves without a yes, and a report that fails raises no other.
    expect({ name, sent: posted.length }).toEqual({
      name,
      sent: 'ask' in answers ? 0 : 1,
    })
  }
})

it('says nothing of a file or link of her own, not even that one broke', async () => {
  using _ = reporting()
  const { player, breaks } = open()
  await act(async () => player().supply('https://media.example/own.webm'))
  await breaks()
  await settled()
  expect(player().failure?.message).toContain('escolhido parou de tocar')
  expect(asked).toBe(0)

  // A later play of the title that fails tells its own steps only.
  await act(async () => player().supply('https://media.example/own.webm'))
  await act(() => player().play(0))
  await breaks()
  await breaks()
  await settled()
  expect(posted).toHaveLength(1)
  expect(JSON.stringify(posted)).not.toContain('media.example')
})

it.each([
  ['playback_terms', 403],
  ['playback_off', 403],
  ['forbidden', 403],
])(
  'a play the server refuses on purpose (%s) is no failure',
  async (error, status) => {
    using _ = reporting()
    resolver = () => Response.json({ error }, { status })
    const { player } = open()
    await act(() => player().play(0))
    await settled()
    expect(player().failure).toBeDefined()
    expect(asked).toBe(0)
  },
)

it('a play with no source says why, with the status and no file', async () => {
  using _ = reporting()
  resolver = () => Response.json({ error: 'no_source' }, { status: 404 })
  const { player } = open()
  await act(() => player().play(0))
  await settled()
  expect(posted[0]).toMatchObject({
    report: { code: 'no_source', status: 404 },
  })
  expect(posted[0]!.report).not.toHaveProperty('file')
  // It was no pick.
  expect(posted[0]!.report).not.toHaveProperty('ending')
})

/** The service worker, which says `said` of the file it was given. */
function cacheSays(said?: string) {
  const controller = {
    postMessage: (_: unknown, [port]: MessagePort[]) =>
      said && port!.postMessage(said),
  }
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { controller },
  })
}
type Sent = { report: Body & { steps: Body[]; file: Body } }

it('a failed file has its link read once, and the report says what came of it, never the link', async () => {
  using _ = reporting()
  cacheSays('answered')
  link = async (url) =>
    url.endsWith('/1')
      ? new Response('x', {
          status: 206,
          headers: { 'content-type': 'Video/X-Matroska; charset=x' },
        })
      : new Response('gone', { status: 410 })
  await brokenPlay()
  await expect.poll(() => posted.length).toBe(1)

  expect(read).toEqual([`${LINK}/1`, `${LINK}/2`])
  const { report } = posted[0] as Sent
  expect(report.file.link).toEqual({
    readable: true,
    status: 410,
    type: 'text/plain',
    ranges: false,
    cache: 'answered',
  })
  expect(report.steps).toContainEqual(
    expect.objectContaining({
      step: 'link_test',
      reason: 'readable',
      status: 206,
      format: 'video/x-matroska',
    }),
  )
  expect(JSON.stringify(posted)).not.toContain('T0K3N')
})

it('the case of #2919: the report names the link the page may not read and the cache that had answered', async () => {
  using _ = reporting()
  cacheSays('answered')
  await brokenPlay()
  await expect.poll(() => posted.length).toBe(1)
  expect((posted[0] as Sent).report.file.link).toEqual({
    readable: false,
    cache: 'answered',
  })
})

it('a link that answers a web page is no file the player may read', async () => {
  using _ = reporting()
  link = async () =>
    new Response('<html>', {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    })
  await brokenPlay()
  await expect.poll(() => posted.length).toBe(1)
  const { report } = posted[0] as Sent
  expect(report.file.link).toEqual({
    readable: false,
    status: 200,
    type: 'text/html',
    ranges: false,
  })
  expect(report.steps).toContainEqual(
    expect.objectContaining({
      step: 'link_test',
      reason: 'unreadable',
      format: 'text/html',
    }),
  )
})

it('no link is read while no report may leave: nobody to send it, off, refused to say, or a file of her own', async () => {
  await brokenPlay()
  expect(read).toEqual([])
  cleanup()

  using _ = reporting()
  for (const ask of [
    async () => Response.json({ automatic: false }),
    async () => new Response('<html>', { status: 502 }),
    () => Promise.reject(new TypeError('offline')),
    () => new Promise<Response>(() => {}),
  ]) {
    localStorage.clear()
    reports.ask = ask
    const steps = await brokenPlay()
    // The next file, and the failure after it, wait for no answer.
    expect(steps[1]).toMatchObject({ url: `${LINK}/2`, pending: false })
    expect(steps[2]!.message).toContain('As tentativas automáticas terminaram')
    expect(read).toEqual([])
    cleanup()
  }

  reports.ask = async () => Response.json({ automatic: true })
  const { player, breaks } = open()
  await act(async () => player().supply(`${LINK}/own.webm`))
  await breaks()
  await settled()
  expect(read).toEqual([])
})

it('a link that never answers holds only the report', async () => {
  using _ = reporting()
  link = () => new Promise(() => {})
  const steps = await brokenPlay()
  expect(steps[1]).toMatchObject({ url: `${LINK}/2`, pending: false })
  expect(steps[2]!.message).toContain('As tentativas automáticas terminaram')
  expect(posted).toHaveLength(0)
})

type Track = { kind: string; language: string; mode: string }

/** The element of the file on the screen, driven by hand. */
async function screen(
  player: ReturnType<typeof open>['player'],
  tracks: Track[] = [],
) {
  const video = document.createElement('video')
  const list = Object.assign(new EventTarget(), tracks, {
    length: tracks.length,
  })
  const state = {
    currentTime: 0,
    readyState: 4,
    seeking: false,
    duration: 6000,
    webkitAudioDecodedByteCount: 1000,
    textTracks: list,
  }
  for (const key of Object.keys(state) as (keyof typeof state)[])
    Object.defineProperty(video, key, {
      configurable: true,
      get: () => state[key],
      set: (value: never) => {
        state[key] = value
      },
    })
  await act(async () => {
    player().attach(video)
  })
  const tell = (name: string) =>
    act(async () => void video.dispatchEvent(new Event(name)))
  return {
    video,
    state,
    tell,
    /** The clock goes on to `time`. */
    playTo: async (time: number) => {
      state.currentTime = time
      await tell('timeupdate')
      await act(async () => player().track(video))
    },
    seek: async (to: number, landed = to) => {
      state.currentTime = to
      await tell('seeking')
      state.currentTime = landed
      await tell('seeked')
    },
  }
}
const codes = () => (posted as Sent[]).map(({ report }) => report.code)

it('a seek that lands elsewhere is reported once, with where it was to land; one that lands is only a step', async () => {
  using _ = reporting()
  const { player } = open()
  await act(() => player().play(0))
  const { seek } = await screen(player)
  await seek(600)
  await seek(900, 901)
  await settled()
  expect(asked).toBe(0)

  await seek(1200, 0)
  await seek(1300, 0)
  await settled()
  expect(codes()).toEqual(['seek_elsewhere'])
  const { steps } = (posted[0] as Sent).report
  // The seeks before it are one step.
  expect(steps.filter((s) => s.step === 'seek')).toMatchObject([
    { reason: 'asked', position: 1200 },
    { reason: 'elsewhere', position: 0 },
  ])
})

it('reports a refused automatic checkpoint once without the file or response', async () => {
  using _ = reporting()
  const { player } = open()
  const usual = fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
    url.endsWith('posicao') &&
    typeof init?.body === 'string' &&
    init.body.includes('checkpoint')
      ? Response.json({ error: 'private' }, { status: 400 })
      : usual(url, init),
  )
  await act(() => player().play(0))
  const { video, state } = await screen(player)
  await act(async () => player().loaded(video))
  for (const time of [90, 100]) {
    state.currentTime = time
    await act(async () => window.dispatchEvent(new Event('online')))
  }
  await settled()
  expect(codes()).toEqual(['http_error'])
  expect(posted[0]?.report).toMatchObject({
    status: 400,
    steps: [{ step: 'checkpoint', reason: 'http_400' }],
  })
  expect(posted[0]?.report).not.toHaveProperty('file')
  expect(JSON.stringify(posted)).not.toContain('private')
})

it('a file that starts over instead of where she stopped is a seek that landed elsewhere', async () => {
  using _ = reporting()
  const { player } = open()
  vi.stubGlobal(
    'fetch',
    (
      (usual) => async (url: string, init?: RequestInit) =>
        url.endsWith('posicao')
          ? Response.json({ position: 834_000, revisions: [1] })
          : usual(url, init)
    )(fetch),
  )
  await act(() => player().play(0))
  const { video, seek } = await screen(player)
  await act(async () => player().loaded(video))
  // The browser cuts a seek the file does not take to its start.
  await seek(0)
  await settled()
  expect(codes()).toEqual(['seek_elsewhere'])
})

it('silence and an audio other than the chosen one are reported while the file goes on', async () => {
  using _ = reporting()
  const { player } = open()
  await act(() => player().play(0))
  const { state, video, playTo } = await screen(player)
  player().fileStart().plays('en')
  state.webkitAudioDecodedByteCount = 0
  Object.defineProperty(video, 'played', {
    value: { length: 1, start: () => 0, end: () => 3 },
  })
  await playTo(1)
  await playTo(4)
  await playTo(9)
  await settled()
  expect(codes()).toEqual(['media_silent', 'wrong_audio'])
  expect((posted[1] as Sent).report).toMatchObject({ audio: 'pt-BR' })
  expect((posted[1] as Sent).report.steps.at(-1)).toMatchObject({
    step: 'track',
    reason: 'audio',
    language: 'en',
  })
  expect(player()).toMatchObject({ pending: false, failure: undefined })
  expect(player().source?.next).toBe(1)
})

it.each([
  ['the English guessed of a release that names no language', 'en', []],
  ['the language a dual audio release names', 'pt-BR', ['wrong_audio']],
])('%s, when the file plays another one', async (_, named, expected) => {
  using _reports = reporting()
  const guessed = { ...FILES[0], audio: [named], ambiguousAudio: true }
  resolver = () =>
    Response.json({
      ...guessed,
      url: LINK,
      sources: [1],
      sourceDetails: [guessed],
      remaining: 0,
    })
  const { player } = open({
    ...film,
    profile: {
      ...film.profile,
      preferredAudioLanguage: named as 'en' | 'pt-BR',
    },
  })
  await act(() => player().play(0))
  const { playTo } = await screen(player)
  player().fileStart().plays('ar')
  await playTo(1)
  await playTo(4)
  await settled()
  expect(codes()).toEqual(expected)
})

it('a track that states no language is not another language (Falha 2)', async () => {
  using _ = reporting()
  const { player } = open()
  await act(() => player().play(0))
  const { playTo } = await screen(player)
  player().fileStart().plays('und')
  await playTo(1)
  await playTo(4)
  await settled()
  expect(codes()).toEqual([])
})

it('a track she turned to by hand is right; one that did not play is reported', async () => {
  using _ = reporting()
  const { player } = open()
  await act(() => player().play(0))
  const { playTo } = await screen(player)
  await act(async () => player().audioChosen('en'))
  await playTo(1)
  await playTo(4)
  await settled()
  expect(asked).toBe(0)
  await act(async () => player().audioChosen('de', 'conversion'))
  await settled()
  expect((posted as Sent[]).map(({ report }) => report)).toMatchObject([
    { code: 'wrong_audio', audio: 'de' },
  ])
})

it('the next file without the subtitle she chose is reported, once the server said which it has', async () => {
  using _ = reporting()
  resolver = ({ failedFiles }) =>
    Response.json({
      ...FILES[(failedFiles as string[]).length],
      url: LINK,
      sources: [1, 2],
      sourceDetails: FILES,
      remaining: 1,
      subtitles: [],
    })
  const { player, breaks } = open()
  await act(() => player().play(0))
  const chosen = { kind: 'subtitles', language: 'es', mode: 'disabled' }
  const first = await screen(player, [chosen])
  chosen.mode = 'showing'
  await act(
    async () => void first.video.textTracks.dispatchEvent(new Event('change')),
  )
  await act(async () => player().recovered())
  await playThrough(first)
  await settled()
  expect(asked).toBe(0)

  await breaks()
  await playThrough(await screen(player))
  await settled()
  expect((posted as Sent[]).map(({ report }) => report)).toMatchObject([
    { code: 'wrong_subtitle', subtitle: 'es' },
  ])
})
it.each([
  { came: 'in the film', mode: 'showing', sent: [] },
  {
    came: 'in a file',
    src: '/api/legendas/a.vtt',
    mode: 'disabled',
    sent: [{ code: 'wrong_subtitle', subtitle: 'pt-BR' }],
  },
])(
  'a subtitle that came $came and says "error" as it shows is then $mode (Falha 130)',
  async ({ src, mode, sent }) => {
    using _ = reporting()
    const { player } = open()
    await act(() => player().play(0))
    const track = { kind: 'subtitles', language: 'pt-BR', mode: 'disabled' }
    const { video } = await screen(player, [track])
    expect(track.mode).toBe('showing')
    const element = document.createElement('track')
    if (src) element.src = src
    Object.defineProperty(element, 'track', { value: track })
    video.append(element)
    await act(async () => void element.dispatchEvent(new Event('error')))
    await settled()
    expect(track.mode).toBe(mode)
    expect((posted as Sent[]).map(({ report }) => report)).toMatchObject(sent)
  },
)

const playThrough = async ({ playTo }: Awaited<ReturnType<typeof screen>>) => {
  for (const time of [1, 4, 5]) await playTo(time)
}

// happy-dom leaves the element's constants out.
Object.assign(HTMLMediaElement, { HAVE_FUTURE_DATA: 3 })

it.each(['picture', 'transport'])(
  'reports the missing first frame once, followed by a %s timeout',
  async (timeout) => {
    using _ = reporting()
    vi.useFakeTimers({
      toFake: ['setInterval', 'clearInterval', 'performance'],
    })
    try {
      const { player } = open()
      await act(() => player().play(0))
      const { video, film } = filmingVideo({ frames: 'none' })
      film.picture = false
      await act(async () => {
        player().attach(video)
        await video.play()
      })
      await act(async () => void vi.advanceTimersByTime(16_000))
      await settled()
      expect(codes()).toEqual(['media_first_frame'])
      expect((posted as Sent[])[0]?.report.steps).toContainEqual(
        expect.objectContaining({ step: 'first_frame', reason: 'timeout' }),
      )
      if (timeout === 'transport') {
        Object.defineProperties(video, {
          readyState: { value: 2 },
          buffered: { value: { length: 0 } },
        })
      }
      await act(async () => void vi.advanceTimersByTime(16_000))
      await settled()
      expect(player().source?.next).toBe(2)
      expect(codes()).toEqual(
        timeout === 'transport'
          ? ['media_first_frame', 'media_stalled']
          : ['media_first_frame'],
      )
    } finally {
      vi.useRealTimers()
    }
  },
)

it('a stall is reported at once, with the link read, and once for the file', async () => {
  using _ = reporting()
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  try {
    const { player } = open()
    await act(() => player().play(0))
    const { video, state } = await screen(player)
    await act(async () => player().recovered())
    video.load = () => {}
    Object.defineProperties(video, {
      paused: { value: false },
      buffered: { value: { length: 0 } },
    })
    state.readyState = 2
    await act(async () => void vi.advanceTimersByTime(16_000))
    await settled()
    expect(player().recovering).toContain('mesma fonte')
    expect(codes()).toEqual(['media_stalled'])
    expect((posted[0] as Sent).report.file.link).toEqual({ readable: false })
    await act(async () => player().recovered())
    // The same file stops again: the next one plays, with no other report.
    await act(async () => void vi.advanceTimersByTime(16_000))
    await settled()
    expect(player().source?.next).toBe(2)
    expect(codes()).toEqual(['media_stalled'])
  } finally {
    vi.useRealTimers()
  }
})

it('a film that stops to load and goes on is reported once she leaves it, and the play does nothing of it', async () => {
  using _ = reporting()
  // Two leave at the same moment: as in a browser, one after the other.
  let turn: Promise<unknown> = Promise.resolve()
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: (_name: string, run: () => Promise<void>) =>
        (turn = turn.then(run)),
    },
  })
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  try {
    const { player } = open()
    await act(() => player().play(0))
    const { video, state } = await screen(player)
    await act(async () => player().recovered())
    Object.defineProperties(video, {
      paused: { value: false },
      buffered: { value: { length: 0 } },
      videoWidth: { value: 1920 },
      getVideoPlaybackQuality: { value: () => frames },
    })
    const frames = { totalVideoFrames: 0, droppedVideoFrames: 0 }
    /** Seconds of film, with the frames lost of each half. */
    const plays = async (seconds: number, lost = 0) => {
      state.readyState = 4
      for (let i = 0; i < seconds * 2; i++) {
        state.currentTime += 0.5
        frames.totalVideoFrames += 12
        frames.droppedVideoFrames += lost
        await act(async () => void vi.advanceTimersByTime(500))
      }
    }
    await plays(5)
    state.readyState = 2
    await act(async () => void vi.advanceTimersByTime(4000))
    await plays(5)
    await plays(4, 11)
    await settled()
    expect(codes()).toEqual([])
    expect(player()).toMatchObject({ recovering: '', failure: undefined })
    cleanup()
    await settled()
    expect((posted as Sent[]).map(({ report }) => report)).toMatchObject([
      {
        code: 'media_paused',
        file: { id: 'a'.repeat(64) },
        stutter: { times: 1, total: 4000, longest: 4000 },
      },
      {
        code: 'picture_stutter',
        stutter: { times: 1, total: 4000, dropped: 88 },
      },
    ])
  } finally {
    vi.useRealTimers()
  }
})

it('a stop is timed by what the player says, and tells how the film was held', async () => {
  using _ = reporting()
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  try {
    const { player } = open()
    await act(() => player().play(0))
    const { video, state } = await screen(player)
    await act(async () => player().recovered())
    let end = 0
    Object.defineProperties(video, {
      paused: { value: false },
      buffered: { value: { length: 1, start: () => 0, end: () => end } },
    })
    const goes = async (ms: number) => {
      for (let i = 0; i < ms; i += 10) {
        if (state.readyState === 4) state.currentTime += 0.01
        await act(async () => void vi.advanceTimersByTime(10))
      }
    }
    const says = (name: string, readyState: number) => {
      state.readyState = readyState
      video.dispatchEvent(new Event(name))
    }
    end = state.currentTime + 1
    says('playing', 4)
    await goes(2230)
    end = state.currentTime
    says('waiting', 2)
    await goes(1520)
    says('playing', 4)
    await goes(1000)
    cleanup()
    await settled()
    expect((posted as Sent[]).map(({ report }) => report)).toMatchObject([
      {
        code: 'media_paused',
        stutter: {
          times: 1,
          total: 1520,
          first: 2230,
          after: 'start',
          heldStart: 1000,
          heldStop: 0,
        },
      },
    ])
  } finally {
    vi.useRealTimers()
  }
})

it.each([
  ['between the two', true],
  ['after both', false],
])(
  'the same file loaded again, with a look at the film %s of its place and its seek, is a change',
  async (_when, looksBetween) => {
    using _ = reporting()
    vi.useFakeTimers({
      toFake: ['setInterval', 'clearInterval', 'performance'],
    })
    try {
      const { player } = open()
      await act(() => player().play(0))
      const { video, state, tell, playTo } = await screen(player)
      await act(async () => player().recovered())
      Object.defineProperties(video, {
        paused: { value: false },
        buffered: { value: { length: 0 } },
      })
      const goes = async (seconds: number) => {
        for (let i = 0; i < seconds * 2; i++) {
          if (state.readyState === 4) await playTo(state.currentTime + 0.5)
          await act(async () => void vi.advanceTimersByTime(500))
        }
      }
      await act(async () => player().loaded(video))
      await tell('seeking')
      await goes(60)
      // A retry, the converter or the proxy gives the element its file again:
      // it empties, opens at 0, and the player sends it to where she was.
      Object.assign(state, { currentTime: 0, readyState: 0 })
      await tell('emptied')
      state.readyState = 1
      await goes(0.5)
      await act(async () => player().loaded(video))
      expect(state.currentTime).toBeGreaterThan(50)
      state.seeking = true
      if (looksBetween) await goes(0.5)
      await tell('seeking')
      state.seeking = false
      await tell('seeked')
      await goes(2)
      state.readyState = 4
      await tell('playing')
      await goes(3)
      state.readyState = 2
      await tell('waiting')
      await goes(1.5)
      state.readyState = 4
      await tell('playing')
      await goes(1)
      cleanup()
      await settled()
      expect((posted as Sent[]).map(({ report }) => report)).toMatchObject([
        {
          code: 'media_paused',
          stutter: { times: 1, total: 1500, after: 'change' },
        },
      ])
    } finally {
      vi.useRealTimers()
    }
  },
)

it('a stop as long as a stall, while another file opens, is a pause: no stall is told', async () => {
  using _ = reporting()
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  try {
    const { player } = open()
    await act(() => player().play(0))
    const { video, state } = await screen(player)
    await act(async () => player().recovered())
    Object.defineProperties(video, {
      paused: { value: false },
      buffered: { value: { length: 0 } },
    })
    const plays = async () => {
      state.readyState = 4
      for (let i = 0; i < 10; i++) {
        state.currentTime += 0.5
        await act(async () => void vi.advanceTimersByTime(500))
      }
    }
    await plays()
    const fetched = fetch
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      url.endsWith('resolver') ? new Promise(() => {}) : fetched(url, init),
    )
    await act(async () => void player().chooseQuality(720))
    await settled()
    expect(player().pending).toBe(true)
    state.readyState = 2
    await act(async () => void vi.advanceTimersByTime(17_000))
    await plays()
    await settled()
    expect(codes()).toEqual([])
    cleanup()
    await settled()
    expect((posted as Sent[]).map(({ report }) => report)).toMatchObject([
      { code: 'media_paused', stutter: { times: 1, total: 17_000 } },
    ])
  } finally {
    vi.useRealTimers()
  }
})

it.each([
  ['4K, in the language asked for', 'pt-BR', 2160, ['missed_quality']],
  ['1080p, in another language', 'de', 1080, ['missed_audio']],
  ['what there is', 'pt-BR', 1080, []],
])(
  'a play that asks for %s says what it did not get',
  async (_, audio, maxResolution, expected) => {
    using _reports = reporting()
    const { player } = open({
      ...film,
      profile: {
        ...film.profile,
        maxResolution,
        preferredAudioLanguage: audio as 'de' | 'pt-BR',
      },
    })
    await act(() => player().play(0))
    const { playTo } = await screen(player)
    for (let at = 0; at <= 32; at++) await playTo(at)
    await settled()
    expect(codes()).toEqual(expected)
    const missed = { resolution: maxResolution, listed: 1080 }
    expect(posted).toMatchObject(
      expected.map(() => ({ report: { audio, missed } })),
    )
  },
)

it('the last steps tell the source, the link, the tracks, the seeks and each recovery', async () => {
  using _ = reporting()
  const { player, breaks } = open()
  await act(() => player().play(0))
  const subtitle = { kind: 'subtitles', language: 'es', mode: 'disabled' }
  const { video, tell, seek } = await screen(player, [subtitle])
  await act(async () => player().loaded(video))
  await tell('timeupdate')
  subtitle.mode = 'showing'
  await act(
    async () => void video.textTracks.dispatchEvent(new Event('change')),
  )
  await act(async () => player().audioChosen('en'))
  await seek(600)
  await breaks()
  await act(async () => player().recovered())
  await breaks()
  await settled()
  const { steps } = (posted[0] as Sent).report
  expect(steps).toContainEqual(
    expect.objectContaining({ step: 'link_test', reason: 'unreadable' }),
  )
  expect(ordered(steps).map((s) => [s.step, s.reason])).toEqual([
    ['start', 'success'],
    ['source', 'automatic'],
    ['link', 'opened'],
    ['track', 'subtitle'],
    ['track', 'audio'],
    ['seek', 'landed'],
    ['left_file', 'unknown'],
    ['media', 'error'],
    ['recovery', 'next_file'],
    ['replacement', 'success'],
    ['source', 'replacement'],
    ['recovery', 'playing'],
    ['media', 'error'],
  ])
})

it.each([true, false])(
  'the last steps tell whether a metadata retry recovered (%s)',
  async (recovers) => {
    using _ = reporting()
    const usual = fetch
    let calls = 0
    let up = false
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith('conversao')) {
        calls++
        return up
          ? Response.json({ url: LINK, duration: 40, audio: [] })
          : Response.json({}, { status: 503 })
      }
      return usual(url, init)
    })
    resolver = () =>
      Response.json({
        ...FILES[0],
        url: LINK,
        download: 'D0WNL0AD',
        sources: [1],
        sourceDetails: FILES,
        remaining: 0,
      })
    const { player, breaks } = open()
    await act(() => player().play(0))
    await act(async () => void (await player().source!.converted!.ask()))
    up = recovers
    await act(async () => void (await player().source!.converted!.ask()))
    up = true
    await act(async () => void (await player().source!.converted!.ask()))
    expect(calls).toBe(2)
    await act(async () =>
      player().fileStart().note({
        step: 'conversion',
        reason: 'failed',
        format: 'server',
        origin: 'connection',
      }),
    )
    await breaks()
    await settled()
    const { steps } = (posted[0] as Sent).report
    expect(steps.filter((s) => s.step === 'conversion')).toMatchObject([
      { reason: 'unavailable', origin: 'metadata', status: 503 },
      recovers
        ? { reason: 'available', origin: 'metadata' }
        : { reason: 'unavailable', origin: 'metadata', status: 503 },
      { reason: 'failed', format: 'server', origin: 'connection' },
    ])
    expect(JSON.stringify(posted)).not.toContain('D0WNL0AD')
  },
)

it('nothing her own file does becomes a step or a report', async () => {
  using _ = reporting()
  const { player, breaks } = open()
  await act(async () => player().supply('https://media.example/own.webm'))
  const { seek, playTo } = await screen(player)
  await seek(1200, 0)
  await playTo(1)
  await playTo(4)
  await settled()
  expect(asked).toBe(0)
  // Nor does a later play of the title tell it.
  await act(() => player().play(0))
  await breaks()
  await breaks()
  await settled()
  const { steps } = (posted[0] as Sent).report
  expect(
    steps.filter((s) => ['seek', 'link'].includes(s.step as string)),
  ).toEqual([])
})

it.each([false, true])(
  'ends the wait before the episode countdown (moving picture: %s)',
  async (moving) => {
    using _ = reporting()
    vi.useFakeTimers({
      toFake: ['setInterval', 'clearInterval', 'performance'],
    })
    try {
      const { player } = open({
        ...film,
        episode: {
          episodeId: 'tt9050713',
          season: 2,
          episode: 1,
          code: 'T2E1',
        },
      })
      await act(() => player().play(0))
      const { video, run, film: media } = filmingVideo()
      media.picture = moving
      if (moving) await act(() => vi.advanceTimersByTimeAsync(8500))
      await act(async () => {
        player().attach(video)
        player().loaded(video)
        await video.play()
        player().playingVideo(video)
      })
      await act(() => run(150))
      await settled()
      expect(codes()).toEqual(moving ? ['slow_start'] : [])
      await act(async () => {
        video.pause()
        video.dispatchEvent(new Event('ended'))
        player().end(video)
      })
      expect(player().ended).toBe(true)
      await act(() => vi.advanceTimersByTimeAsync(10_000))
      cleanup()
      await settled()
      expect(codes()).toEqual(moving ? ['slow_start'] : [])
    } finally {
      vi.useRealTimers()
    }
  },
)

it('emits playback/slow_start once when first frame takes over 8 s, with took, file and steps', async () => {
  using _ = reporting()
  const connection = { type: 'wifi', downlink: 12, rtt: 40, ssid: 'private' }
  vi.stubGlobal('navigator', { onLine: true, connection })
  let now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  const { player } = open()
  await act(() => player().play(0))
  for (let n = 0; n < 50; n++)
    player().fileStart().note({ step: 'link_test', reason: 'readable' })
  connection.downlink = 2
  now += 9_500
  await act(async () => player().recovered())
  // A second recovered() or leaving later does not emit again.
  now += 5_000
  await act(async () => player().recovered())
  cleanup()
  await settled()
  expect(codes()).toEqual(['slow_start'])
  expect((posted[0] as Sent).report.opening).toMatchObject({
    steps: { length: 8 },
  })
  expect(JSON.stringify((posted[0] as Sent).report.opening)).not.toContain(
    'ssid',
  )
  expect((posted[0] as Sent).report).toMatchObject({
    operation: 'playback',
    code: 'slow_start',
    opening: {
      before: { network: 'wifi', downKbps: 12000, rttMs: 40 },
      after: { network: 'wifi', downKbps: 2000, rttMs: 40 },
      steps: expect.arrayContaining([
        expect.objectContaining({ step: 'start' }),
      ]),
    },
    took: 9500,
    file: { id: 'a'.repeat(64), name: 'Mare.Baixa.a.1080p.mkv' },
  })
  expect((posted[0] as Sent).report.steps.length).toBeGreaterThan(0)
})

it('a file that breaks with a number no browser should give is only broken, and a step has the number', async () => {
  using _ = reporting()
  const video = document.createElement('video')
  Object.defineProperty(video, 'error', { get: () => ({ code: 9 }) })
  const { player, breaks } = open()
  await act(() => player().play(0))
  await act(async () => void player().attach(video))
  await breaks()
  await breaks()
  await settled()
  const { report } = posted.at(-1) as Sent
  expect(report.code).toBe('media_error')
  expect(report.steps).toContainEqual(
    expect.objectContaining({ step: 'media', origin: 'media_error_9' }),
  )
})

it.each([
  [undefined, 'unknown', undefined],
  [2, 'data_stopped', 'media_error_2'],
  [3, 'unplayable', 'media_error_3'],
  // The browser says the same of a refused link and of an unknown format.
  [4, 'unknown', 'media_error_4'],
])(
  'a file that breaks before its picture leaves a reason and how long it had (%s, #5013)',
  async (error, reason, origin) => {
    using _ = reporting()
    const video = document.createElement('video')
    Object.defineProperty(video, 'error', {
      get: () => error && { code: error },
    })
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const { player, breaks } = open()
    await act(() => player().play(0))
    await act(async () => void player().attach(video))
    now += 6_200
    await breaks()
    now += 3_000
    await act(async () => player().recovered())
    await breaks()
    await settled()
    const { steps } = (posted[0] as Sent).report
    // The second one had its picture before it broke.
    const left = steps.filter((s) => s.step === 'left_file')
    expect(left).toEqual([
      {
        step: 'left_file',
        reason,
        ...(origin && { origin }),
        duration: 6200,
        route: 'debrid',
        ago: expect.any(Number),
      },
    ])
  },
)

it('emits playback/slow_start when she leaves after waiting over 8 s without a first frame', async () => {
  using _ = reporting()
  let now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  const { player } = open()
  await act(() => player().play(0))
  now += 11_200
  cleanup()
  await settled()
  expect(codes()).toEqual(['slow_start'])
  expect((posted[0] as Sent).report).toMatchObject({
    operation: 'playback',
    code: 'slow_start',
    took: 11_200,
    file: { id: 'a'.repeat(64) },
  })
  expect((posted[0] as Sent).report.steps.at(-1)).toMatchObject({
    step: 'left_file',
    reason: 'closed',
    duration: 11_200,
  })
})

it('does not emit playback/slow_start when first frame or abandon is within 8 s, or after a terminal error', async () => {
  using _ = reporting()
  let now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)

  // Fast first frame (exactly 8,000 ms) -> silent.
  const fast = open()
  await act(() => fast.player().play(0))
  now += 8_000
  await act(async () => fast.player().recovered())
  await settled()
  expect(codes()).toEqual([])
  cleanup()

  // Fast abandon (5,000 ms) -> silent.
  const leftFast = open()
  await act(() => leftFast.player().play(0))
  now += 5_000
  cleanup()
  await settled()
  expect(codes()).toEqual([])

  // Terminal error before 8,000 ms, then left after > 8,000 ms -> only no_source, no slow_start.
  resolver = () => Response.json({ error: 'no_source' }, { status: 404 })
  const errored = open()
  await act(() => errored.player().play(0))
  now += 10_000
  cleanup()
  await settled()
  expect(codes()).toEqual(['no_source'])
})

const none = () => Response.json({ error: 'no_source' }, { status: 404 })
const inReport = () => (posted[0] as Sent).report
const reasonOf = (step: string) => inReport().steps.find((s) => s.step === step)

it.each([
  ['failed/first_byte', 'server', 'converter/silent', undefined, 'late'],
  ['failed/first_byte', 'server', 'converter/unreachable', 503, 'no_answer'],
  // Refused before anybody read the file: no reader has a name yet.
  ['failed/first_byte', undefined, 'connection/refused', 451, 'refused'],
  ['failed/playback', 'server', 'format/decode', undefined, 'unplayable'],
])(
  'a file whose converter failed is left for it (%s, %s, %s, %s, #5287)',
  async (reason, format, origin, status, left) => {
    using _ = reporting()
    const { player, breaks } = open()
    await act(() => player().play(0))
    await act(async () => {
      player().attach(document.createElement('video'))
      player()
        .fileStart()
        .note({ step: 'conversion', reason, format, origin, status })
    })
    await breaks()
    await breaks()
    await settled()
    expect(reasonOf('left_file')).toMatchObject({
      reason: left,
      origin: `converter/${origin.split('/')[1]}`,
      ...(status && { status }),
    })
  },
)

it('a file the proxy did not read is left for it, and not once it is read (#5287)', async () => {
  using _ = reporting()
  const { player, breaks } = open()
  const reads = (said: { reason: string; origin?: string; status?: number }) =>
    act(async () =>
      player()
        .fileStart()
        .note({ step: 'link', format: 'proxy', ...said }),
    )
  await act(() => player().play(0))
  await reads({ reason: 'unread', origin: 'refused', status: 409 })
  await breaks()
  await reads({ reason: 'unread', origin: 'unreachable' })
  await reads({ reason: 'read' })
  await breaks()
  await settled()
  const left = inReport().steps.filter((s) => s.step === 'left_file')
  expect(left).toMatchObject([
    { reason: 'refused', origin: 'proxy/refused', status: 409 },
    { reason: 'unknown' },
  ])
  expect(left[1]).not.toHaveProperty('origin')
})

it("the browser's own media error 4 stays unknown after the converter failed (#5013)", async () => {
  using _ = reporting()
  const video = document.createElement('video')
  Object.defineProperty(video, 'error', { get: () => ({ code: 4 }) })
  const { player, breaks } = open()
  await act(() => player().play(0))
  await act(async () => {
    player().attach(video)
    player().fileStart().note({
      step: 'conversion',
      reason: 'failed/first_byte',
      format: 'server',
      origin: 'converter/silent',
    })
  })
  await breaks()
  await breaks()
  await settled()
  expect(reasonOf('left_file')).toMatchObject({
    reason: 'unknown',
    origin: 'media_error_4',
  })
})

it('a play whose files all broke keeps its code and says how it ended (#5287)', async () => {
  using _ = reporting()
  const { player, breaks } = open()
  await act(() => player().play(0))
  const usual = resolver
  resolver = none
  await breaks()
  await settled()
  expect(inReport()).toMatchObject({
    code: 'media_error',
    playEnd: { code: 'no_source', status: 404 },
  })
  expect(inReport()).not.toHaveProperty('status')
  // "Relatar problema" says the same.
  expect(playingNow()?.[0]).toMatchObject({ playEnd: { status: 404 } })
  cleanup()

  // The list ran out here: nobody was asked, so there is no status.
  posted = []
  localStorage.clear()
  resolver = usual
  await brokenPlay()
  expect(inReport()).toMatchObject({ code: 'media_error' })
  expect(inReport().playEnd).toEqual({ code: 'no_source' })
})

it('a play with only torrents left says so, and how the debrid refused (#5287)', async () => {
  using _ = reporting()
  const only = (debrid?: string) => () =>
    Response.json(
      { error: 'torrent_only', debrid, torrents: [] },
      { status: 422 },
    )
  resolver = only('provider_unavailable')
  const { player } = open()
  await act(() => player().play(0))
  await settled()
  expect(inReport().code).toBe('torrent_only')
  expect(reasonOf('start')).toMatchObject({
    reason: 'torrent_only',
    status: 422,
    origin: 'provider_unavailable',
  })
  cleanup()
  posted = []
  localStorage.clear()
  resolver = only()
  const other = open()
  await act(() => other.player().play(0))
  await settled()
  expect(reasonOf('start')).not.toHaveProperty('origin')
})

it('keeps concurrent launches and their discovery evidence separate', async () => {
  using _ = reporting()
  const first = open()
  const second = open()
  let listed = 0
  resolver = () => {
    const response = none()
    response.headers.set(
      'Finder-Discovery',
      JSON.stringify({ listed: ++listed }),
    )
    return response
  }
  await act(async () => {
    await Promise.all([first.player().play(0), second.player().play(0)])
  })
  await settled()
  expect(posted).toHaveLength(2)
  const reports = posted.map((body) => (body as Sent).report)
  const ids = reports.map(({ playbackStart }) => (playbackStart as Body).id)
  expect(ids).toEqual([expect.any(String), expect.any(String)])
  expect(ids[0]).not.toBe(ids[1])
  expect(
    reports.map(({ steps }) => steps.map((step) => step.discovery)),
  ).toEqual(expect.arrayContaining([[{ listed: 1 }], [{ listed: 2 }]]))
})

it('a request the player gives up on is cancelled, not a network failure (#5287)', async () => {
  using _ = reporting()
  const { player, breaks } = open()
  await act(() => player().play(0))
  const previous = playingNow()?.[0].playbackStart?.id
  expect(previous).toBeTruthy()
  const usual = fetch
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
    url.endsWith('resolver')
      ? new Promise((_, fail) => {
          const { signal } = init!
          signal!.addEventListener('abort', () => fail(signal!.reason as Error))
        })
      : usual(url, init),
  )
  await act(async () => void player().play(1, true))
  await act(async () => player().stopRecovery(true))
  vi.stubGlobal('fetch', usual)
  resolver = none
  await act(() => player().play(0))
  await settled()
  expect(inReport().playbackStart).toMatchObject({ id: expect.any(String) })
  expect(inReport().playbackStart).not.toMatchObject({ id: previous })
  expect(reasonOf('start')).toBeUndefined()
  expect(reasonOf('replacement')).toMatchObject({
    reason: 'cancelled',
    status: 0,
  })
  void breaks
})

it("a silent film names its file's audio codec, as read or as listed (#5287)", async () => {
  using _ = reporting()
  const listed = resolver
  const silence = async (read?: string) => {
    posted = []
    localStorage.clear()
    const { player } = open()
    await act(() => player().play(0))
    if (read)
      await act(async () =>
        player()
          .fileStart()
          .read({ tracks: [{ language: 'pt', codec: read }] }),
      )
    await act(() => player().play(1, true, 'silent'))
    await settled()
    cleanup()
    return inReport()
  }
  expect((await silence()).file).not.toHaveProperty('audioCodec')
  expect(await silence('E-AC-3')).toMatchObject({
    code: 'media_silent',
    file: { audioCodec: 'e-ac-3' },
  })
  resolver = () =>
    Response.json({
      ...FILES[0],
      url: LINK,
      sources: [1],
      sourceDetails: [{ ...FILES[0], audioCodec: 'DTS' }],
      remaining: 0,
    })
  expect(await silence()).toMatchObject({ file: { audioCodec: 'dts' } })
  expect(await silence('E-AC-3')).toMatchObject({
    file: { audioCodec: 'e-ac-3' },
  })
  resolver = listed
})

it('keeps preparation evidence on the request that received it', async () => {
  using _ = reporting()
  let next = 0
  resolver = () => {
    next++
    const advance = {
      fileId: String(next).repeat(64),
      next,
      remaining: 3 - next,
      reason: next === 2 ? 'preparing' : 'file_restricted',
    }
    return Response.json({ advance }, { status: 202 })
  }
  const { player } = open()
  await act(() => player().play(0))
  await settled()
  const steps = inReport().steps.filter((s) => s.step === 'start')
  expect(steps).toMatchObject([
    { remaining: 2 },
    { remaining: 1, waitConfirmed: false },
    { remaining: 0 },
  ])
  expect(steps[2]).not.toHaveProperty('waitConfirmed')
})

it('distinguishes a confirmed download from an inconclusive check', async () => {
  using _ = reporting()
  let calls = 0
  resolver = () => {
    if (++calls > 2) return none()
    const advance = {
      fileId: 'a'.repeat(64),
      next: 1,
      remaining: 0,
      reason: 'preparing',
      unsure: calls === 2 || undefined,
    }
    return Response.json({ advance }, { status: 202 })
  }
  vi.useFakeTimers()
  try {
    const { player } = open()
    await act(async () => void player().play(0))
    await act(() => vi.advanceTimersByTimeAsync(21_000))
    expect(inReport().steps.filter((s) => s.step === 'start')).toMatchObject([
      { remaining: 0, waitConfirmed: true },
      { remaining: 0, waitConfirmed: false },
      { status: 404 },
    ])
  } finally {
    vi.useRealTimers()
  }
})
