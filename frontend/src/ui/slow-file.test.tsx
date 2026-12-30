// @vitest-environment happy-dom
// A film whose file arrives slower than it plays goes on from another file
// before it stops (#5001).
import { readBy, readFilm } from '@filmes/finder/media-reading'
import { playingNow, receiveFailures } from '@filmes/finder/failure-report'
import { SlowChange } from '@filmes/finder/slow-change'
import { NetworkSpeeds } from '@filmes/finder/network-speed'
import { startOutcome, type StartReport } from '@filmes/finder/playback-start'
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import type { SourceDetail } from '@filmes/finder/source-details'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import arrivals from '../../../packages/finder/slow-arrival-golden.json'
import { FilmAhead } from './film-ahead'
import { film } from './film-props.fixture'
import { Reel } from './reel.fixture'

type Body = {
  list?: boolean
  exactQuality?: number
  expectedFile?: string
  from: number
  manual?: boolean
  requestedAudio?: string
  failedFiles: string[]
  networkSpeed?: number
}
const id = (letter: string) => letter.repeat(64)
const file = (
  next: number,
  letter: string,
  resolution: number,
  audio = ['pt-BR'],
) => ({
  next,
  fileId: id(letter),
  resolution,
  audio,
  audioEvidence: 'confirmed' as SourceDetail['audioEvidence'],
  addons: ['torrentio'],
})

let files: (ReturnType<typeof file> &
  Pick<SourceDetail, 'toFetch' | 'size' | 'fits'>)[]
let originals: string[] | undefined
let asked: Body[]
/** Every search, also the ones before the film plays. */
let sent: Body[]
/** What the server says of a file that it does not open, by its letter. */
let refused: Record<string, object>
/** What the server counts of the play. */
let told: {
  deliveryAttempt?: string
  deliveryResult?: string
  client?: string
  stages?: { slow?: number }
  start?: StartReport
}[]

function wanted({ expectedFile, exactQuality, ...body }: Body) {
  const { requestedAudio: voice, failedFiles } = body
  if (expectedFile) return files.find((f) => f.fileId === expectedFile)
  if (body.manual) return files[body.from]
  return files
    .toSorted(
      (a, b) =>
        Number(b.resolution === exactQuality) -
        Number(a.resolution === exactQuality),
    )
    .find(
      (f) =>
        !failedFiles.includes(f.fileId) && (!voice || f.audio.includes(voice)),
    )
}

beforeEach(() => {
  vi.useFakeTimers()
  // happy-dom has none of the browser's names for these states.
  Object.assign(HTMLMediaElement, {
    HAVE_METADATA: 1,
    HAVE_FUTURE_DATA: 3,
    NETWORK_IDLE: 1,
  })
  localStorage.clear()
  originals = undefined
  files = [file(1, 'a', 1080), file(2, 'b', 1080), file(3, 'c', 720)]
  asked = []
  sent = []
  told = []
  refused = {}
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('desfecho')) {
      told.push(JSON.parse(init!.body as string) as (typeof told)[number])
      return new Response(null, { status: 204 })
    }
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1], automatic: true })
    const body = JSON.parse(init!.body as string) as Body
    if (!body.list) asked.push(body)
    if (!body.list) sent.push(body)
    const no = refused[body.expectedFile?.[0] ?? '']
    if (no) return Response.json(no, { status: 404 })
    const found = wanted(body)
    if (!found) return Response.json({ error: 'no_source' }, { status: 404 })
    return Response.json({
      ...found,
      originalAudio: originals,
      deliveryAttempt: found.fileId.slice(0, 32),
      url: 'https://link.example/' + found.fileId[0],
      linkId: 'link' + found.fileId[0],
      sources: files.map((f) => f.next),
      sourceDetails: files,
    })
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const props: FilmPlayerProps = {
  ...film,
  profile: { ...film.profile, maxResolution: 2160 },
}
const kept = () => {
  const { household, person, film } = props
  return localStorage.getItem(
    'finder:quality:' + JSON.stringify([household, person, film]),
  )
}

const pass = (ms = 0) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

/** The title plays from its first file, with `held` seconds of film; one that
 * `converts` gave no picture yet. */
async function playing(
  rate = 0.5,
  held = 20,
  converts = false,
  episode?: FilmPlayerProps['episode'],
  prepare?: (reel: Reel, letter: string) => void,
) {
  const progress = vi.fn<(video: HTMLVideoElement) => void>()
  const { result, unmount } = renderHook(() =>
    usePlayer({ ...props, episode }, progress),
  )
  const player = () => result.current
  await act(() => player().play(0))
  /** How fast each file arrives. */
  const rates: Record<string, number> = { a: rate }
  /** How many seconds each file has, when it is not as long as the film. */
  const lasts: Record<string, number> = {}
  let shown = player().source!.url
  let reel = new Reel(rate)
  prepare?.(reel, 'a')
  function reelOf(fileId: string, arrives = 2) {
    const next = new Reel(arrives)
    prepare?.(next, fileId[0]!)
    next.lasts = lasts[fileId[0]!] ?? 5400
    return next
  }
  async function opened() {
    await act(async () => void player().attach(reel.video))
    // Reel emits seeking only when loaded actually writes the playhead.
    const seeking = () => player().seeking(reel.video)
    reel.video.addEventListener('seeking', seeking)
    await act(async () => player().loaded(reel.video))
    reel.video.removeEventListener('seeking', seeking)
    await act(async () => player().recovered())
  }
  if (converts) {
    await act(async () => void player().attach(reel.video))
    await act(async () => player().fileStart().converting?.(true))
  } else {
    await opened()
    reel.at = 40
    reel.from = 0
    reel.end = 40 + held
  }
  asked = []
  let beside: { url: string; reel: Reel } | undefined
  /** The page shows the file that plays now. */
  async function shows({ source }: ReturnType<typeof player>) {
    if (!source || source.url === shown) return
    // The element that got ready is the one that plays.
    shown = source.url
    reel = beside?.url === shown ? beside.reel : reelOf(source.fileId!)
    await opened()
  }
  /** The page mounts the file that gets ready, or lets go of it. */
  async function mounts({ replacement }: ReturnType<typeof player>) {
    if (!replacement) {
      beside = undefined
      return
    }
    const { url, fileId } = replacement.source
    if (url === beside?.url) return
    const next = reelOf(fileId!, rates[fileId![0]!])
    beside = { url, reel: next }
    await act(async () => player().placed(next.video))
  }
  let speculative = 0
  /** Half a second of the file that gets ready. */
  async function getsReady() {
    if (!beside) return
    const before = beside.reel.end
    beside.reel.goes(false)
    speculative += beside.reel.end - before
    const { video } = beside.reel
    if (video.readyState > 2)
      await act(async () => player().replacement?.check(video))
  }
  let played = 0
  /** `seconds` of the film, with what the page would do meanwhile. */
  async function runs(seconds: number) {
    for (let look = 0; look < seconds * 2; look++) {
      const now = player()
      await shows(now)
      await mounts(now)
      const start = reel.at
      reel.goes(true)
      played = reel.at - start
      await act(async () => player().track(reel.video))
      await getsReady()
      await pass(500)
    }
  }
  return {
    player,
    unmount,
    progress,
    played: () => played,
    speculative: () => speculative,
    rates,
    lasts,
    runs,
    reel: () => reel,
    /** Nothing more of the film arrives. */
    breaks: () => reel.breaks(),
    file: () => player().source?.fileId?.[0],
    preview: () => beside?.reel,
    beside: () => player().replacement?.source.fileId?.[0],
  }
}

it('another file of the same quality takes over where the film is, before it stops', async () => {
  const { player, runs, file, reel } = await playing()
  await runs(7)
  expect(player().replacement).toBeUndefined()
  await runs(8)
  expect(file()).toBe('b')
  expect(asked.map((body) => body.expectedFile)).toEqual([id('b')])
  // Fifteen seconds of film went by, and it was never without film.
  expect(reel().at).toBeCloseTo(55, 0)
  expect(player().source).toMatchObject({ previous: 'slow' })
  expect(player().source?.told).toBeUndefined()
  expect(player().recovering).toBe('')
  expect(told.filter((body) => body.deliveryAttempt)).toMatchObject([
    { deliveryAttempt: 'a'.repeat(32), deliveryResult: 'stalled' },
  ])
  expect(told.filter(({ stages }) => stages?.slow !== undefined)).toMatchObject(
    [{ client: 'site', route: 'debrid' }],
  )
})

it('only the current video can complete its delivery after a switch', async () => {
  const { player, runs, reel, file } = await playing()
  const previous = reel().video
  const oldPlayer = player()
  await runs(15)
  expect(file()).toBe('b')
  const completed = () =>
    told.filter((body) => body.deliveryResult === 'completed')
  await act(async () => player().end(previous))
  expect(completed()).toEqual([])
  await runs(1)
  expect(player().video()).not.toBe(previous)
  await act(async () => oldPlayer.end(previous))
  await act(async () => player().end(previous))
  expect(completed()).toEqual([])
  await act(async () => player().end(reel().video))
  expect(completed()).toMatchObject([{ deliveryAttempt: 'b'.repeat(32) }])
})

/** What the only start came to. */
function outcome() {
  const starts = told.flatMap(({ start }) => start ?? [])
  expect(new Set(starts.map((start) => start.id)).size).toBe(1)
  const last = starts.at(-1)!
  return startOutcome('events' in last ? last.events : [])
}

it.each([
  ['of the same quality', () => {}],
  ['one quality down', () => void files.splice(1, 1)],
])(
  'a file %s that takes over within the ten seconds of a start is no stop, nor another start',
  async (_, list) => {
    list()
    const { runs, reel, file: current } = await playing(0.5, 5)
    // The start counts from its sound.
    reel().mute = 3
    await runs(12.5)
    expect(current()).not.toBe('a')
    await runs(6)
    expect(outcome()).toMatchObject({ verdict: 'passed', retries: 1 })
  },
)

it('a recording never takes the place of the slow one (#4331)', async () => {
  const recordings = [file(2, 'b', 1080), file(3, 'c', 720)]
  files = [
    file(1, 'a', 1080),
    ...recordings.map((each) => ({ ...each, camera: true as const })),
  ]
  const { runs, file: current } = await playing()
  await runs(30)
  expect(current()).toBe('a')
  expect(asked).toEqual([])
})

it('one quality down is said once, stays down, and is not her choice', async () => {
  files = [file(1, 'a', 1080), file(3, 'c', 720), file(4, 'd', 720)]
  const { player, runs, file: current } = await playing()
  await runs(16)
  expect(current()).toBe('c')
  expect(player().source?.told).toBe(
    'A fonte de 1080p estava lenta. Tocando em 720p.',
  )
  expect(player().source?.otherQuality).toBeUndefined()
  expect(kept()).toBeNull()
  // The next one that breaks goes to its own quality, not back up.
  files.push(file(5, 'e', 1080))
  await act(async () => void player().play(3, true))
  await pass()
  expect(current()).toBe('d')
})

it('a slow file cannot lower the quality she fixed for this play', async () => {
  const { player, runs, rates, file: current } = await playing(0.5, 40)
  rates.b = 0.4
  await act(async () => void player().chooseQuality(1080))
  await runs(75)
  expect(current()).toBe('a')
  expect(player().pickedQuality).toBe(1080)
  expect(kept()).toBe('1080')
})

it('a file too slow to take over leaves the turn to the next one', async () => {
  files.splice(2, 0, file(4, 'd', 1080))
  const { runs, file: current, rates } = await playing(0.5, 30)
  rates.b = 0.4
  await runs(45)
  expect(current()).toBe('d')
  expect(asked.map((body) => body.expectedFile)).toEqual([id('b'), id('d')])
})

it('with no other file that keeps up, the film stays and is not searched for again', async () => {
  const { runs, file: current, rates, player } = await playing(0.8, 12)
  rates.b = rates.c = 0.4
  await runs(60)
  expect(current()).toBe('a')
  expect(asked).toHaveLength(2)
  expect(player().replacement).toBeUndefined()
  expect(player().failure).toBeUndefined()
})

/** The files that play in a minute and a half, each slow as soon as it is on. */
async function eachSlow({
  player,
  runs,
  reel,
  file: current,
}: Awaited<ReturnType<typeof playing>>) {
  const seen = new Set<string | undefined>()
  for (let second = 0; second < 90; second++) {
    await runs(1)
    if (player().replacement) continue
    seen.add(current())
    reel().rate = 0.5
  }
  return [...seen]
}
const many = () =>
  'abcdef'.split('').map((letter, n) => file(n + 1, letter, 1080))

it('changes at most twice in a play: then the network is slow', async () => {
  files = many()
  expect(await eachSlow(await playing())).toEqual(['a', 'b', 'c'])
})

it('the slow start of a conversion keeps its own rule, and is none of the two', async () => {
  files = many()
  const film = await playing(0, 0, true)
  await film.runs(1.5)
  expect(asked).toEqual([])
  await film.runs(2.5)
  expect(film.file()).toBe('b')
  expect(film.player().source?.previous).not.toBe('slow')
  expect(await eachSlow(film)).toEqual(['b', 'c', 'd'])
})

it.each<
  [string, (film: Awaited<ReturnType<typeof playing>>) => void | Promise<void>]
>([
  ['paused', ({ reel }) => void (reel().paused = true)],
  [
    'after she jumped',
    ({ player, reel }) => act(async () => player().seeking(reel().video)),
  ],
])('a slow file %s is left alone', async (_, does) => {
  const film = await playing()
  await film.runs(5)
  await does(film)
  await film.runs(18)
  expect(asked).toEqual([])
  expect(film.file()).toBe('a')
})

it.each(['seek', 'pause', 'end'] as const)(
  '%s retires a ready file before a failure can promote it',
  async (action) => {
    const { player, reel, runs, rates, beside, file } = await playing()
    rates.b = 1.2
    await runs(14)
    expect(beside()).toBe('b')
    const { video } = reel()
    const position = video.currentTime
    await act(async () => {
      if (action === 'seek') {
        reel().at = 90
        player().seeking(video)
      } else {
        reel().paused = true
        if (action === 'pause') player().save(video)
        else player().end(video)
      }
    })
    expect(beside()).toBeUndefined()
    expect(file()).toBe('a')
    expect(video.currentTime).toBe(action === 'seek' ? 90 : position)
    expect(player().resumes()).toBe(action === 'seek')
  },
)

it('handles pause, play and failure on the same video restored from the page cache', async () => {
  const { player, reel, file } = await playing()
  const { video } = reel()
  video.addEventListener('pause', () => player().save(video))
  video.addEventListener('play', () => player().started(video))
  video.addEventListener('error', () => void player().play(1, true))
  for (const type of ['pagehide', 'pageshow']) {
    await act(async () => {
      window.dispatchEvent(Object.assign(new Event(type), { persisted: true }))
    })
  }
  reel().paused = true
  await act(async () => void video.dispatchEvent(new Event('pause')))
  expect(player().resumes()).toBe(false)
  reel().paused = false
  await act(async () => void video.dispatchEvent(new Event('play')))
  expect(player().resumes()).toBe(true)
  await act(async () => void video.dispatchEvent(new Event('error')))
  await pass()
  expect(file()).toBe('b')
})

it('exit rejects progress and playback from the old video before detach', async () => {
  const { player, runs, reel, rates, progress, beside } = await playing()
  rates.b = 1.2
  await runs(14)
  expect(beside()).toBe('b')
  const old = player()
  const { video } = reel()
  const play = vi.spyOn(video, 'play')
  progress.mockClear()
  await act(async () => {
    old.leave()
    old.track(video)
    old.loaded(video)
    await old.play(1, true)
  })
  expect(progress).not.toHaveBeenCalled()
  expect(play).not.toHaveBeenCalled()
  expect(player().source).toBeUndefined()
  expect(beside()).toBeUndefined()
})

it('a late error from the previous episode cannot reopen it', async () => {
  const episode = { episodeId: 'tt1', season: 1, episode: 1, code: 'T1E1' }
  const first = await playing(0.5, 20, false, episode)
  first.rates.b = 1.2
  await first.runs(14)
  expect(first.beside()).toBe('b')
  const previous = first.player()
  first.unmount()
  const next = await playing(2, 20, false, {
    ...episode,
    episodeId: 'tt2',
    episode: 2,
    code: 'T1E2',
  })
  await act(async () => void previous.play(1, true))
  await pass()
  expect(asked).toEqual([])
  expect(next.file()).toBe('a')
})

it('a file on its way goes when she picks another', async () => {
  const { player, runs, rates, beside, file: current } = await playing(0.5, 20)
  rates.b = 0.9
  await runs(12)
  expect(beside()).toBe('b')
  await act(async () => void player().chooseQuality(720))
  await pass()
  expect(beside()).toBe('c')
  await runs(6)
  expect(current()).toBe('c')
  expect(told.some((body) => body.deliveryAttempt)).toBe(false)
  expect(player().source?.told).toBe('Tocando em 720p.')
})

it('a source she picked by hand gives way too', async () => {
  const { player, runs, reel, file: current } = await playing(2)
  await act(async () => void player().chooseSource(2))
  await runs(3)
  expect(current()).toBe('b')
  expect(player().source?.manual).toBe(true)
  reel().rate = 0.5
  await runs(30)
  expect(current()).toBe('a')
})

/** The reasons the report has of the slow change. */
const slowSteps = () => {
  const [{ steps = [] }] = playingNow()!
  return steps.flatMap(({ step, reason }) => (step === 'slow' ? [reason] : []))
}
/** The server holds its answers until they are let go. */
function holds() {
  const answer = fetch
  const held: (() => void)[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = init?.body ? (JSON.parse(init.body as string) as Body) : null
    if (url.endsWith('resolver') && !body?.list) {
      const said = answer(url, init)
      await new Promise<void>((go) => held.push(go))
      return said
    }
    return answer(url, init)
  })
  return () => held.splice(0).forEach((go) => go())
}
const names = () => asked.map((body) => body.expectedFile?.[0])

it('a film that breaks while a link is on its way asks for the others at once, and not for that one again', async () => {
  files = [...files, file(4, 'd', 1080), file(5, 'e', 720)]
  const { player, runs, breaks, file: current } = await playing()
  const letGo = holds()
  while (!asked.length) await runs(0.5)
  expect(names()).toEqual(['b'])
  breaks()
  const at = performance.now()
  await act(async () => void player().play(1, true))
  // What any film that breaks asks for, three at once.
  expect(names()).toEqual(['b', 'c', 'd'])
  expect(performance.now()).toBe(at)
  expect(slowSteps()).toEqual(['found'])
  await act(async () => letGo())
  await pass()
  expect(current()).toBe('b')
  expect(names()).toEqual(['b', 'c', 'd'])
  expect(slowSteps()).toEqual(['found'])
  expect(player().replacement).toBeUndefined()
})

it('a link on its way far down the list takes no turn from the first ones', async () => {
  files = [
    file(1, 'a', 1080),
    file(2, 'b', 720),
    file(3, 'c', 720),
    file(4, 'd', 720),
    file(5, 'e', 1080),
  ]
  const { player, runs, breaks } = await playing()
  const letGo = holds()
  while (!asked.length) await runs(0.5)
  expect(names()).toEqual(['e'])
  breaks()
  await act(async () => void player().play(1, true))
  expect(names()).toEqual(['e', 'b', 'c', 'd'])
  await act(async () => letGo())
})

it('a film that breaks while a link that opened gets its picture goes on in it at once', async () => {
  files = [...files, file(4, 'd', 1080)]
  const { player, runs, rates, breaks, beside, file: current } = await playing()
  rates.b = 0
  await runs(12)
  expect(beside()).toBe('b')
  expect(names()).toEqual(['b'])
  breaks()
  const at = performance.now()
  await act(async () => void player().play(1, true))
  await pass()
  expect(current()).toBe('b')
  expect(performance.now()).toBe(at)
  expect(names().filter((name) => name === 'b')).toHaveLength(1)
  expect(player().replacement).toBeUndefined()
  expect(slowSteps()).toEqual(['found'])
})

it('a film that breaks beside a file with a picture goes on in it', async () => {
  const { player, runs, rates, breaks, beside, file: current } = await playing()
  rates.b = 1.2
  await runs(14)
  expect(beside()).toBe('b')
  breaks()
  await act(async () => void player().play(1, true))
  await runs(1)
  expect(current()).toBe('b')
  expect(asked).toHaveLength(1)
  expect(player().recovering).toBe('')
})

it('a late error from the broken file cannot restart its ready successor', async () => {
  const { player, runs, rates, breaks, file } = await playing()
  rates.b = 1.2
  await runs(14)
  const broken = player()
  breaks()
  await act(async () => void broken.play(1, true))
  await runs(1)
  expect(file()).toBe('b')
  const successor = player().video()!
  const place = successor.currentTime
  await act(async () => {
    successor.currentTime = place + 10
    broken.placed(successor)
  })
  expect(successor.currentTime).toBe(place + 10)
  await act(async () => void broken.play(1, true))
  await pass()
  expect(asked).toHaveLength(1)
  expect(file()).toBe('b')
})

it('a film that breaks between two tries is looked for at once', async () => {
  files = [...files, file(4, 'd', 1080), file(5, 'e', 1080)]
  refused = { b: { error: 'no_source' } }
  const { player, runs, breaks } = await playing()
  while (!asked.length) await runs(0.5)
  await pass()
  expect(names()).toEqual(['b'])
  breaks()
  const at = performance.now()
  await act(async () => void player().play(1, true))
  expect(names()).toEqual(['b', 'c', 'd', 'e'])
  expect(performance.now()).toBe(at)
  expect(slowSteps()).not.toContain('kept')
})

it('a file of another length on its way for a film that broke gives way to the next', async () => {
  files = [...files, file(4, 'd', 1080)]
  const { player, runs, breaks, lasts, file: current } = await playing()
  lasts.b = 3500
  const letGo = holds()
  while (!asked.length) await runs(0.5)
  breaks()
  await act(async () => void player().play(1, true))
  await act(async () => letGo())
  await pass()
  expect(current()).toBe('b')
  for (let i = 0; i < 6; i++) {
    await runs(1)
    await act(async () => letGo())
  }
  expect(current()).toBe('c')
})

it('a film that stands completely still does not wait for the file on its way', async () => {
  files = many()
  const { player, runs, rates, breaks, beside, file: current } = await playing()
  // None opens, and each has its twenty seconds.
  for (const letter of 'bcdef') rates[letter] = 0
  await runs(12)
  expect(beside()).toBe('b')
  breaks()
  let stood = 0
  while (stood < 60 && !player().recovering)
    stood += await runs(1).then(() => 1)
  expect(stood).toBeLessThan(40)
  expect(player().recovering).toBe(
    'Sem progresso. Tentando a mesma fonte novamente.',
  )
  expect(beside()).toBeUndefined()
  expect(current()).toBe('a')
})

it('a file that stayed gives way to one that joins the list', async () => {
  files = [file(1, 'a', 1080), file(2, 'b', 1080)]
  const { player, runs, reel, rates, file: current } = await playing(0.8, 12)
  rates.b = 0.4
  await runs(40)
  expect(current()).toBe('a')
  // An addon that was late: the list comes again, with its file.
  files.push(file(4, 'd', 1080))
  await act(async () => void player().chooseQuality(1080))
  await pass()
  reel().end = reel().at + 12
  await runs(20)
  expect(current()).toBe('d')
  expect(
    asked.filter(({ expectedFile }) => expectedFile === id('b')),
  ).toHaveLength(1)
})

it('a file of another length does not take the place of the slow one', async () => {
  files.splice(2, 0, file(4, 'd', 1080))
  const { player, runs, lasts, file: current } = await playing(0.5, 30)
  lasts.b = 3500
  await runs(45)
  expect(current()).toBe('d')
  expect(asked.map((body) => body.expectedFile)).toEqual([id('b'), id('d')])
  expect(player().recovering).toBe('')
  const [{ steps = [] }] = playingNow()!
  expect(
    steps.flatMap(({ step, reason }) => (step === 'slow' ? [reason] : [])),
  ).toEqual(['found', 'wrong_length', 'changed'])
})

it.each([
  ['a cut a little shorter', 5000],
  ['one whose length nobody knows', NaN],
])('%s still takes the place of the slow one', async (_, seconds) => {
  const { runs, lasts, file: current } = await playing()
  lasts.b = seconds
  await runs(16)
  expect(current()).toBe('b')
})

it('why a file did not take the place of the slow one is in the report', async () => {
  const { player, runs, rates, beside } = await playing()
  rates.b = 0
  await runs(12)
  expect(beside()).toBe('b')
  await act(async () => player().replacement!.check())
  await pass()
  const [{ steps = [] }] = playingNow()!
  expect(
    steps.flatMap(({ step, reason }) => (step === 'slow' ? [reason] : [])),
  ).toEqual(['found', 'unplayable'])
})

it('goes back up only when no other film in her language is left', async () => {
  files = [
    ...'abdf'.split('').map((letter, n) => file(n + 1, letter, 1080)),
    file(5, 'c', 720),
    file(6, 'e', 720, ['de']),
    file(7, 'g', 1080),
  ]
  const { player, runs, rates, file: current } = await playing(0.8, 12)
  for (const letter of 'bdf') rates[letter] = 0.2
  await runs(60)
  expect(current()).toBe('c')
  await act(async () => void player().play(5, true))
  await pass()
  // `g` was never tried, and it is in her language.
  expect(current()).toBe('g')
})

it('a slow file of the quality she asks for has its turn again', async () => {
  files = [file(1, 'a', 1080), file(3, 'c', 720)]
  const { player, runs, file: current, beside } = await playing()
  await runs(16)
  expect(current()).toBe('c')
  await act(async () => void player().chooseQuality(1080))
  await pass()
  expect(beside()).toBe('a')
  await runs(3)
  expect(current()).toBe('a')
})

// Where this rule meets the one of a file that its provider is slow to open, or
// still prepares (#4669).
const expected = () => asked.flatMap(({ expectedFile = '' }) => expectedFile[0])
const slowAtTheDebrid = (letter: string) => ({
  error: 'no_source',
  failures: { [id(letter)]: 'file_stalled' },
})

it.each([
  ['its provider was slow with', () => slowAtTheDebrid('b')],
  ['is still being prepared', () => ({ error: 'preparing' })],
])(
  'a file that %s gives the turn to the next one, and was not refused',
  async (_, answer) => {
    files.splice(2, 0, file(4, 'd', 1080))
    refused.b = answer()
    const { player, runs, file: current } = await playing(0.5, 30)
    await runs(45)
    expect(current()).toBe('d')
    expect(expected()).toEqual(['b', 'd'])
    expect(player().copies.spent).toEqual([])
    // By itself the play does not go back to it, nor to the slow one.
    await act(async () => void player().play(4, true))
    await pass()
    expect(asked.at(-1)!.failedFiles).toEqual(
      expect.arrayContaining([id('a'), id('b'), id('d')]),
    )
  },
)

it('a file that shows no picture in its time was not refused either', async () => {
  files.splice(2, 0, file(4, 'd', 1080))
  const { player, runs, rates, file: current } = await playing(0.5, 60)
  rates.b = 0
  await runs(120)
  expect(current()).toBe('d')
  expect(expected()).toEqual(['b', 'd'])
  expect(player().copies.spent).toEqual([])
})

it('nothing is downloaded beside a slow film', async () => {
  files[1] = { ...file(2, 'b', 1080), toFetch: true }
  const { runs, file: current } = await playing()
  await runs(16)
  expect(current()).toBe('c')
  expect(expected()).toEqual(['c'])
})

it('"Tentar de novo" goes back to a slow file when no other is left', async () => {
  files = [file(1, 'a', 1080), file(2, 'b', 1080)]
  const { player, runs, file: current } = await playing()
  await runs(16)
  expect(current()).toBe('b')
  await act(async () => void player().play(2, true))
  await pass()
  expect(player().failure?.mediaFailed).toBe(true)
  asked = []
  await act(async () => void player().play(0))
  await pass()
  expect(asked[0]!.failedFiles).toContain(id('a'))
  expect(current()).toBe('a')
})

it('the quality it went down from is still one that she may pick', async () => {
  const { player, runs, rates, file: current } = await playing(0.5, 40)
  rates.b = 0.4
  await runs(75)
  expect(current()).toBe('c')
  expect(player().copies.spent).toEqual([])
  expect(player().copies.shown).toEqual(expect.arrayContaining([1080, 720]))
})

it('the speed of the network goes with the next search, and the report says both (#5448)', async () => {
  files = files.map((each) => ({ ...each, size: 5.4e9, fits: false }))
  const { player, runs, reel } = await playing(3)
  Object.defineProperty(reel().video, 'currentSrc', {
    get: () => player().source!.url,
  })
  await runs(12)
  const steps = () =>
    (playingNow()?.[0].steps ?? []).filter(({ step }) => step === 'network')
  expect(steps()).toEqual([])
  cleanup()
  // The link it kept would play with no search.
  localStorage.removeItem('finder:links')
  await playing()
  // One second of the film has 1 MB.
  expect(sent.at(-1)).toMatchObject({ networkSpeed: 3_000_000 })
  expect(steps()).toMatchObject([
    { reason: 'too_heavy', speed: 3_000_000, route: 'debrid' },
  ])
})

it('a file left for being slow says what the network brings (#5448)', async () => {
  files = files.map((each) => ({ ...each, size: 5.4e9 }))
  const { player, runs, reel, file: current } = await playing(0.5, 10)
  const { video } = reel()
  const { url } = player().source!
  Object.defineProperty(video, 'currentSrc', { get: () => url })
  await runs(15)
  expect(current()).toBe('b')
  // Half a second of the film, of 1 MB each, came in each one.
  expect(new NetworkSpeeds(localStorage).usual('unknown')).toBe(500_000)
})

it('the search for another file waits for the measure to be whole (#5560)', async () => {
  files = files.map((each) => ({ ...each, size: 5.4e9 }))
  const { player, runs, reel, file: current } = await playing(0, 12)
  const { video } = reel()
  const { url } = player().source!
  Object.defineProperty(video, 'currentSrc', { get: () => url })
  // The host took a second to send the first bytes.
  await runs(1)
  reel().rate = 0.5
  await runs(17)
  expect(current()).toBe('b')
  expect(new NetworkSpeeds(localStorage).usual('unknown')).toBe(500_000)
})

it.each([false, true])(
  'a preview that lost the playing voice cannot take over (film failed: %s)',
  async (failed) => {
    originals = ['pt-BR']
    const { player, runs, preview, breaks, file: current } = await playing()
    await runs(12)
    const video = preview()!.video
    const audioTracks = Object.assign(new EventTarget(), {
      0: { language: 'en', enabled: true },
      length: 1,
    })
    Object.assign(video, { audioTracks })
    if (failed) {
      breaks()
      await act(async () => void player().play(1, true))
    }
    await runs(3)
    expect(current()).not.toBe('b')
  },
)

it('an advertised voice alone cannot take over from the film', async () => {
  files[1]!.audioEvidence = 'advertised'
  const { runs, file: current } = await playing()
  await runs(15)
  expect(current()).toBe('a')
})

it('an episode cannot move to a different timeline after the first frame', async () => {
  const {
    runs,
    preview,
    file: current,
    reel,
  } = await playing(0.5, 20, false, {
    episodeId: 'tt2',
    season: 1,
    episode: 2,
    code: 'T1E2',
  })
  await runs(12)
  preview()!.lasts = 1800
  await runs(3)
  expect(current()).toBe('a')
  expect(reel().at).toBe(55)
})

it('a preview that has skipped ahead never replaces the current scene', async () => {
  const { runs, preview, file: current } = await playing()
  await runs(12)
  const next = preview()!
  next.from = next.at = 120
  next.end = 140
  await runs(3)
  expect(current()).toBe('a')
})

it('a selected original can take over after a silent inspection', async () => {
  originals = ['pt-BR']
  files[1]!.audioEvidence = 'advertised'
  const { runs, preview, file: current, reel } = await playing()
  await runs(12)
  const next = preview()!
  expect(next.heard).toBe(0)
  const audioTracks = Object.assign(new EventTarget(), {
    0: { language: 'pt-BR', enabled: true },
    length: 1,
  })
  Object.assign(next.video, { audioTracks })
  await runs(4)
  expect(current()).toBe('b')
  expect(reel().at).toBe(56)
  expect(next.heard).toBeGreaterThan(0)
})

it('a failed alternative yields the link until the film has headroom again', async () => {
  let ahead: FilmAhead
  let bytes = 0
  const attempts: AbortSignal[] = []
  const first = Promise.withResolvers<HTMLVideoElement>()
  const video = document.createElement('video')
  const change = new SlowChange<number, HTMLVideoElement>(
    {
      next: () => attempts.length,
      open: (_, signal, placed) => {
        attempts.push(signal)
        ahead = new FilmAhead(
          video,
          () => video.currentTime,
          () => 30,
          signal,
        )
        placed(video)
        return attempts.length === 1 ? first.promise : Promise.resolve(video)
      },
      failed: () => true,
      refused: () => undefined,
      won: () => expect.fail('no picture yet'),
      over: () => expect.fail('still within the search budget'),
    },
    1,
    0,
  )
  // One KiB buys half a second of film. The link starts at two KiB/s.
  let at = 0
  let held = 6000
  const tick = (capacity = 2048) => {
    change.look(at, { at, held, speed: 1 }, false)
    const signal = attempts.at(-1)!
    const used = !signal.aborted && !ahead.turn(signal) ? 1024 : 0
    bytes += used
    held += (capacity - used) / 2
    const played = Math.min(held, 1000)
    at += played
    held -= played
  }
  for (let second = 0; second < 6; second++) tick()
  expect(bytes).toBe(3072)
  expect(video.currentTime).toBe(0)
  first.reject(new Error('offline'))
  await Promise.resolve()
  expect(attempts[0]?.aborted).toBe(true)
  tick()
  expect(attempts).toHaveLength(1)
  tick(4096)
  expect(attempts).toHaveLength(1)
  tick(4096)
  expect(at).toBe(9000)
  expect(attempts).toHaveLength(2)
  expect(bytes).toBe(4096)
  change.cancel()
  tick()
  expect(attempts.every((signal) => signal.aborted)).toBe(true)
  expect(bytes).toBe(4096)
})

it.each([120, 3480])(
  'rechecks a prepared %i s episode when the open foreground fails',
  async (seconds) => {
    const ready = new Reel(1)
    ready.end = 40
    const { video } = ready
    let closed = false
    const stop = readBy(video, {
      playlistDuration: () => (closed ? seconds : undefined),
      rests: () => false,
      hold: () => {},
    })
    const change = new SlowChange<number, HTMLVideoElement>(
      {
        runtime: 58,
        next: () => 1,
        open: async (_, _signal, placed) => {
          placed(video)
          return video
        },
        failed: () => false,
        refused: () => undefined,
        won: () => expect.fail('no headroom yet'),
        over: () => expect.fail('still preparing'),
      },
      1,
      0,
    )
    change.look(0, { at: 30000, held: 6000, speed: 1 }, false)
    await Promise.resolve()
    closed = true
    expect(change.lose(30000).opened).toBe(seconds === 120 ? undefined : video)
    stop()
  },
)

it('the prepared picture can read again when the foreground fails', async () => {
  const ready = new Reel(1)
  ready.end = 5
  const { video } = ready
  let held = false
  readBy(video, {
    rests: () => false,
    hold: (on) => {
      held = on
    },
  })
  const change = new SlowChange<number, HTMLVideoElement>(
    {
      next: () => 1,
      open: (_, _signal, placed) => {
        placed(video)
        return Promise.resolve(video)
      },
      failed: () => false,
      refused: () => undefined,
      won: () => expect.fail('no headroom yet'),
      over: () => expect.fail('the trial is still viable'),
    },
    1,
    0,
  )
  change.look(0, { at: 0, held: 6000, speed: 1 }, false)
  await Promise.resolve()
  change.look(3000, { at: 3000, held: 4000, speed: 1 }, false)
  expect(held).toBe(true)
  expect(change.lose(3000).opened).toBe(video)
  expect(held).toBe(false)
})

it('a held trial expires and stays closed for the rest of a 600 s play', async () => {
  let now = 0
  const starts: number[] = []
  const stops: number[] = []
  const ended: number[] = []
  const change = new SlowChange<number, HTMLVideoElement>(
    {
      next: () => starts.length,
      open: (_, signal, placed) => {
        starts.push(now)
        signal.addEventListener('abort', () => stops.push(now))
        const video = document.createElement('video')
        placed(video)
        return Promise.resolve(video)
      },
      failed: () => true,
      refused: () => undefined,
      won: () => expect.fail('the alternative never fills'),
      over: () => ended.push(now),
    },
    1,
    0,
  )
  for (; now <= 600_000; now += 1000) {
    // The link recovers after both quality budgets have expired.
    const held = now > 120_000 ? 6000 : Math.max(4500, 6000 - now / 2)
    change.look(now, { at: now, held, speed: 1 }, false)
    if (!now) await Promise.resolve()
  }
  expect(starts).toEqual([0])
  expect(stops).toEqual([60_000])
  expect(ended).toEqual([120_000])
})

function sessionTracks(mode: string) {
  const voices = new Map<Reel, { language: string; enabled: boolean }>()
  const captions = new Map<
    Reel,
    { mode: string; cues: { startTime: number }[] }
  >()
  const audible = new Set<Reel>()
  let peakAudio = 0
  // The server alignment replay in sync.test.ts verifies these edition timings.
  const anchors = [60.501, 268.482, 553.073]
  const cueErrors: number[] = []
  function prepare(reel: Reel, letter: string) {
    const voice = { language: 'en', enabled: true }
    voices.set(reel, voice)
    Object.assign(reel.video, {
      audioTracks: Object.assign(new EventTarget(), { 0: voice, length: 1 }),
    })
    reel.video.pause = () => {
      audible.delete(reel)
    }
    reel.video.play = async () => {
      if (!reel.video.muted) audible.add(reel)
      peakAudio = Math.max(peakAudio, audible.size)
    }
    if (mode !== 'no PT-BR' || letter === 'a') {
      const track = {
        kind: 'subtitles',
        language: 'pt-BR',
        mode: 'disabled',
        cues: anchors.map((time) => ({
          startTime: time + (letter === 'a' ? 0 : 4.2),
          endTime: time + 2 + (letter === 'a' ? 0 : 4.2),
        })),
      }
      Object.assign(reel.video.textTracks, { 0: track, length: 1 })
      captions.set(reel, track)
    }
  }
  return {
    prepare,
    voices,
    captions,
    audible,
    peakAudio: () => peakAudio,
    anchors,
    cueErrors,
  }
}

async function startSession(mode: string, control: boolean) {
  originals = ['en']
  files = [
    file(1, 'a', 1080, ['en']),
    file(2, 'b', 1080, ['en']),
    file(3, 'c', 1080, ['en']),
    file(4, 'd', 720, ['en']),
  ]
  if (control) files.splice(1, 2)
  const trace = arrivals.slow.find((row) =>
    row.name.startsWith('one warning through a brief burst'),
  )!
  const tracks = sessionTracks(mode)
  const session = await playing(
    0.5,
    trace.heldMs / 1000,
    false,
    undefined,
    tracks.prepare,
  )

  const schedule = trace.steps.flatMap((step) =>
    Array<number>(step.forMs / 500).fill(step.rate),
  )
  return { session, tracks, schedule }
}

type WindowSession = Awaited<ReturnType<typeof startSession>>

// After the shared 36 s trace, A goes silent for 18 s, then refills.
function arrivalRate(schedule: number[], tick: number) {
  return schedule[tick] ?? (tick < 108 ? 0 : tick < 140 ? 2 : 1)
}

function pace(first: Reel, current: Reel, rate: number) {
  first.rate = rate
  if (current !== first) current.rate = current.end - current.at >= 12 ? 1 : 2
}

function sessionIntent(
  { session, tracks, schedule }: WindowSession,
  first: Reel,
  clock: { expected: number },
) {
  const { player, reel, preview } = session
  let pausedAt: string | undefined
  let cancelled = false,
    failed = false
  let rejected: Reel | undefined

  async function seekAndPause() {
    const late = player().replacement
    const pending = preview()
    await act(async () => {
      first.video.currentTime -= 2
      player().seeking(first.video)
    })
    clock.expected -= 2
    first.paused = true
    await act(async () => player().save(first.video))
    if (late && pending) {
      cancelled = player().replacement === undefined
      await act(async () => late.check(pending.video))
    }
  }

  function contradictVoice() {
    const candidate = preview()
    if (candidate && cancelled && !failed && session.file() === 'a') {
      // The enabled track contradicts confirmed metadata after canplay.
      rejected = candidate
      tracks.voices.get(candidate)!.language = 'pt-BR'
      failed = true
    }
  }

  async function deliver(tick: number) {
    pace(first, reel(), arrivalRate(schedule, tick))
    // The viewer seeks back two seconds, pauses for one, then resumes.
    if (tick === 20) await seekAndPause()
    if (tick === 22) {
      if (!player().resumes()) pausedAt = session.file()
      first.paused = false
      await act(async () => player().started(first.video))
    }
    if (tick > 21) contradictVoice()
  }

  return {
    deliver,
    get rejected() {
      return rejected
    },
    result: () => ({ pausedAt, cancelled, failed }),
  }
}

function originalVoice(voice: { enabled: boolean; language: string }) {
  return voice.enabled && voice.language === 'en'
}

function sessionObserver({ session, tracks }: WindowSession, first: Reel) {
  const { voices, captions, anchors, cueErrors } = tracks
  const { player, runs, reel, preview, progress } = session
  let writers = 0,
    stale = 0
  const attempts: string[] = []
  let seen: Reel | undefined
  function checkSound(
    current: Reel,
    rejected: Reel | undefined,
    pending?: Reel,
  ) {
    if (pending && pending.heard) throw new Error('Preview played')
    if (current === rejected) throw new Error('Dub took over')
    const voice = voices.get(current)!
    if (!originalVoice(voice)) throw new Error('Wrong voice')
  }

  function crossed(current: Reel, start: number) {
    return current.at >= start && current.at - session.played() < start
  }

  function checkCaptions(current: Reel) {
    const caption = captions.get(current)
    if (caption?.mode !== 'showing') return
    const offset = current === first ? 1.2 : 4.2
    anchors.forEach((time, i) => {
      const cue = caption.cues[i]
      if (cue && crossed(current, cue.startTime))
        cueErrors.push(Math.abs(current.at - time - offset))
    })
  }

  async function observe(intent: ReturnType<typeof sessionIntent>) {
    progress.mockClear()
    await runs(0.5)
    const current = reel()
    if (current !== first) await act(async () => player().track(first.video))
    const reports = progress.mock.calls.map(([video]) => video)
    writers = Math.max(writers, reports.length)
    stale += reports.filter((video) => video !== current.video).length
    const pending = preview()
    if (pending && pending !== seen) {
      attempts.push(session.beside()!)
      seen = pending
    }
    checkSound(current, intent.rejected, pending)
    checkCaptions(current)
  }

  return { observe, result: () => ({ attempts, writers, stale }) }
}

async function measureSession(window: WindowSession) {
  const { session } = window
  const { player, reel, preview } = session
  await act(async () => void player().chooseQuality(1080))
  const first = reel()
  act(() => player().subtitleDelay.shift(1, 1200))
  const clock = { expected: 40 }
  const intent = sessionIntent(window, first, clock)
  const observer = sessionObserver(window, first)
  let waits = 0,
    waiting = 0,
    stalled = false,
    drift = 0,
    peak = 0,
    pauseProgress = 0
  function measure() {
    const current = reel()
    const pending = preview()
    if (first.paused) {
      pauseProgress += session.played()
      return
    }
    const gap = 0.5 - session.played()
    if (gap && !stalled) waits++
    stalled = gap > 0
    waiting += gap
    clock.expected += 0.5 - gap
    drift = Math.max(drift, Math.abs(current.at - clock.expected))
    peak = Math.max(
      peak,
      current.end - current.at + (pending ? pending.end - pending.at : 0),
    )
  }

  for (let tick = 0; tick < 1200; tick++) {
    await intent.deliver(tick)
    await observer.observe(intent)
    measure()
  }
  return {
    ...intent.result(),
    ...observer.result(),
    pauseProgress,
    waits,
    waiting,
    peak,
    drift,
  }
}

it.each(['control', 'PT-BR', 'no PT-BR'])(
  '600 s session with %s',
  async (mode) => {
    const control = mode === 'control'
    const sample = await startSession(mode, control)
    const { session, tracks } = sample
    const { captions, audible, peakAudio, cueErrors } = tracks
    const { reel, player } = session
    const {
      attempts,
      pausedAt,
      pauseProgress,
      cancelled,
      failed,
      waits,
      waiting,
      peak,
      writers,
      stale,
      drift,
    } = await measureSession(sample)
    expect(attempts).toEqual(control ? [] : ['b', 'b', 'c'])
    expect(pausedAt).toBe('a')
    expect(pauseProgress).toBe(0)
    expect(cancelled).toBe(!control)
    expect(failed).toBe(!control)
    expect(waits).toBe(1)
    expect(waiting).toBe(control ? 7.75 : 3.25)
    // Synthetic constant bitrate of 1 MiB per second of film. Only buffered
    // time ahead is represented by Reel, never process or decoder memory.
    expect(session.speculative() * 1024 ** 2).toBe(control ? 0 : 13631488)
    expect(peak).toBe(control ? 16 : 14.25)
    expect(cueErrors).toHaveLength(mode === 'no PT-BR' ? 1 : 3)
    expect(Math.max(...cueErrors)).toBeLessThanOrEqual(0.5)
    expect(captions.get(reel())?.mode).toBe(
      mode === 'no PT-BR' ? undefined : 'showing',
    )
    expect(peakAudio()).toBe(1)
    expect(audible.has(reel())).toBe(true)
    expect(session.file()).toBe(control ? 'a' : 'c')
    expect(player().pickedQuality).toBe(1080)
    expect(writers).toBe(1)
    expect(stale).toBe(0)
    expect(drift).toBe(0)
    expect(waiting < 6).toBe(!control)
  },
)

it('reports a refused receipt once without the receipt or another outcome', async () => {
  const reports: unknown[] = []
  const stop = receiveFailures({
    leaves: async () => true,
    send: (failure) => void reports.push(failure),
  })
  const fetcher = fetch
  let attempts = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (
      url.endsWith('desfecho') &&
      typeof init?.body === 'string' &&
      init.body.includes('deliveryAttempt')
    ) {
      attempts++
      return new Response(null, { status: 503 })
    }
    return fetcher(url, init)
  })
  try {
    const { runs, file } = await playing()
    await runs(15)
    expect(file()).toBe('b')
    expect(attempts).toBe(1)
    expect(reports).toContainEqual({ operation: 'action', code: 'refused_503' })
  } finally {
    stop()
  }
})

it('sends a sustained reader rate once for the actual converter attempt', async () => {
  const { player, reel, runs } = await playing(2)
  const { video } = reel()
  const close = readBy(video, { rests: () => false, hold: () => {} })
  player()
    .fileStart()
    .note({ step: 'conversion', reason: 'started', format: 'server' })
  const reader = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < 12; i++) controller.enqueue(new Uint8Array(355000))
      controller.close()
    },
  }).getReader()
  const route = {}
  let now = performance.now()
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
  for (let i = 0; i < 12; i++) {
    const read = readFilm(video, route, reader)
    now += 500
    await read
    await runs(0.5)
  }
  await runs(1)
  clock.mockRestore()
  close()
  expect(told.filter((body) => body.deliveryAttempt)).toMatchObject([
    {
      deliveryAttempt: 'a'.repeat(32),
      deliveryPath: 'conversion',
      deliveryResult: 'measured',
      deliveryRate: 710000,
    },
  ])
})
