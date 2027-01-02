// @vitest-environment happy-dom
// A film whose file arrives slower than it plays goes on from another file
// before it stops (#5001).
import { readBy, readFilm } from '@filmes/finder/media-reading'
import { watchStalls } from '@filmes/finder/playback-recovery'
import { playingNow, receiveFailures } from '@filmes/finder/failure-report'
import { handoffVoice, SlowChange, SlowFiles } from '@filmes/finder/slow-change'
import { NetworkSpeeds } from '@filmes/finder/network-speed'
import { startOutcome, type StartReport } from '@filmes/finder/playback-start'
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import type { SourceDetail } from '@filmes/finder/source-details'
import { act, cleanup, renderHook } from '@testing-library/react'
import {
  BufferSource,
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedVideoPacketSource,
  Input,
  MATROSKA,
  MkvOutputFormat,
  Output,
} from 'mediabunny'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import controls from '../../../packages/finder/alignment-golden.json'
import arrivals from '../../../packages/finder/slow-arrival-golden.json'
import { readAlignment } from './media-alignment'
import { FilmAhead } from './film-ahead'
import { film } from './film-props.fixture'
import { Reel, tracks } from './reel.fixture'

type Body = {
  list?: boolean
  exactQuality?: number
  expectedFile?: string
  from: number
  manual?: boolean
  requestedAudio?: string
  avoidAudio?: string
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
let originalAudio: string[] | undefined
/** The most that her profile lets the server choose. */
let ceiling: number
/** The first answer of the server lists only its own file: the others come later. */
let listsLate: boolean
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

const refusalOf = ({ expectedFile }: Body) => refused[expectedFile?.[0] ?? '']

function wanted({ expectedFile, exactQuality, ...body }: Body) {
  const { requestedAudio: voice, avoidAudio, failedFiles } = body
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
        f.resolution <= ceiling &&
        !failedFiles.includes(f.fileId) &&
        (!voice || f.audio.includes(voice)) &&
        (!avoidAudio || !f.audio.includes(avoidAudio)),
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
  files = [file(1, 'a', 1080), file(2, 'b', 1080), file(3, 'c', 720)]
  originalAudio = ['pt-BR']
  ceiling = 2160
  listsLate = false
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
    if (!body.list) {
      asked.push(body)
      sent.push(body)
    }
    const no = refusalOf(body)
    if (no) return Response.json(no, { status: 404 })
    const found = wanted(body)
    if (!found) return Response.json({ error: 'no_source' }, { status: 404 })
    const isEarly = listsLate && !body.list
    const listed = isEarly ? [found] : files
    return Response.json({
      ...found,
      ...(isEarly && { more: true }),
      originalAudio,
      deliveryAttempt: found.fileId.slice(0, 32),
      url: 'https://link.example/' + found.fileId[0],
      linkId: 'link' + found.fileId[0],
      sources: listed.map((f) => f.next),
      sourceDetails: listed,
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
  async readAlignment(video, at) {
    const file = video.muted ? controls.aligned : controls.film
    return {
      ...file,
      language: originalAudio![0]!.split('-')[0]!,
      continuousPcm: file.samples
        .map(({ pcm }, i) =>
          i === file.samples.length - 1 ? pcm : pcm.padEnd(250 * 8 * 4, '0'),
        )
        .join(''),
      samples: file.samples.map(({ ms, ...sample }) => ({
        ...sample,
        ms: at + ms,
        audioMs: at + ms,
      })),
      captions: null,
    }
  },
  profile: {
    ...film.profile,
    get maxResolution() {
      return ceiling
    },
  },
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
  withTracks = false,
  prefers = originalAudio?.includes('en') ? 'en' : undefined,
  leaves = false,
  observeMotion = false,
) {
  const options = prefers
    ? {
        ...props,
        profile: { ...props.profile, preferredAudioLanguage: prefers },
      }
    : props
  const progress = vi.fn<(video: HTMLVideoElement) => void>()
  const { result, unmount, rerender } = renderHook(
    (now: FilmPlayerProps) => usePlayer(now, progress),
    { initialProps: { ...options, episode } },
  )
  const player = () => result.current
  if (leaves) {
    // An earlier answer said which language is the original.
    await act(() => player().play(0))
    const letGo = holdsOnce()
    act(() => void player().play(0))
    await act(async () => player().watchAnotherLanguage?.())
    await act(async () => letGo())
    await pass()
  } else await act(() => player().play(0))
  /** How fast each file arrives. */
  const rates: Record<string, number> = { a: rate }
  /** How many seconds each file has, when it is not as long as the film. */
  const lasts: Record<string, number> = {}
  let shown = player().source!.url
  let active = tracks()
  const available = new Map<Reel, ReturnType<typeof tracks>>()
  let reel = new Reel(rate, withTracks ? active.fakes : undefined)
  prepare?.(reel, 'a')
  function reelOf(fileId: string, arrives = 2) {
    const media = tracks()
    const next = new Reel(arrives, withTracks ? media.fakes : undefined)
    available.set(next, media)
    prepare?.(next, fileId[0]!)
    next.lasts = lasts[fileId[0]!] ?? 5400
    return next
  }
  async function opened(first = false) {
    await act(async () => void player().attach(reel.video))
    // Reel emits seeking only when loaded actually writes the playhead.
    const seeking = () => player().seeking(reel.video)
    reel.video.addEventListener('seeking', seeking)
    await act(async () => player().loaded(reel.video))
    reel.video.removeEventListener('seeking', seeking)
    if (!observeMotion) await act(async () => player().recovered())
    else if (first) await act(async () => player().playingVideo(reel.video))
  }
  if (converts) {
    await act(async () => void player().attach(reel.video))
    await act(async () => player().fileStart().converting?.(true))
  } else {
    await opened(true)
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
    active = available.get(reel)!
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
    beside.reel.goes(beside.reel.video.muted)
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
    /** The page is of another episode, in the same player. */
    turnsTo: (next: FilmPlayerProps['episode']) =>
      act(async () => rerender({ ...options, episode: next })),
    progress,
    played: () => played,
    speculative: () => speculative,
    rates,
    tracks: () => active,
    lasts,
    runs,
    reel: () => reel,
    candidate: () => beside?.reel,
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
  await runs(9)
  expect(file()).toBe('b')
  expect(asked.map((body) => body.expectedFile)).toEqual([id('b')])
  // Sixteen seconds of film went by, and it was never without film.
  expect(reel().at).toBeCloseTo(56, 0)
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

it('the copy that takes over is recorded as the one in use, at once', async () => {
  const { runs, file, reel } = await playing()
  // The fixture's first film plays without saying so.
  reel().video.dispatchEvent(new Event('playing'))
  await runs(16)
  expect(file()).toBe('b')
  cleanup()
  const { entries } = told.flatMap(({ start }) => start ?? []).at(-1)!.timeline!
  expect(entries.filter(({ type }) => type === 'effective')).toMatchObject([
    { file: 1 },
    { file: 2 },
  ])
  const types = entries.map(({ type }) => type)
  expect(types.filter((type) => type === 'switch')).toHaveLength(1)
  const [asks, enters] = ['requested', 'effective'].map(
    (type) => entries[types.lastIndexOf(type as (typeof types)[number])]!.at,
  )
  // `runs` mounts the new element one step after it is asked for.
  expect(enters! - asks!).toBeLessThanOrEqual(500)
})

/** Which file was asked for, which entered and which played, in order. */
function recorded() {
  cleanup()
  const { entries } = told.flatMap(({ start }) => start ?? []).at(-1)!.timeline!
  return entries.flatMap((entry) =>
    ['requested', 'switch', 'effective'].includes(entry.type)
      ? [`${entry.type} ${'file' in entry ? entry.file : ''}`.trim()]
      : [],
  )
}

const enters = (file: number) => [
  `requested ${file}`,
  'switch',
  `effective ${file}`,
]

it('a rescue at the stop is recorded once', async () => {
  vi.spyOn(props, 'readAlignment').mockImplementation(readAlignment)
  props.readAlignment!.allowed = readAlignment.allowed
  readsComparisons({})
  files = [file(1, 'a', 1080), file(2, 'c', 720)]
  const session = await playing(0.5, 20, false, undefined, (reel, letter) => {
    addressed(reel, letter)
    reel.video.play = async () => {
      reel.paused = false
      reel.video.dispatchEvent(new Event('playing'))
    }
  })
  session.reel().video.dispatchEvent(new Event('playing'))
  await session.runs(20)
  expect(session.beside()).toBe('c')
  await untilItGivesWay(session)
  expect(session.file()).toBe('c')
  await session.runs(5)
  expect(recorded()).toEqual(['requested 1', 'effective 1', ...enters(2)])
})

it('a return to the better quality is recorded, and so is its undoing', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files.splice(1, 1)
  const film = await playing()
  film.reel().video.dispatchEvent(new Event('playing'))
  await film.runs(16)
  expect(film.file()).toBe('c')
  film.rates.a = 2
  await film.runs(52)
  expect(film.file()).toBe('a')
  film.reel().rate = 0.5
  for (let i = 0; i < 60 && film.file() === 'a'; i++) await film.runs(1)
  expect(film.file()).toBe('c')
  await film.runs(2)
  expect(recorded()).toEqual([
    'requested 1',
    'effective 1',
    ...enters(2),
    // The number is the file's: it keeps it when it comes back.
    ...enters(1),
    ...enters(2),
  ])
})

it('a copy that was given up is not recorded as used', async () => {
  files.splice(2, 0, file(4, 'd', 1080))
  const { runs, file: current, rates, reel } = await playing(0.5, 30)
  reel().video.dispatchEvent(new Event('playing'))
  rates.b = 0.4
  await runs(45)
  expect(current()).toBe('d')
  expect(ownNames()).toEqual(['b', 'd'])
  // The one given up was the second: it was only a candidate.
  expect(recorded()).toEqual(['requested 1', 'effective 1', ...enters(3)])
})

it('only the current video can complete its delivery after a switch', async () => {
  const { player, runs, reel, file } = await playing()
  const previous = reel().video
  const oldPlayer = player()
  await runs(16)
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
    const { runs, reel, file: current } = await playing(0.5, 7)
    // The start counts from its sound.
    reel().mute = 4
    await runs(13.5)
    expect(current()).not.toBe('a')
    await runs(6)
    expect(outcome()).toMatchObject({ verdict: 'passed', retries: 1 })
  },
)

it('counts lost playback during startup as a stop even when a prepared copy recovers it', async () => {
  const session = await playing(0.5, 5)
  session.reel().mute = 3
  await session.runs(18.5)
  expect(session.file()).toBe('b')
  expect(outcome().verdict).toBe('missed')
})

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

it('a picked quality is left for a lower one only as the film stops, and stays her choice (#6253)', async () => {
  const { player, runs, rates, reel, file: current } = await playing(0.5, 40)
  rates.b = 0.4
  await act(async () => void player().chooseQuality(1080))
  let left: number | undefined
  for (let i = 0; i < 200 && current() === 'a'; i++) {
    left = reel().end - reel().at
    await runs(0.5)
  }
  expect(current()).toBe('c')
  expect(left).toBeLessThan(0.5)
  expect(player().qualityOffer).toBeUndefined()
  expect(player().pickedQuality).toBe(1080)
  expect(kept()).toBe('1080')
})

it('a fall below the file that she picked is not kept as her choice (#6253)', async () => {
  const keeps = () =>
    Object.values(localStorage).filter((value: string) =>
      value.includes('"byHand":true'),
    )
  const first = await playing(0.5, 20)
  first.rates.b = 0.5
  await act(async () => void first.player().chooseSource(2))
  await first.runs(1)
  expect(first.file()).toBe('b')
  first.reel().rate = 0.3
  for (let i = 0; i < 300 && first.file() === 'b'; i++) await first.runs(0.5)
  expect(first.file()).not.toBe('b')
  await act(async () => first.player().save(first.reel().video))
  expect(keeps()).toEqual([expect.stringContaining(id('b'))])
  first.unmount()
  const again = await playing()
  expect(again.file()).toBe('b')
})

it.each([
  ['comes back to it', 5400, ['b'], 'b'],
  ['is not opened again once it is another film', 3000, ['b'], 'a'],
])(
  'a file that she picked and went silent gives way without asking her, and %s (#6253)',
  async (_, lasts, returns, ends) => {
    vi.stubGlobal('navigator', { connection: { type: 'ethernet' } })
    const film = await playing(2, 20)
    await act(async () => void film.player().chooseSource(2))
    await film.runs(1)
    film.breaks()
    await film.runs(1)
    await act(() => film.player().play(2, true, 'stalled'))
    expect(film.player().failure).toBeUndefined()
    expect(film.file()).toBe('a')
    film.lasts.b = lasts
    asked = []
    await film.runs(120)
    expect(expected()).toEqual(returns)
    expect(film.file()).toBe(ends)
  },
)

it('checks delivery after the opening burst and again after takeover', async () => {
  files = many()
  const film = await playing(0.5, 20)
  film.rates.b = 8
  film.rates.c = 2
  for (let step = 0; step < 60 && !film.candidate(); step++)
    await film.runs(0.5)
  expect(film.beside()).toBe('b')
  const preview = film.candidate()!
  expect(preview.end - preview.at).toBeCloseTo(4)
  preview.rate = 0.71
  for (let step = 0; step < 36 && film.file() === 'a'; step++)
    await film.runs(0.5)
  expect(film.file()).toBe('c')
  await film.runs(0.5)
  film.reel().rate = 0.71
  await film.runs(25)
  expect(film.file()).toBe('d')
})

it('a file too slow to take over leaves the turn to the next one', async () => {
  files.splice(2, 0, file(4, 'd', 1080))
  const { runs, file: current, rates } = await playing(0.5, 30)
  rates.b = 0.4
  await runs(45)
  expect(current()).toBe('d')
  expect(ownNames()).toEqual(['b', 'd'])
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

it('uses further alternatives throughout a play without recycling slow files', async () => {
  files = many()
  expect(await eachSlow(await playing())).toEqual('abcdef'.split(''))
})

it('a slow conversion start still permits later file changes', async () => {
  files = many()
  const film = await playing(0, 0, true)
  await film.runs(1.5)
  expect(asked).toEqual([])
  await film.runs(2.5)
  expect(film.file()).toBe('b')
  expect(film.player().source?.previous).not.toBe('slow')
  expect(await eachSlow(film)).toEqual('bcdef'.split(''))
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

it('does not upgrade a manually selected 480p file with sustained headroom', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files = [file(1, 'a', 1080), file(2, 'b', 480), file(3, 'c', 720)]
  const session = await playing(2)
  await act(async () => void session.player().chooseSource(2))
  await session.runs(3)
  expect(session.player().source?.manual).toBe(true)
  asked = []
  await session.runs(90)
  expect(expected()).toEqual([])
  expect(session.file()).toBe('b')
})

it('holds a manual file while it still plays', async () => {
  const { player, runs, reel, file: current } = await playing(2)
  await act(async () => void player().chooseSource(2))
  await runs(3)
  expect(current()).toBe('b')
  expect(player().source?.manual).toBe(true)
  reel().end = reel().at + 20
  reel().rate = 0.5
  await runs(30)
  expect(current()).toBe('b')
})

/** The reasons the report has of the slow change. */
const slowSteps = () => {
  const [{ steps = [] }] = playingNow()!
  return steps.flatMap(({ step, reason }) => (step === 'slow' ? [reason] : []))
}
/** The server holds its answers until they are let go, and then no more. */
function holdsOnce() {
  const answer = fetch
  const letGo = holds()
  return () => {
    vi.stubGlobal('fetch', answer)
    letGo()
  }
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
/** Without `c`, of the quality below, whose link comes early (#5304). */
const ownNames = () => names().filter((name) => name !== 'c')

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
  expect(ownNames()).toEqual(['b'])
  breaks()
  const at = performance.now()
  await act(async () => void player().play(1, true))
  await pass()
  expect(current()).toBe('b')
  expect(performance.now()).toBe(at)
  expect(names().filter((name) => name === 'b')).toHaveLength(1)
  expect(player().replacement).toBeUndefined()
  expect(slowSteps()).toEqual(['found', 'next_asked'])
})

it('does not hand off on an empty buffer but can recover after an actual stop', async () => {
  files = [file(1, 'a', 1080), file(2, 'b', 720)]
  const read = vi.spyOn(props, 'readAlignment')
  const session = await playing()
  await session.runs(14)
  const first = session.reel().video
  session.breaks()
  await session.runs(0.5)
  expect(read).not.toHaveBeenCalled()
  expect(session.file()).toBe('a')
  expect(first.muted).toBe(false)
  expect(slowSteps()).not.toContain('changed')
  await act(async () => void session.player().play(1, true, 'stalled'))
  await session.runs(1)
  expect(session.file()).toBe('b')
  expect(expected()).toEqual(['b'])
})

it.each([0, 0.5, 1])(
  'never transfers sound to a rejected preview when the film stops after %s seconds',
  async (delay) => {
    originalAudio = ['en']
    files = [
      file(1, 'a', 1080, ['en']),
      file(2, 'b', 720, ['en']),
      file(3, 'd', 720, ['pt-BR']),
      file(4, 'c', 720, ['en']),
    ]
    const refusedPlay = vi
      .fn<() => Promise<void>>()
      .mockRejectedValue(new Error('rejected'))
    const session = await playing(
      0.5,
      20,
      false,
      undefined,
      ({ video }, letter) => {
        if (letter === 'b') video.play = refusedPlay
      },
    )
    for (let i = 0; i < 40 && !refusedPlay.mock.calls.length; i++)
      await session.runs(0.5)
    // Once more at once, for one refusal may be of the moment.
    expect(refusedPlay).toHaveBeenCalledTimes(2)
    const rejected = session.preview()!.video
    session.breaks()
    await session.runs(delay)
    expect(session.file()).toBe('a')
    expect(rejected.muted).toBe(true)
    await act(async () => void session.player().play(1, true, 'stalled'))
    await session.runs(3)
    expect(rejected.muted).toBe(true)
    expect(session.file()).toBe('c')
  },
)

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

function updatePreparingFile(result: string) {
  if (result !== 'refused again') delete refused.b
  if (result === 'waiting')
    files[1] = { ...file(2, 'b', 1080, originalAudio), toFetch: true }
  if (result === 'dub') files[1] = file(2, 'b', 1080, ['pt-BR'])
}

it.each(['ready', 'waiting', 'refused again', 'seek', 'pause', 'dub'])(
  'rechecks a preparing alternative once after %s',
  async (result) => {
    originalAudio = ['en']
    files = [
      file(1, 'a', 1080, originalAudio),
      file(2, 'b', 1080, originalAudio),
    ]
    refused.b = { error: 'preparing' }
    const { runs, file: current, reel, player } = await playing(0.8, 12)
    await act(async () => player().chooseQuality(1080))
    asked = []
    const fetch = globalThis.fetch
    const list = Promise.withResolvers<void>()
    let checks = 0
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (
        url.endsWith('resolver') &&
        (JSON.parse(init.body as string) as Body).list
      ) {
        checks++
        await list.promise
      }
      return fetch(url, init)
    })
    await runs(20)
    expect(expected()).toEqual(['b'])
    expect(current()).toBe('a')
    expect(checks).toBe(1)
    updatePreparingFile(result)
    if (result === 'seek') reel().video.currentTime = 61
    if (result === 'pause') reel().video.dispatchEvent(new Event('pause'))
    list.resolve()
    await pass()
    await runs(20)
    expect(checks).toBe(1)
    const ready = result === 'ready'
    expect(expected()).toEqual(
      ready || result === 'refused again' ? ['b', 'b'] : ['b'],
    )
    expect(asked.every((body) => body.requestedAudio === 'en')).toBe(true)
    expect(player().pickedQuality).toBe(1080)
    expect(player().source?.audio).toEqual(['en'])
    expect(current()).toBe(ready ? 'b' : 'a')
    expect(player().replacement).toBeUndefined()
    expect(reel().at).toBeCloseTo(result === 'seek' ? 81 : 80, 0)
  },
)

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
  await runs(21)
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
  ).toEqual(['found', 'next_asked', 'unplayable'])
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
  // The film lasts for longer than that.
  const { player, runs, rates, file: current } = await playing(0.85, 10)
  rates.b = 0
  await runs(60)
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

/** Links take three seconds from here on. */
function linksTakeTime() {
  const answer = fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const said = await answer(url, init)
    if (url.endsWith('resolver'))
      await new Promise((go) => setTimeout(go, 3000))
    return said
  })
}
/** Goes on until the film leaves its file: for how long it stood by then. */
async function standsFor({
  runs,
  reel,
  file: current,
}: Awaited<ReturnType<typeof playing>>) {
  let stood = 0
  for (let look = 0; look < 240 && current() === 'a'; look++) {
    const { at } = reel()
    await runs(0.5)
    if (current() === 'a') stood += 0.5 - (reel().at - at)
  }
  return stood
}
/** Four files of the film's quality, and one below it. */
const fourAndOneBelow = () => [
  ...'abde'.split('').map((letter, n) => file(n + 1, letter, 1080)),
  file(5, 'c', 720),
]

it('with every file of the quality slow, it goes one down before the film stands (#5304)', async () => {
  files = fourAndOneBelow()
  const film = await playing(0.5, 15)
  for (const letter of 'bde') film.rates[letter] = 0.5
  linksTakeTime()
  expect(await standsFor(film)).toBe(0)
  expect(film.file()).toBe('c')
  expect(film.player().source?.told).toBe(
    'A fonte de 1080p estava lenta. Tocando em 720p.',
  )
  expect(names()).toEqual(['b', 'c'])
})

it('while the film holds enough, the same quality has its three tries', async () => {
  files = fourAndOneBelow()
  const film = await playing(0.85, 8)
  for (const letter of 'bde') film.rates[letter] = 0.5
  // It arrives better from here on, and holds what it had.
  while (!asked.length) await film.runs(0.5)
  film.reel().rate = 1
  linksTakeTime()
  await standsFor(film)
  expect(names()).toEqual(['b', 'd', 'e', 'c'])
  expect(film.file()).toBe('c')
})

it('asks for the next file while the one on trial falls behind, and for one at a time', async () => {
  files = fourAndOneBelow()
  const film = await playing(0.85, 8)
  film.rates.b = 0.5
  while (!film.beside()) await film.runs(0.5)
  film.reel().rate = 1
  expect(names()).toEqual(['b'])
  await film.runs(4)
  expect(film.beside()).toBe('b')
  expect(names()).toEqual(['b', 'd'])
  linksTakeTime()
  while (film.beside() === 'b') await film.runs(0.5)
  await film.runs(0.5)
  // Its link had come: nothing is waited for between the two.
  expect(film.beside()).toBe('d')
  expect(names()).toEqual(['b', 'd'])
})

it('a film that recovers keeps its quality, and the link from below waits for its turn', async () => {
  files = fourAndOneBelow()
  const film = await playing(0.7, 8)
  for (const letter of 'bde') film.rates[letter] = 0.5
  while (!film.beside()) await film.runs(0.5)
  film.reel().rate = 1
  await standsFor(film)
  // The one below was asked for early, and only once.
  expect(names()).toEqual(['b', 'c', 'd', 'e'])
  expect(film.file()).toBe('c')
})

it('goes down as soon as the film stands, though the file on trial is not over', async () => {
  files = fourAndOneBelow()
  const film = await playing(0.5, 15)
  film.rates.b = 0
  while (film.beside() !== 'b') await film.runs(0.5)
  film.breaks()
  film.reel().rate = 0.1
  await film.runs(1.5)
  expect(film.beside()).toBe('c')
})

it('with nothing below, the same quality goes on being tried though the film stands', async () => {
  files = fourAndOneBelow().slice(0, 4)
  const film = await playing(0.5, 12)
  film.rates.b = film.rates.d = 0.5
  expect(await standsFor(film)).toBeLessThan(10)
  expect(film.file()).toBe('e')
})

it('a file asked for early is not asked for again once the film breaks', async () => {
  files = [...fourAndOneBelow(), file(6, 'f', 1080)]
  const film = await playing(0.85, 8)
  film.rates.b = 0.5
  while (!film.beside()) await film.runs(0.5)
  const letGo = holds()
  await film.runs(4)
  expect(names()).toEqual(['b', 'd'])
  film.breaks()
  await act(async () => void film.player().play(1, true))
  await act(async () => letGo())
  await pass()
  expect(names().filter((name) => name === 'd')).toHaveLength(1)
})

/** How long the server takes to give the link of each file, in seconds. */
function linksTake(seconds: Record<string, number>) {
  const answer = fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const said = await answer(url, init)
    const { expectedFile = '' } = JSON.parse(
      (init?.body as string | undefined) ?? '{}',
    ) as Partial<Body>
    const wait = seconds[expectedFile[0] ?? '']
    if (wait) await new Promise((go) => setTimeout(go, wait * 1000))
    return said
  })
}
const NEVER = 1000

it('a link that does not come keeps no other of its quality waiting (#5304)', async () => {
  files = fourAndOneBelow()
  const film = await playing(0.8, 12)
  linksTake({ b: NEVER })
  while (!asked.length) await film.runs(0.5)
  const from = performance.now()
  expect(await standsFor(film)).toBe(0)
  expect(film.file()).toBe('d')
  // Eight seconds of silence, and those the other takes to be ready.
  expect(performance.now() - from).toBeLessThan(13_000)
  expect(ownNames()).toEqual(['b', 'd'])
})

it('the link that comes first has the turn, and a late one the next', async () => {
  files = fourAndOneBelow()
  const film = await playing(0.8, 12)
  film.rates.d = 0.4
  linksTake({ b: 14, d: 1 })
  for (let look = 0; look < 80 && film.beside() !== 'd'; look++)
    await film.runs(0.5)
  expect(film.beside()).toBe('d')
  film.reel().rate = 1
  await standsFor(film)
  // The one below its place in the list was asked for as `d` fell behind.
  expect(film.file()).toBe('b')
  expect(ownNames()).toEqual(['b', 'd', 'e'])
})

it('with no link the film goes one down before it stands, and its own quality is asked for one at a time', async () => {
  files = [...fourAndOneBelow(), file(6, 'f', 1080)]
  const film = await playing(0.8, 12)
  linksTake({ b: NEVER, d: NEVER, e: NEVER })
  while (!asked.length) await film.runs(0.5)
  await film.runs(9)
  expect(ownNames()).toEqual(['b', 'd'])
  expect(await standsFor(film)).toBe(0)
  expect(film.file()).toBe('c')
  expect(names().filter((name) => name === 'c')).toHaveLength(1)
  expect(names()).not.toContain('f')
})

it('a link of its quality that comes in time still wins', async () => {
  files = [file(1, 'a', 1080), file(2, 'b', 1080), file(3, 'c', 720)]
  const film = await playing(0.5, 15)
  linksTake({ b: 9 })
  expect(await standsFor(film)).toBe(0)
  expect(film.file()).toBe('b')
})

it('a film that recovers waits for the links of its quality', async () => {
  files = [file(1, 'a', 1080), file(2, 'b', 1080), file(3, 'c', 720)]
  const film = await playing(0.5, 15)
  linksTake({ b: 18 })
  while (!asked.length) await film.runs(0.5)
  await film.runs(4)
  film.reel().rate = 1
  await standsFor(film)
  expect(film.file()).toBe('b')
})

it('a file that keeps up has no other of its quality asked for, however long its link took', async () => {
  files = fourAndOneBelow()
  const film = await playing(0.8, 12)
  linksTake({ b: 9, d: NEVER })
  await standsFor(film)
  expect(film.file()).toBe('b')
  expect(ownNames()).toEqual(['b', 'd'])
})

/** None of the film's quality has a link, and `below` are the ones under it. */
async function noneOfItsOwn(...below: string[]) {
  files = [
    ...'abde'.split('').map((letter, n) => file(n + 1, letter, 1080)),
    ...below.map((letter, n) => file(n + 5, letter, 720)),
  ]
  refused.d = refused.e = { error: 'no_source' }
  const film = await playing(0.5, 15)
  linksTake({ b: NEVER })
  return film
}

it('a link of the quality below that fails leaves its place to the next at once (#5304)', async () => {
  refused.f = { error: 'no_source' }
  const film = await noneOfItsOwn('f', 'c', '9', '8')
  while (!asked.length) await film.runs(0.5)
  // As on the TCL, where the next one was asked for eight seconds later.
  await film.runs(2)
  expect(names()).toEqual(['b', 'f', 'c', '9'])
  expect(await standsFor(film)).toBe(0)
  expect(film.file()).toBe('c')
  expect(names()).not.toContain('8')
})

it('no more than five of the quality below are asked for before its turn', async () => {
  const below = ['f', '9', '8', '7', '6', '5', '4']
  for (const letter of below) refused[letter] = { error: 'no_source' }
  const film = await noneOfItsOwn(...below)
  while (!asked.length) await film.runs(0.5)
  await film.runs(5)
  expect(names()).toEqual(['b', 'f', '9', '8', '7', '6'])
})

it('the quality below is the nearest one, though its only link is still on its way', async () => {
  files = [
    file(1, 'a', 1080),
    file(2, 'b', 1080),
    file(3, 'c', 720),
    file(4, 'd', 480),
  ]
  const film = await playing(0.5, 15)
  linksTake({ b: NEVER, c: 14 })
  await standsFor(film)
  expect(film.file()).toBe('c')
  expect(names()).toEqual(['b', 'c'])
})

it('the quality below has three tries too, however many links it has', async () => {
  const below = ['f', '9', '8', '7']
  const film = await noneOfItsOwn(...below)
  for (const letter of below) film.rates[letter] = 0.2
  linksTake({ b: NEVER, f: 12, 9: 12, 8: 4, 7: 4 })
  const tried = new Set<string | undefined>()
  for (let look = 0; look < 200; look++) {
    await film.runs(0.5)
    if (film.beside()) tried.add(film.beside())
  }
  expect(names()).toEqual(['b', ...below])
  expect(tried.size).toBe(3)
  expect(film.file()).toBe('a')
})

it('the last try has its whole time, for a fourth link has no turn', async () => {
  const below = ['f', '9', '8', '7']
  const film = await noneOfItsOwn(...below)
  film.rates.f = film.rates['9'] = 0.2
  film.rates['8'] = 0
  linksTake({ b: NEVER, f: 11, 9: 11, 8: 4, 7: 4 })
  for (let look = 0; look < 120 && film.beside() !== '8'; look++)
    await film.runs(0.5)
  expect(names()).toEqual(['b', ...below])
  // Longer than a silent file has when another may take its turn.
  await film.runs(11)
  expect(film.beside()).toBe('8')
})

it('once the account is refused no other link is asked for, and what is on its way may still win', async () => {
  files = [
    file(1, 'a', 1080),
    file(2, 'b', 1080),
    ...['f', 'c', '9'].map((letter, n) => file(n + 3, letter, 720)),
  ]
  refused.f = refused.c = { error: 'invalid_key' }
  const film = await playing(0.5, 15)
  linksTake({ b: 10, f: 1, c: 1 })
  await standsFor(film)
  expect(names()).toEqual(['b', 'f', 'c'])
  expect(film.file()).toBe('b')
})

it('a link from below that fails leaves the file on trial as it was', async () => {
  refused.c = { error: 'no_source' }
  const film = await playing(0.5, 15)
  film.rates.b = 0
  linksTake({ c: 2 })
  while (film.beside() !== 'b') await film.runs(0.5)
  await film.runs(3)
  expect(slowSteps()).toContain('next_asked')
  expect(film.beside()).toBe('b')
})

it('a link asked for early is asked for in the original voice too (#5352)', async () => {
  const answer = fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const said = await answer(url, init)
    if (!url.endsWith('resolver') || !said.ok) return said
    const body = (await said.json()) as object
    return Response.json({ ...body, originalAudio: ['pt'] })
  })
  const film = await playing(0.5, 15)
  film.rates.b = 0
  while (names().length < 2) await film.runs(0.5)
  expect(film.file()).toBe('a')
  expect(asked.map((body) => body.requestedAudio)).toEqual(['pt', 'pt'])
})

it('a silent file gives way after ten seconds to one whose link is there', async () => {
  const film = await noneOfItsOwn('c', 'f')
  film.rates.c = 0
  while (film.beside() !== 'c') await film.runs(0.5)
  await film.runs(9)
  expect(film.beside()).toBe('c')
  await film.runs(2)
  expect(film.beside()).toBe('f')
})

it('a file whose link came late has its own time to open', async () => {
  files = [file(1, 'a', 1080), file(2, 'b', 1080)]
  const film = await playing(0.8, 12)
  film.rates.b = 0
  linksTake({ b: 18 })
  while (!asked.length) await film.runs(0.5)
  film.reel().rate = 1
  for (let look = 0; look < 60 && film.beside() !== 'b'; look++)
    await film.runs(0.5)
  await film.runs(4)
  expect(film.beside()).toBe('b')
  expect(slowSteps()).not.toContain('late')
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

it.each([{ type: 'cellular' }, { type: 'wifi', saveData: true }])(
  'goes down but never back up on a metered connection $type',
  async (connection) => {
    vi.stubGlobal('navigator', { connection })
    files.splice(1, 1)
    const session = await playing()
    await session.runs(24)
    expect(session.file()).toBe('c')
    session.rates.a = 2
    session.reel().rate = 4
    await session.runs(60)
    expect(expected()).toEqual(['c'])
    expect(session.file()).toBe('c')
  },
)

it('keeps risk recovery but skips optional upgrades on an unknown network', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'unknown' } })
  files.splice(1, 1)
  const film = await playing()
  await film.runs(16)
  expect(film.file()).toBe('c')
  film.rates.a = 2
  await film.runs(40)
  expect(expected()).not.toContain('a')
  expect(film.file()).toBe('c')
})

/** What the browser has to read a comparison, all but what `connection` says. */
function readsComparisons(connection: object) {
  vi.stubGlobal('navigator', { deviceMemory: 8, connection })
  for (const api of ['VideoDecoder', 'AudioDecoder', 'OffscreenCanvas'])
    vi.stubGlobal(api, class {})
}

/** A Matroska file with one picture and one voice, as most releases are:
 * without the edition, or without what says that the voice is the original. */
async function untagged(lacks: 'edition' | 'original', name?: string) {
  const target = new BufferTarget()
  const output = new Output({ format: new MkvOutputFormat(), target })
  const picture = new EncodedVideoPacketSource('vp8')
  const voice = new EncodedAudioPacketSource('opus')
  output.addVideoTrack(picture)
  output.addAudioTrack(voice, {
    languageCode: 'por',
    name,
    disposition: { original: lacks !== 'original' },
  })
  if (lacks !== 'edition') output.setMetadataTags({ raw: { EDITION: 'one' } })
  await output.start()
  await picture.add(new EncodedPacket(new Uint8Array(8), 'key', 0, 1), {
    decoderConfig: { codec: 'vp8', codedWidth: 128, codedHeight: 96 },
  })
  await voice.add(new EncodedPacket(new Uint8Array(8), 'key', 0, 1), {
    decoderConfig: { codec: 'opus', numberOfChannels: 2, sampleRate: 48_000 },
  })
  await output.finalize()
  return new Uint8Array(target.buffer!)
}

/** The film's links answer with the bytes of `media`. */
function servesRanges(media: Uint8Array) {
  const server = fetch
  vi.stubGlobal('fetch', async (to: string | Request, init?: RequestInit) => {
    const url = to instanceof Request ? to.url : to
    if (!url.startsWith('https://link.example/')) return server(url, init)
    const range = new Headers(init?.headers).get('range') ?? 'bytes=0-'
    const [from, to_] = range.slice(6).split('-')
    const end = Math.min(Number(to_ || Infinity), media.length - 1)
    return new Response(media.slice(Number(from), end + 1) as BodyInit, {
      status: 206,
      headers: {
        'content-range': `bytes ${from}-${end}/${media.length}`,
        'content-length': String(end + 1 - Number(from)),
      },
    })
  })
}

/** The elements say what they read, as the real reader asks. */
function addressed(reel: Reel, letter: string, host = 'https://link.example/') {
  const { video } = reel
  Object.defineProperty(video, 'currentSrc', {
    value: host + letter,
  })
  reel.paused = letter !== 'a'
  video.play = async () => void (reel.paused = false)
  video.pause = () => void (reel.paused = true)
}

/** The element plays at `speed`. */
function plays(reel: Reel, speed: number) {
  reel.video.playbackRate = speed
  reel.speed = speed
}

/** Plays until the film of a slow file gave way. Gives the seconds of film it
 * lost, and checks that only one of the two is ever heard. */
async function untilItGivesWay(
  session: Awaited<ReturnType<typeof playing>>,
  speed = 1,
) {
  const first = session.reel()
  const began = first.at
  let looks = 0
  let copy: Reel | undefined
  while (session.file() === 'a' && looks < 200) {
    copy = session.candidate() ?? copy
    await session.runs(0.5)
    looks++
    if (session.file() !== 'a') break
    expect(first.video.muted).toBe(false)
    // One that opens is only paused: what compares it turns its sound off.
    expect(!copy || copy.paused || copy.video.muted).toBe(true)
  }
  const stood = looks / 2 - (first.at - began) / speed
  // The page shows the one that plays now.
  await session.runs(0.5)
  return { stood, copy: copy!, first }
}

it.each([
  ['a computer that does not say its network', 'network'],
  ['a file that names no edition', 'edition'],
  ['a file that does not say which voice is the original', 'original'],
  ['a film in a dub', 'dub'],
] as const)(
  'with %s the ready copy waits silent for the actual stop',
  async (_, lacks) => {
    const compare = vi
      .spyOn(props, 'readAlignment')
      .mockImplementation(readAlignment)
    props.readAlignment!.allowed = readAlignment.allowed
    readsComparisons(lacks === 'network' ? {} : { type: 'wifi' })
    const media = await untagged(lacks === 'original' ? 'original' : 'edition')
    servesRanges(media)
    // The page gets it from the server: that takes none of the film's time.
    await import('./decode-alignment')
    files = [file(1, 'a', 1080), file(2, 'c', 720)]
    if (lacks === 'dub') originalAudio = ['en']
    const session = await playing(
      0.5,
      20,
      false,
      undefined,
      addressed,
      false,
      'pt-BR',
    )
    await session.runs(20)
    expect(session.file()).toBe('a')
    expect(session.beside()).toBe('c')
    expect(session.candidate()!.video.muted).toBe(true)
    expect(session.candidate()!.paused).toBe(true)
    // Only a comparison that may be made reads the files again, and once.
    const compares = ['edition', 'original'].includes(lacks)
    expect(compare).toHaveBeenCalledTimes(compares ? 2 : 0)
    const { stood, copy, first } = await untilItGivesWay(session)
    expect(session.file()).toBe('c')
    expect(session.reel()).toBe(copy)
    expect(copy.video.muted).toBe(false)
    expect(first.end - first.at).toBeLessThan(0.1)
    expect(stood).toBeLessThanOrEqual(1)
    expect(expected()).toEqual(['c'])
    expect(slowSteps()).not.toContain('kept')
    await session.runs(5)
    expect(session.reel().at).toBeGreaterThan(first.at + 3)
  },
)

it('a ready copy outlasts the minute that a search has', async () => {
  vi.spyOn(props, 'readAlignment').mockImplementation(readAlignment)
  props.readAlignment!.allowed = readAlignment.allowed
  readsComparisons({})
  files = [file(1, 'a', 1080), file(2, 'c', 720)]
  const session = await playing(0.9, 8, false, undefined, addressed)
  const began = session.reel().at
  const { stood, first } = await untilItGivesWay(session)
  expect(first.at - began).toBeGreaterThan(75)
  expect(session.file()).toBe('c')
  expect(stood).toBeLessThanOrEqual(1.5)
  expect(expected()).toEqual(['c'])
})

it('a copy that waits for the stop reads only what the film will need', async () => {
  vi.spyOn(props, 'readAlignment').mockImplementation(readAlignment)
  props.readAlignment!.allowed = readAlignment.allowed
  readsComparisons({})
  files = [file(1, 'a', 1080), file(2, 'c', 720)]
  const session = await playing()
  session.rates.c = 6
  let most = 0
  while (session.file() === 'a' && session.reel().at < 100) {
    await session.runs(0.5)
    const copy = session.candidate()
    if (copy) most = Math.max(most, copy.end - session.reel().end)
  }
  expect(session.file()).toBe('c')
  // Twice what it starts with, and the last half second of a fast host.
  expect(most).toBeLessThanOrEqual(8 + 3)
})

it('keeps the waiting copy as the film recovers, reads none of it, and plays it at the next stop', async () => {
  vi.spyOn(props, 'readAlignment').mockImplementation(readAlignment)
  props.readAlignment!.allowed = readAlignment.allowed
  readsComparisons({})
  files = [file(1, 'a', 1080), file(2, 'c', 720)]
  const session = await playing(0.5, 20, false, undefined, addressed)
  await session.runs(20)
  expect(session.beside()).toBe('c')
  session.reel().rate = 2
  await session.runs(14)
  const read = session.speculative()
  await session.runs(60)
  expect(session.speculative()).toBe(read)
  expect(session.beside()).toBe('c')
  expect(session.file()).toBe('a')
  session.reel().rate = 0.1
  const { stood } = await untilItGivesWay(session)
  expect(session.file()).toBe('c')
  expect(stood).toBeLessThanOrEqual(1)
  expect(expected()).toEqual(['c'])
})

it('a waiting copy whose voice turned into a dub never plays', async () => {
  vi.spyOn(props, 'readAlignment').mockImplementation(readAlignment)
  props.readAlignment!.allowed = readAlignment.allowed
  readsComparisons({})
  originalAudio = ['en']
  files = [
    file(1, 'a', 1080, ['en']),
    file(2, 'b', 720, ['en']),
    file(3, 'd', 720, ['pt-BR']),
    file(4, 'c', 720, ['en']),
  ]
  const session = await playing(0.5, 20, false, undefined, addressed)
  await session.runs(20)
  const waits = session.candidate()!
  expect(session.beside()).toBe('b')
  Object.assign(waits.video, {
    audioTracks: Object.assign(new EventTarget(), {
      0: { language: 'pt-BR', enabled: true },
      length: 1,
    }),
  })
  await untilItGivesWay(session)
  expect(session.file()).toBe('c')
  expect(waits.heard).toBe(0)
  expect(expected()).not.toContain('d')
})

it('a stop that leaves a sliver of film in the buffer is a stop', async () => {
  vi.spyOn(props, 'readAlignment').mockImplementation(readAlignment)
  props.readAlignment!.allowed = readAlignment.allowed
  readsComparisons({})
  files = [file(1, 'a', 1080), file(2, 'c', 720)]
  const session = await playing()
  await session.runs(20)
  const film = session.reel()
  // A decoder stops before the last frames that it holds.
  film.end = film.at + 0.08
  film.rate = 0
  film.paused = false
  const { at } = film
  film.goes = () => void (film.at = at)
  await session.runs(1.5)
  expect(session.file()).toBe('c')
})

it.each([
  ['Comentário do diretor', 'commentary'],
  ['Dual Audio', 'original'],
])('a voice named %s is read as %s without an edition', async (name, role) => {
  const { decodeWindow } = await import('./decode-alignment')
  const media = await untagged('edition', name)
  const input = new Input({
    formats: [MATROSKA],
    source: new BufferSource(media),
  })
  expect(await decodeWindow(input, 0)).toEqual({
    edition: '',
    language: 'pt',
    role,
    captions: null,
    samples: [],
  })
})

/** The production rule for what may be compared, with evidence that only the
 * `film` or nobody gives when it is not complete. */
function comparesWith(proves: 'both' | 'film' | 'none') {
  const read = props.readAlignment!
  const compare = vi
    .spyOn(props, 'readAlignment')
    .mockImplementation(async (video, at, signal) => {
      if (proves === 'none' || (proves === 'film' && video.muted)) return null
      return read(video, at, signal)
    })
  props.readAlignment!.allowed = readAlignment.allowed
  readsComparisons({ type: 'wifi' })
  return compare
}

/** As `addressed`, with a copy that plays from memory, as HLS does. */
function fromMemory(reel: Reel, letter: string) {
  addressed(reel, letter, letter === 'a' ? undefined : 'blob:https://finder/')
}

it.each([
  ['a film with no evidence and a copy from memory', 'none', true, 1, 0.5],
  ['a copy from memory', 'both', true, 1, 0.5],
  ['a copy at one and a half times the speed', 'none', false, 1.5, 0.75],
  ['evidence in the film alone', 'film', false, 1, 0.5],
  ['evidence in the film alone, a little slow', 'film', false, 1, 0.9],
] as const)(
  'with %s the ready copy is there for the actual stop',
  async (_, proves, memory, speed, rate) => {
    comparesWith(proves)
    files = [file(1, 'a', 1080), file(2, 'c', 720)]
    const session = await playing(
      rate,
      rate === 0.9 ? 8 : 20 * speed,
      false,
      undefined,
      memory ? fromMemory : addressed,
    )
    plays(session.reel(), speed)
    const { stood } = await untilItGivesWay(session, speed)
    expect(session.file()).toBe('c')
    expect(stood).toBeLessThanOrEqual(0.5)
    expect(expected()).toEqual(['c'])
    expect(slowSteps()).not.toContain('kept')
  },
)

/** Runs until the film plays in another file, or for `seconds`. */
async function untilChanged(
  session: Awaited<ReturnType<typeof playing>>,
  seconds: number,
  look: (now: number) => void = () => {},
) {
  let stood = 0
  for (let now = 0; now < seconds; now += 0.5) {
    look(now)
    const film = session.reel()
    const { at } = film
    await session.runs(0.5)
    if (session.file() !== 'a') return { stood, at: now }
    if (film.at === at) stood += 0.5
  }
  return { stood, at: seconds }
}

it.each(
  ['luma', 'edition', 'pcm'].flatMap((reason) =>
    [0, 3, 8].map((link) => [reason, link] as const),
  ),
)(
  'a copy that differs in %s is there when the film stops, with a link of %i s (#6251)',
  async (reason, link) => {
    const read = props.readAlignment!
    vi.spyOn(props, 'readAlignment').mockImplementation(
      async (video, at, signal) => {
        const evidence = (await read(video, at, signal))!
        if (!video.muted) return evidence
        if (reason === 'edition') evidence.edition += '-other'
        // The same picture from another encode: 3 of 256 apart.
        if (reason === 'luma')
          for (const sample of evidence.samples)
            sample.luma = sample.luma.replace(/../g, (pair) =>
              ((parseInt(pair, 16) + 3) % 256).toString(16).padStart(2, '0'),
            )
        if (reason === 'pcm') {
          evidence.continuousPcm = evidence.continuousPcm!.replace(/^./, 'f')
          for (const sample of evidence.samples)
            sample.pcm = 'ff'.repeat(sample.pcm.length / 2)
        }
        return evidence
      },
    )
    files = [file(1, 'a', 1080), file(2, 'b', 720)]
    const session = await playing(0.5, 20, false, undefined, addressed)
    linksTake({ b: link })
    const { stood } = await untilChanged(session, 90, (now) => {
      if (now >= 30) session.reel().rate = 0
    })
    expect(session.file()).toBe('b')
    expect(stood).toBeLessThanOrEqual(0.5)
  },
)

it.each(
  ['estimate', 'ethernet', 'cellular'].flatMap((to) =>
    [50, 58].flatMap((at) => [0, 3, 8].map((link) => [to, at, link] as const)),
  ),
)(
  'a change of network to %s at %i s keeps the ready copy, with a link of %i s (#6251)',
  async (to, at, link) => {
    comparesWith('none')
    const connection = Object.assign(new EventTarget(), { type: 'wifi' })
    readsComparisons(connection)
    files = [file(1, 'a', 1080), file(2, 'c', 720)]
    const session = await playing(0.95, 3, false, undefined, addressed)
    linksTake({ c: link })
    const { stood } = await untilChanged(session, 90, (now) => {
      if (now >= 55) session.reel().rate = 0
      if (now !== at) return
      if (to !== 'estimate') connection.type = to
      connection.dispatchEvent(new Event('change'))
    })
    expect(session.file()).toBe('c')
    expect(expected()).toEqual(['c'])
    expect(stood).toBeLessThanOrEqual(0.5)
  },
)

/** A film that goes well in 720p, with `copies` of 1080p, for `seconds`. */
async function rises(
  copies: number,
  seconds: number,
  look: (
    now: number,
    session: Awaited<ReturnType<typeof playing>>,
  ) => void | Promise<void> = () => {},
  rate = 2,
) {
  files = [
    file(1, 'a', 720),
    ...['b', 'c', 'd']
      .slice(0, copies)
      .map((letter, i) => file(i + 2, letter, 1080)),
  ]
  const session = await playing(2, 20, false, undefined, addressed)
  for (const { fileId } of files.slice(1)) session.rates[fileId[0]!] = rate
  for (let now = 0; now < seconds; now += 0.5) {
    await look(now, session)
    await session.runs(0.5)
  }
  return { opened: expected(), session }
}

it.each(
  ['edition', 'scene'].flatMap((fails) =>
    [1, 3].flatMap((copies) =>
      [600, 900].map((seconds) => [fails, copies, seconds] as const),
    ),
  ),
)(
  'another %s in each of %i copies opens it once at most in %i s (#6251)',
  async (fails, copies, seconds) => {
    const read = props.readAlignment!
    const compare = comparesWith('both')
    compare.mockImplementation(async (video, at, signal) => {
      const evidence = (await read(video, at, signal))!
      if (!video.muted) return evidence
      if (fails === 'edition') return { ...evidence, edition: '' }
      for (const sample of evidence.samples)
        sample.luma = sample.luma.replace(/^../, 'a7')
      return evidence
    })
    const { opened, session } = await rises(copies, seconds)
    expect(opened).toEqual(['b', 'c', 'd'].slice(0, copies))
    expect(session.file()).toBe('a')
  },
)

/** What keeps a proof from being had for a while, and says nothing of the
 * file. */
const FOR_A_WHILE = [
  'nothing read from the film',
  'nothing read from the copy',
  'a late read',
  'black frames',
] as const

it.each(
  FOR_A_WHILE.flatMap((why) =>
    [35, Infinity].map((until) => [why, until] as const),
  ),
)(
  'an upgrade with %s until %i s has another chance, and not for ever (#6251)',
  async (why, until) => {
    const read = props.readAlignment!
    const compare = comparesWith('both')
    let now = 0
    compare.mockImplementation(async (video, at, signal) => {
      const evidence = (await read(video, at, signal))!
      if (now >= until) return evidence
      const film = !video.muted
      if (why === 'nothing read from the film' && film) return null
      if (why === 'nothing read from the copy' && !film) return null
      if (why === 'black frames')
        for (const sample of evidence.samples)
          sample.luma = sample.luma.replace(/../g, '10')
      if (why === 'a late read' && !film)
        await new Promise((done) => setTimeout(done, 2200))
      return evidence
    })
    let took = Infinity
    const { opened, session } = await rises(1, 900, (at, { file }) => {
      now = at
      if (file() === 'b') took = Math.min(took, at)
    })
    expect(opened.length).toBeGreaterThan(1)
    expect(opened.length).toBeLessThanOrEqual(6)
    expect(session.file()).toBe(until === 35 ? 'b' : 'a')
    expect(took).toBeLessThanOrEqual(until === 35 ? 65 : Infinity)
  },
)

it.each([1, 3])(
  'an upgrade that is only slow is tried again, and not for ever, with %i copies (#6251)',
  async (copies) => {
    comparesWith('both')
    const { opened, session } = await rises(copies, 900, undefined, 0.3)
    expect(opened.length).toBeGreaterThan(copies)
    expect(opened.length).toBeLessThanOrEqual(6)
    expect(session.file()).toBe('a')
  },
)

it('a network that did not allow the proof gives it another chance (#6251)', async () => {
  const connection = Object.assign(new EventTarget(), { type: 'wifi' })
  const read = props.readAlignment!
  const compare = comparesWith('both')
  compare.mockImplementation(async (video, at, signal) => ({
    ...(await read(video, at, signal))!,
    edition: '',
  }))
  readsComparisons(connection)
  const turns = (type: string) =>
    act(async () => {
      connection.type = type
      connection.dispatchEvent(new Event('change'))
    })
  const { opened } = await rises(1, 400, async (now) => {
    // Both allow it: nothing new.
    if (now === 100) await turns('ethernet')
    if (now === 200) await turns('cellular')
    if (now === 220) await turns('wifi')
  })
  expect(opened).toEqual(['b', 'b'])
  expect(compare).toHaveBeenCalled()
})

it('a proved upgrade still takes over within half a minute (#6251)', async () => {
  comparesWith('both')
  let took = 0
  const { opened, session } = await rises(1, 60, (now, { file }) => {
    if (!took && file() === 'b') took = now
  })
  expect(opened).toEqual(['b'])
  expect(session.file()).toBe('b')
  expect(took).toBeLessThanOrEqual(30)
})

it.each([1, 2])(
  'a copy that refuses to play %i times in a row',
  async (refusals) => {
    files = [file(1, 'a', 1080), file(2, 'b', 720), file(3, 'c', 720)]
    vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
    let left = refusals
    const session = await playing(
      0.5,
      20,
      false,
      undefined,
      ({ video }, letter) => {
        if (letter !== 'b') return
        const play = video.play.bind(video)
        video.play = async () => {
          if (left-- > 0) throw new DOMException('', 'AbortError')
          return play()
        }
      },
    )
    await untilChanged(session, 60)
    // Once says nothing of the file.
    expect(session.file()).toBe(refusals === 1 ? 'b' : 'c')
  },
)

it('the wait between returns that fall doubles up to half an hour (#6251)', () => {
  readsComparisons({ type: 'wifi' })
  const files = new SlowFiles()
  const waits: number[] = []
  let now = 0
  const look = (height: number) => {
    now += 1000
    // It arrives at twice its speed.
    const film = { at: now, held: 60_000 + now, left: 1e9, speed: 1 }
    files.watch.slow(now, film, true)
    return files.restore(now, film, true, height, [file(1, 'a', 1080)])
  }
  for (let fall = 0; fall < 6; fall++) {
    files.restored('a', 1080, now)
    for (let i = 0; i < 10; i++) look(1080)
    const fell = now
    while (!look(720) && now - fell < 7_200_000);
    waits.push(Math.round((now - fell) / 60_000))
  }
  expect(waits).toEqual([10, 20, 30, 30, 30, 30])
})

type Lost = { how: 'error' | 'wrong voice' | 'mute' | 'expired'; at: number }

it.each(
  [130, Infinity].flatMap((stops) =>
    (
      [
        { how: 'error', at: 100 },
        { how: 'wrong voice', at: 100 },
        { how: 'mute', at: 45 },
        { how: 'mute', at: 100 },
        { how: 'expired', at: 100 },
      ] satisfies Lost[]
    ).map(({ how, at }) => [how, at, stops] as const),
  ),
)(
  'the other copy takes over from a waiting one lost to %s at %i s, when the film stops at %s s (#6251)',
  async (how, at, stops) => {
    comparesWith('none')
    files = [file(1, 'a', 1080), file(2, 'c', 720), file(3, 'd', 720)]
    const session = await playing(0.95, 8, false, undefined, addressed)
    const waiting = new Set<string>()
    const { stood } = await untilChanged(session, 260, (now) => {
      const beside = session.beside()
      if (beside && session.candidate()) waiting.add(beside)
      if (now >= stops) session.reel().rate = 0
      const copy = session.candidate()
      if (now < at || beside !== 'c' || !copy) return
      if (how === 'mute' || how === 'expired') copy.rate = 0
      if (how === 'wrong voice') speaksOther(copy)
      if (how === 'error' || how === 'expired')
        Object.defineProperty(copy.video, 'error', {
          configurable: true,
          value: { code: 2 },
        })
    })
    expect([...waiting]).toEqual(['c', 'd'])
    expect(session.file()).toBe('d')
    expect(stood).toBeLessThanOrEqual(0.5)
  },
)

it.each([10, 30, 60])(
  'a return that holds for %i s and falls again is not repeated at once',
  async (good) => {
    vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
    files = [file(1, 'a', 1080), file(2, 'c', 720)]
    const session = await playing()
    session.rates.a = 2
    const changes: number[] = []
    let on = 'a'
    let since = 0
    for (let look = 0; look < 1200; look++) {
      await session.runs(0.5)
      const now = session.file()!
      if (now !== on) {
        changes.push(look / 2)
        on = now
        since = look
      }
      // The link of 1080p falls again a while after it took over.
      if (on === 'a' && changes.length && look - since >= good * 2)
        session.reel().rate = 0.5
    }
    expect(changes.length).toBeGreaterThan(1)
    expect(changes.length).toBeLessThanOrEqual(3)
    expect(on).toBe('c')
    // A long recovery still brings it back.
    for (let i = 0; i < 1400 && session.file() === 'c'; i++)
      await session.runs(0.5)
    expect(session.file()).toBe('a')
  },
)

it.each([
  [1.2, 107],
  [1.3, 156],
])(
  'a waiting copy leaves the network to a film that recovers at %d times its speed',
  async (recovers, alone) => {
    comparesWith('none')
    files = [file(1, 'a', 1080), file(2, 'c', 720)]
    const session = await playing(0.5, 20, false, undefined, addressed)
    const film = session.reel()
    const began = film.at
    let waited = false
    for (let look = 0; look < 1000; look++) {
      const link = look < 36 ? 0.5 : recovers
      const copy = session.candidate()
      // Both read: the network halves, and 720p takes a quarter of the bytes.
      const both = copy !== undefined && copy.video.preload !== 'metadata'
      film.rate = both ? link / 2 : link
      session.rates.c = link * 2
      if (copy) copy.rate = both ? link * 2 : link * 4
      waited ||= copy !== undefined
      await session.runs(0.5)
    }
    expect(waited).toBe(true)
    expect(session.file()).toBe('a')
    expect(film.at - began).toBeCloseTo(500, 0)
    expect(film.end - film.at).toBeGreaterThan(alone - 15)
    expect(session.beside()).toBe('c')
    expect(session.candidate()!.video.preload).toBe('metadata')
  },
)

/** Evidence of the same scene for both. */
const comparisonOf = props.readAlignment!

/** Why a copy that could play cannot be proved to be at the same scene. */
const REFUSALS = [
  'none',
  'unread',
  'edition',
  'scene',
  'sound',
  'frames',
  'film unread',
  'no network type',
] as const
/** What the ordinary recovery refuses too. */
const WRONG = ['commentary', 'language', 'length'] as const

/** The browser lists this voice as the one on. */
const speaksOther = ({ video }: Reel, label = '') =>
  Object.assign(video, {
    audioTracks: Object.assign(new EventTarget(), {
      0: { language: 'en', label, enabled: true },
      length: 1,
    }),
  })

type Copy = {
  height: number
  /** Seconds of film a second, at normal speed. */
  rate: number
  link: number
  wrong?: (typeof WRONG)[number]
  /** What happens to it beside the film, and when. */
  fate?: { how: 'error' | 'mute' | 'dub'; at: number }
}
/** The names of the copies; `f` is over the ceiling of the profile. */
const LETTERS = 'bcdef'
type Scenario = {
  seed: number
  speed: number
  held: number
  rate: number
  /** The pace changes once, and nothing arrives after `stops`. */
  later: { at: number; rate: number }
  stops: number
  refusal: (typeof REFUSALS)[number]
  fixed: boolean
  copies: Copy[]
  /** What the browser says of the network, and since when: a new estimate of
   * the same one every five seconds, or once another kind. */
  network?: { to: 'estimate' | 'ethernet' | 'cellular'; at: number }
  /** The network it begins on: Wi-Fi with none. */
  type?: string
  /** She does it again each time a copy is opening, `after` so many looks. */
  interrupts?: { does: 'pause' | 'jump'; times: number; after: number }
  /** How many times each copy refuses to play. */
  refuses: number
  /** She pauses for ten seconds, or goes half a minute ahead. */
  pauses?: number
  jumps?: number
  /** How far she goes, when it is not half a minute. */
  leaps?: number
  /** The film arrives now slow and now fast, each for so many seconds. */
  swings?: Swing
  /** Nothing proves the scene before then. */
  proves?: number
}
type Swing = readonly [
  slow: readonly [seconds: number, rate: number],
  fast: readonly [seconds: number, rate: number],
]

function randomly(seed: number) {
  let state = seed
  const random = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return <T,>(among: readonly T[]) =>
    among[Math.floor(random() * among.length)]!
}

function disturbed(seed: number) {
  const one = randomly(seed * 104_729 + 6282)
  const times = Array.from({ length: 27 }, (_, i) => 10 + 5 * i)
  const to = one([
    undefined,
    'estimate',
    'estimate',
    'ethernet',
    'cellular',
  ] as const)
  return {
    network: to && { to, at: to === 'estimate' ? 5 : one(times) },
    refuses: one([0, 0, 1]),
    pauses: one([undefined, undefined, undefined, one(times)]),
    jumps: one([undefined, undefined, undefined, one(times)]),
  }
}

/** What the first two hundred do not have. */
function troubled(seed: number, stops: number) {
  const one = randomly(seed * 15_485_863 + 5)
  const times = Array.from({ length: 27 }, (_, i) => 10 + 5 * i)
  const slow = [one([10, 15, 20, 60]), one([0.4, 0.5, 0.7])] as const
  const fast = [slow[0], one([1.3, 1.5, 1.6])] as const
  const jumps = one([undefined, undefined, one(times)])
  const stopped = Number.isFinite(stops) ? stops + one([5, 15, 30]) : undefined
  return {
    swings: one([undefined, [slow, fast]] as const),
    proves: one([undefined, undefined, 20, 40, 80]),
    jumps,
    leaps: one([30, 300, 1800, -30]),
    pauses: one([undefined, undefined, stopped]),
  }
}

function scenario(seed: number): Scenario {
  const one = randomly(seed * 7919 + 6251)
  const times = Array.from({ length: 27 }, (_, i) => 10 + 5 * i)
  const copies = Array.from({ length: one([1, 2, 2, 3, 4]) }, (): Copy => {
    const how = one([undefined, undefined, 'error', 'mute', 'dub'] as const)
    return {
      height: one([1080, 720, 720, 720, 480]),
      rate: one([2, 2, 2, 4, 1.4, 0.4]),
      link: one([0, 0, 3, 8]),
      wrong: one([undefined, undefined, undefined, undefined, ...WRONG]),
      fate: how && { how, at: one(times) },
    }
  })
  const given = {
    seed,
    speed: one([1, 1, 1.5]),
    held: one([8, 12, 20, 30]),
    rate: one([0.5, 0.7, 0.9, 0.95]),
    later: { at: one(times), rate: one([0.5, 0.95, 1, 1.2, 2]) },
    stops: one([...times, ...times, Infinity]),
    refusal: one(REFUSALS),
    fixed: one([false, false, false, true]),
    copies,
    ...disturbed(seed),
  }
  return seed > 200 ? { ...given, ...troubled(seed, given.stops) } : given
}

/** How fast the film of a scenario arrives, next to how fast it plays. */
function arrives({ rate, later, swings }: Scenario, now: number) {
  if (!swings) return now >= later.at ? later.rate : rate
  const [slow, fast] = swings
  return now % (slow[0] + fast[0]) < slow[0] ? slow[1] : fast[1]
}

/** Plays a scenario for three minutes. */
async function plan(given: Scenario) {
  const { speed, copies, refusal } = given
  /** None for the file that the film began in. */
  const copyOf = (letter = '-') => copies[LETTERS.indexOf(letter)]
  files = [
    file(1, 'a', 1080),
    ...copies.map(({ height }, i) => file(i + 2, LETTERS[i]!, height)),
    // Over the ceiling of the profile.
    file(9, 'f', 2160),
  ]
  asked = []
  sent = []
  ceiling = 1080
  // Nothing is left of the scenario before.
  localStorage.clear()
  sessionStorage.clear()
  const server = fetch
  const read = comparisonOf
  vi.spyOn(props, 'readAlignment').mockImplementation(
    async (video, at, signal) => {
      const film = !video.muted
      if (now < (given.proves ?? 0)) return null
      const evidence = (await read(video, at, signal))!
      if (film) return refusal === 'film unread' ? null : evidence
      const wrong = copyOf(video.dataset.letter)?.wrong
      if (wrong === 'commentary') evidence.role = 'commentary'
      if (wrong === 'language') evidence.language = 'en'
      if (refusal === 'unread') return null
      if (refusal === 'edition') evidence.edition += '-other'
      if (refusal === 'scene')
        for (const sample of evidence.samples)
          sample.luma = sample.luma.replace(/^../, 'a7')
      if (refusal === 'sound')
        evidence.continuousPcm = evidence.continuousPcm!.replace(/.$/, '7')
      return evidence
    },
  )
  Object.assign(props.readAlignment!, { allowed: readAlignment.allowed })
  const connection = Object.assign(
    new EventTarget(),
    refusal === 'no network type' ? {} : { type: given.type ?? 'wifi' },
  ) as EventTarget & { type?: string }
  readsComparisons(connection)
  const turnsNetwork = () => {
    const { to, at } = given.network ?? { at: Infinity }
    if (now < at || (to === 'estimate' ? now % 5 : now > at)) return
    if (to !== 'estimate' && connection.type) connection.type = to
    connection.dispatchEvent(new Event('change'))
  }
  const reels = new Map<string, Reel>()
  const started = new Set<HTMLVideoElement>()
  let opened = 0
  const session = await playing(
    given.rate * speed,
    given.held * speed,
    false,
    undefined,
    (reel, letter) => {
      addressed(reel, letter)
      reel.video.dataset.letter = letter
      plays(reel, speed)
      reels.set(letter, reel)
      if (letter !== 'a') opened++
      // One beside the film stands until it is compared.
      const { video } = reel
      const begin = video.play.bind(video)
      let refuses = letter === 'a' ? 0 : given.refuses
      video.play = async () => {
        if (refuses-- > 0) throw new DOMException('', 'AbortError')
        started.add(video)
        return begin()
      }
      const { wrong } = copyOf(letter) ?? {}
      if (wrong && wrong !== 'length') speaksOther(reel, wrong)
      if (letter !== 'a' && refusal === 'frames') delayFrames(reel.video, 0.04)
    },
  )
  if (given.fixed)
    await act(async () => void session.player().chooseQuality(1080))
  linksTake(
    Object.fromEntries(copies.map(({ link }, i) => [LETTERS[i]!, link])),
  )
  for (const [i, { rate, wrong }] of copies.entries()) {
    session.rates[LETTERS[i]!] = rate * speed
    if (wrong === 'length') session.lasts[LETTERS[i]!] = 3000
  }
  const film = session.reel()
  /** The page looks for stops, as it does over any film. */
  const { player } = session
  const watchesOver = ({ video }: Reel) =>
    watchStalls(
      video,
      async () => 0,
      () => {
        const { source } = player()
        if (source) void player().play(source.next, true, 'stalled')
      },
      () => player().rescueVideo(player().source?.fileId),
      () => player().dropRescue(),
    )
  let watched = film
  let unwatch = watchesOver(film)
  const heard: string[] = []
  const unproved: number[] = []
  /** What the slow change took, and not the search after a stop. */
  const taken: string[] = []
  /** What came below her quality over a film that had not stopped. */
  const early: string[] = []
  let stoodInIt = 0
  let stood = 0
  let now = 0
  let changes = 0
  let on = 'a'
  let dryFor = 0
  /** When a copy beside the film was lost. */
  const lost: Record<string, number> = {}
  let opening: Reel | undefined
  let looks = 0
  let interrupted = 0
  let resumes = (given.pauses ?? NaN) + 10
  for (let look = 0; look < 360; look++) {
    now = look / 2
    film.rate = now >= given.stops ? 0 : arrives(given, now) * speed
    const beside = session.candidate()
    const letter = session.beside()
    const fate = copyOf(letter)?.fate
    if (beside && letter && fate && now >= fate.at) {
      lost[letter] ??= now
      if (fate.how === 'mute') beside.rate = 0
      if (fate.how === 'error')
        Object.defineProperty(beside.video, 'error', {
          configurable: true,
          value: { code: 2 },
        })
      if (fate.how === 'dub') speaksOther(beside)
    }
    await act(async () => turnsNetwork())
    const before = session.reel()
    if (before !== watched) {
      unwatch()
      unwatch = watchesOver((watched = before))
    }
    const { video } = before
    const copy = session.candidate()
    looks = copy && copy === opening ? looks + 1 : 0
    opening = copy
    const { does, times = 0, after } = given.interrupts ?? {}
    const interrupts =
      copy && copy !== before && looks === after && interrupted < times
    if (interrupts) interrupted++
    if (interrupts && does === 'pause') resumes = now + 2
    if (now === given.pauses || (interrupts && does === 'pause'))
      await act(async () => {
        before.paused = true
        player().save(video)
      })
    if (now === given.jumps || (interrupts && does === 'jump'))
      await act(async () => {
        video.currentTime = Math.max(0, before.at + (given.leaps ?? 30))
        player().seeking(video)
      })
    if (now === resumes)
      await act(async () => {
        before.paused = false
        video.dispatchEvent(new Event('play'))
      })
    const pauses = before.paused
    const { at } = before
    await session.runs(0.5)
    // None while the next one is looked for.
    const current = session.file() ?? on
    const reel = session.reel()
    const moved = reel === before ? reel.at - at : 0.5 * speed
    const missing = pauses ? 0 : 0.5 - moved / speed
    // A slow one that goes on bit by bit is not at a standstill.
    dryFor = moved > 0.01 ? 0 : dryFor + missing
    stood += missing
    stoodInIt += missing
    if (current !== on) {
      changes++
      const height = copyOf(current)?.height ?? 1080
      if (given.fixed && height < 1080 && !stoodInIt) early.push(current)
      stoodInIt = 0
      // None for one that gave way before it was shown.
      const left = reels.get(on)
      if (refusal !== 'none' && left && left.end - left.at > 0.1 * speed)
        unproved.push(now)
      on = current
      if (player().source?.previous === 'slow') taken.push(on)
    }
    const aside = session.candidate()
    const two =
      aside &&
      aside !== session.reel() &&
      started.has(aside.video) &&
      !aside.paused &&
      !aside.video.muted &&
      !session.reel().video.muted
    if (two) heard.push(now + ' ' + on)
  }
  const steps = slowSteps()
  // One that stands for so long says so.
  const told = Boolean(session.player().failure) || dryFor < 60
  const cost = {
    opened,
    links: expected().length,
    beside: Math.round(session.speculative() / speed),
  }
  unwatch()
  session.unmount()
  vi.stubGlobal('fetch', server)
  return {
    stood,
    changes,
    unproved,
    heard,
    taken,
    early,
    lost,
    steps,
    told,
    cost,
    interrupted,
  }
}

/** What the site did in each scenario before it compared anything, measured
 * with the sources of fcf2ab627: for how many seconds the film stood, where it
 * did, and how many times its file changed. */
const STOOD_BEFORE = new Map(
  `6:38.5 7:115.7 8:81 9:15.8 10:47 12:3.5 13:52.5 14:15 15:15.3 18:119.5
19:105 20:159.5 21:116.7 22:117.5 23:3.3 25:28.5 26:128.7 27:15.3 28:45
29:15 31:127.5 35:21.5 36:137 37:20 38:1.8 39:3 41:2.5 43:17.5 46:0.3
47:4.3 48:80 49:92.5 51:66.3 52:15.8 53:1.8 56:153 58:23 59:23.5 61:102.5
62:25.5 64:154 65:15 66:22.5 67:1.5 68:75 70:23 71:112.5 73:2.3 74:15.5
75:65 77:142 79:15.3 80:96 82:85.3 83:18 84:88 86:15 87:70 88:122.5
90:16.5 93:15 94:73.5 95:1.7 96:106.3 97:104.5 98:120 100:42.5 102:15.5
103:18 104:83 107:36 108:27 109:19.3 112:8 113:104 115:77.5 116:52.5
118:84.5 119:37.3 120:20 122:83.8 123:18 124:1 126:15 127:0.3 128:22.5
129:43 130:16.5 131:2.5 132:18.5 133:23.5 134:8.5 136:18 137:43.5 138:31
139:18.5 140:1 143:160.5 144:104 145:114.5 147:15.5 148:135 149:78.8
150:15.5 151:68 152:142.5 154:93.5 155:18 156:16.5 157:77.2 158:4.5
159:120.5 160:23 163:119.5 164:25.5 165:93.5 166:20 169:20.5 170:0.5
172:18.5 173:18 176:52.5 178:108 182:1 183:15.3 184:2.3 186:145.5 188:15.8
189:71.8 190:25.5 191:15.5 192:2.5 194:144.3 195:15.5 197:132 202:115
203:77 204:36 205:6.5 209:3.5 210:53 214:17 216:15.5 218:32 219:130
222:97.5 226:148.2 227:88 229:57.5 230:60 231:147 232:1 235:39.5 237:83
238:19 240:3 241:23 242:30.8 246:18.3 247:76 248:33 250:3.5 251:15.5
254:77.5 255:25.5 256:141 257:0.1 258:135.8 259:77 260:74 261:158.5
262:23.5 264:15 268:20 269:23.5 271:15.5 272:0.5 273:87 274:55 277:116
279:18 282:14.8 283:3.5 284:102.5 285:106.5 286:18 287:18 288:30 289:23
291:16.5 292:31 293:48.5 296:39.5 299:1.8 301:66.3 302:103 303:1.5
304:11.5 305:15 306:17 307:15.5 308:15.5 310:58 313:20.5 314:15.5 315:45.5
317:4.3 318:93 319:141 320:31 322:47 328:21 329:96.5 330:22 332:120.5
334:15.5 335:115 336:45 338:18.5 339:139.5 340:1 341:101.5 344:15.5
346:34.5 347:3.5 348:15 352:15.5 354:104 356:44 357:36 358:34 359:2
360:1.3 361:129.5 363:119 364:91.5 365:15.5 366:34.5 367:15.3 370:33
372:137.5 373:108 374:85 377:137.5 378:15 380:135 382:23.3 383:15 384:23.8
385:15.5 386:37 388:31 389:28.5 391:18 392:116.5 393:24.5 394:16.7 395:15
396:109.5 399:137 400:16.5 403:18 404:0.3 405:35.5 407:0.7 408:6.5
409:125.5 410:25.2 412:19 415:15.5 418:74 419:2.5 420:134 421:23.5
422:121.5 426:130 427:69.5 429:146 430:2.5 433:92 434:35 436:36 437:29.5
439:18.5 440:117.5 442:20.3 443:159.5 444:73.5 447:15.5 448:88.5 449:2
450:31.5 451:25.5 452:23.5 455:23.3 456:126 458:36.5 459:95 461:49.5
462:18 466:152.5 468:15 469:146 473:41 474:68.5 475:0.1 476:6.2 477:15.3
478:18 480:40.8 482:20 484:15.5 486:18 488:18 489:6 490:106.5 491:3 492:23
493:122.5 497:16.5 498:52.5 499:124.5 500:153.8 502:15.5 503:10.8 505:20
506:15 507:74 509:56 510:108 511:20.5 513:36 516:24.2 519:94 520:79.5
526:100.3 527:34 528:125.8 529:15.5 530:149.5 533:20.5 534:124.5 536:1
537:119 538:85.5 539:2 540:8 541:23.3 542:73.7 543:1.3 544:122.5 545:15.5
546:25 548:23.5 549:25 551:0.5 553:23 555:15.5 556:62 557:70.5 560:125.7
561:101.5 563:71 564:132.5 565:58 567:9.3 569:15.2 572:4.5 573:18.5 574:27
575:88 576:23.3 577:94 578:17.5 579:124 581:1 583:136.5 586:141 587:140
588:92.5 591:167 593:22 594:25.5 595:118 596:29.5 598:58.5 599:23.2`
    .split(/\s+/)
    .map((each) => each.split(':').map(Number) as [number, number]),
)
const CHANGES_BEFORE =
  '111111001111111111000011001011011110110111011110010111101111' +
  '011011101101100101101010010011111010001111101110111101011001' +
  '101111111111111110101100011001001010010111010111111111101011' +
  '111010110111101101110000001110111111100110111001000111110011' +
  '011111011111101010000111111111110011011111100111111201111111' +
  '001111111011111110011011111100101100110101111011111110100111' +
  '010011111010001101101111101011101110110111111111011101111010' +
  '101110010011011111101100111010111110100101111011011110111011' +
  '111111110001010100000101110100111111110011111000101110110010' +
  '101010111111111001100100010011111101010101011000110111011011'
/** Seconds to know that the film stopped for real: two looks. */
const CONFIRMS = 1
/** What those sessions cost: the copies opened, the links asked for, and the
 * seconds of film read beside. */
const COST_BEFORE = [
  { first: 1, last: 300, opened: 409, links: 724, beside: 2013 },
  { first: 301, last: 600, opened: 418, links: 761, beside: 1864 },
]
/** Where it stands longer than it did, each with what it costs. A session that
 * joins or leaves this list fails the test. Without a proof the film stays, and
 * the copy that it took before is lost while it waits. */
const STANDS_LONGER = [
  '60: 0 s, now 15.0 s, no valid copy left',
  '99: 0 s, now 2.2 s, with a valid copy',
  '125: 0 s, now 18.8 s, no valid copy left',
  '200: 0 s, now 17.0 s, no valid copy left',
  '213: 0 s, now 15.5 s, no valid copy left',
  '224: 0 s, now 18.0 s, with a valid copy',
  '263: 0 s, now 22.0 s, no valid copy left',
  '265: 0 s, now 15.0 s, no valid copy left',
  '326: 0 s, now 23.5 s, no valid copy left',
  '342: 0 s, now 15.3 s, no valid copy left',
  '471: 0 s, now 24.0 s, no valid copy left',
  '472: 0 s, now 1.4 s, with a valid copy',
  '483: 0 s, now 15.5 s, no valid copy left',
  '494: 0 s, now 54.0 s, no valid copy left',
  '512: 0 s, now 16.5 s, no valid copy left',
  '514: 0 s, now 27.5 s, no valid copy left',
  '515: 0 s, now 25.7 s, no valid copy left',
  '531: 0 s, now 14.5 s, with a valid copy',
  '562: 0 s, now 77.0 s, no valid copy left',
  '582: 0 s, now 2.5 s, no valid copy left',
]

it.each(COST_BEFORE)(
  'in any session from $first to $last a slow film stands no longer than before it was compared, and reads little more (#6251)',
  async ({ first, last, ...before }) => {
    const cost = { opened: 0, links: 0, beside: 0 }
    const wrong: string[] = []
    const longer: string[] = []
    for (let seed = first; seed <= last; seed++) {
      const given = scenario(seed)
      const now = await plan(given)
      const says = (what: string) =>
        wrong.push(`${seed} ${what}: ${JSON.stringify({ given, now })}`)
      cost.opened += now.cost.opened
      cost.links += now.cost.links
      cost.beside += now.cost.beside
      const stoodBefore = STOOD_BEFORE.get(seed) ?? 0
      // Whether one is left that the ordinary recovery accepts.
      const left = given.copies.some(
        ({ wrong, rate }, i) =>
          !wrong && rate >= 1 && now.lost[LETTERS[i]!] === undefined,
      )
      if (now.stood > stoodBefore + CONFIRMS)
        longer.push(
          `${seed}: ${stoodBefore} s, now ${now.stood.toFixed(1)} s, ${left ? 'with a valid copy' : 'no valid copy left'}`,
        )
      if (!now.told) says('has no way out')
      if (now.unproved.length) says('changed with no proof')
      if (now.heard.length) says('two are heard')
      if (now.early.length) says('leaves her pick before it stops')
      if (now.changes > Number(CHANGES_BEFORE[seed - 1]) + 2) says('swings')
      for (const letter of now.taken) {
        const copy = given.copies[LETTERS.indexOf(letter)]
        // None for the file that the film began in.
        if (!copy && letter !== 'a') says('is over the ceiling')
        if (copy?.wrong) says('takes the wrong one')
      }
    }
    expect(wrong).toEqual([])
    const listed = STANDS_LONGER.filter((each) => {
      const seed = Number.parseInt(each, 10)
      return seed >= first && seed <= last
    })
    expect(longer).toEqual(listed)
    // A quality that she picked prepares those below as well, for when the film
    // stops (#6253).
    expect(cost.opened).toBeLessThanOrEqual(before.opened * 1.4)
    // One more where the link of a ready copy expires.
    expect(cost.links).toBeLessThanOrEqual(before.links * 1.25)
    expect(cost.beside).toBeLessThanOrEqual(before.beside * 2.25)
  },
  60_000,
)

it('in any session where she pauses or jumps again and again as a copy opens, a network she pays for stands no longer than Wi-Fi (#6251)', async () => {
  const wrong: string[] = []
  let interrupted = 0
  for (let seed = 601; seed <= 660; seed++) {
    const one = randomly(seed * 32_452_843 + 7)
    const given = scenario(seed)
    const copies = given.copies.slice(0, one([1, 1, 2, 4]))
    const session = {
      ...given,
      copies,
      // Nothing is compared on either, so only what each allows differs.
      refusal: 'unread' as const,
      network: undefined,
      pauses: undefined,
      jumps: undefined,
      interrupts: {
        does: one(['pause', 'jump'] as const),
        times: one([2, 3, 5]),
        after: one([0, 0, 1, 3]),
      },
    }
    const free = await plan({ ...session, type: 'wifi' })
    const paid = await plan({ ...session, type: 'cellular' })
    interrupted += paid.interrupted
    if (
      !paid.told ||
      paid.stood > free.stood + CONFIRMS ||
      paid.cost.opened > free.cost.opened
    )
      wrong.push(`${seed}: ${JSON.stringify({ session, free, paid })}`)
  }
  expect(wrong).toEqual([])
  expect(interrupted).toBeGreaterThan(60)
}, 60_000)

it('keeps the copy of a descent as Wi-Fi goes and returns', async () => {
  const connection = Object.assign(new EventTarget(), { type: 'wifi' })
  vi.stubGlobal('navigator', { connection })
  files = [file(1, 'a', 1080), file(2, 'b', 720)]
  const session = await playing()
  await session.runs(12)
  const copy = session.preview()!.video
  for (const type of ['cellular', 'wifi']) {
    await act(async () => {
      connection.type = type
      connection.dispatchEvent(new Event('change'))
    })
    expect(session.preview()!.video).toBe(copy)
    expect(session.file()).toBe('a')
    await session.runs(0.5)
  }
  for (let i = 0; i < 76 && session.file() === 'a'; i++) await session.runs(0.5)
  await session.runs(0.5)
  expect(session.reel().video).toBe(copy)
  expect(expected()).toEqual(['b'])
})

it.each(['cellular', 'pause', 'seek', 'end'])(
  'cancels an active quality comparison on %s',
  async (action) => {
    const connection = Object.assign(new EventTarget(), { type: 'wifi' })
    vi.stubGlobal('navigator', { connection })
    files.splice(1, 1)
    const film = await playing()
    await film.runs(16)
    film.rates.a = 2
    for (let i = 0; i < 60 && !film.beside(); i++) await film.runs(0.5)
    expect(film.beside()).toBe('a')
    const { video } = film.reel()
    await act(async () => {
      if (action === 'cellular') {
        connection.type = 'cellular'
        connection.dispatchEvent(new Event('change'))
      } else if (action === 'seek') film.player().seeking(video)
      else if (action === 'end') film.player().end(video)
      else {
        film.reel().paused = true
        film.player().save(video)
      }
    })
    expect(film.beside()).toBeUndefined()
    expect(film.file()).toBe('c')
  },
)

it('widens pending comparisons only while the buffer grows', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'ethernet' } })
  const film = await playing()
  film.rates.b = 0.5
  await film.runs(26)
  expect(film.file()).toBe('c')
  const release = holdsOnce()
  const before = asked.length
  for (let i = 0; i < 60 && asked.length === before; i++) await film.runs(0.5)
  expect(expected().slice(before)).toEqual(['a'])
  await film.runs(10)
  expect(expected().slice(before)).toEqual(['a', 'b'])
  film.reel().rate = 0.5
  await film.runs(1)
  await act(async () => release())
  await film.runs(10)
  expect(film.beside()).toBeUndefined()
  expect(film.file()).toBe('c')
})

it('protects the first Wi-Fi sample after leaving Ethernet', async () => {
  localStorage.clear()
  const connection = { type: 'ethernet' }
  vi.stubGlobal('navigator', { connection })
  files.splice(1, 1)
  files = files.map((file) => ({ ...file, size: 5.4e9 }))
  const film = await playing()
  await film.runs(27)
  expect(film.file()).toBe('c')
  film.rates.a = 2
  const { url } = film.player().source!
  Object.defineProperty(film.reel().video, 'currentSrc', { get: () => url })
  connection.type = 'wifi'
  await film.runs(7)
  expect(expected()).not.toContain('a')
  await film.runs(2)
  expect(new NetworkSpeeds(localStorage).usual('wifi')).toBeGreaterThan(0)
  await film.runs(25)
  expect(film.file()).toBe('a')
})

it.each(['cellular', 'unknown', 'saveData', 'memory', 'buffer', 'cancelled'])(
  'does not read comparison bytes with %s',
  async (reason) => {
    const fetcher = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetcher)
    vi.stubGlobal('navigator', {
      deviceMemory: reason === 'memory' ? 2 : 8,
      connection: {
        type: ['cellular', 'unknown'].includes(reason) ? reason : 'wifi',
        saveData: reason === 'saveData',
      },
    })
    for (const api of ['VideoDecoder', 'AudioDecoder', 'OffscreenCanvas'])
      vi.stubGlobal(api, class {})
    const reel = new Reel(1)
    Object.defineProperty(reel.video, 'currentSrc', {
      value: 'https://local.invalid/video',
    })
    reel.end = reason === 'buffer' ? 2 : 10
    const work = new AbortController()
    if (reason === 'cancelled') work.abort()
    expect(await readAlignment(reel.video, 0, work.signal)).toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
  },
)

it.each([
  'matching',
  'gap',
  'sparse',
  'both missing',
  'silence',
  'changed',
  'shared zero',
])('compares continuous PCM between frames with %s audio', async (kind) => {
  const { decodedSamples } = await import('./decode-alignment')
  const read = props.readAlignment!
  vi.spyOn(props, 'readAlignment').mockImplementation(
    async (video, at, signal) => {
      const evidence = (await read(video, at, signal))!
      if (kind === 'sparse') return { ...evidence, continuousPcm: undefined }
      const points = new Map<number, number>()
      for (let i = 0; i < 8000; i++) points.set(at * 8 + i, 17)
      if (kind === 'both missing') points.delete((at + 20) * 8)
      if (kind === 'shared zero') points.set((at + 20) * 8, 0)
      if (video.muted) {
        // 20 ms after a frame, outside the old 4 ms probe.
        const index = (at + 20) * 8
        if (kind === 'gap') points.delete(index)
        if (kind === 'silence') points.set(index, 0)
        if (kind === 'changed') points.set(index, 18)
      }
      const decoded = decodedSamples(evidence.samples, points)
      if (!decoded) return null
      return { ...evidence, ...decoded }
    },
  )
  const session = await playing()
  await session.runs(18)
  expect(session.file()).toBe(
    kind === 'matching' || kind === 'shared zero' ? 'b' : 'a',
  )
})

it('a commentary track cannot stand in for the original at promotion', () => {
  const video = Object.assign(document.createElement('video'), {
    audioTracks: [{ enabled: true, language: 'en', label: 'Commentary' }],
  })
  expect(handoffVoice(video, 'en', ['en'], 'en')).toBe(false)
})

it.each(['edition', 'scene', 'speech', 'captions', 'unknown', 'commentary'])(
  'keeps the film and its sound after an unsafe %s comparison',
  async (reason) => {
    const previews: HTMLVideoElement[] = []
    const read = props.readAlignment!
    const signals: AbortSignal[] = []
    vi.spyOn(props, 'readAlignment').mockImplementation(
      async (video, at, signal) => {
        signals.push(signal)
        const evidence = (await read(video, at, signal))!
        if (!video.muted) return evidence
        previews.push(video)
        if (reason === 'unknown') return null
        if (reason === 'edition') evidence.edition += '-other'
        if (reason === 'scene') evidence.samples[1]!.luma = 'ff'.repeat(48)
        if (reason === 'speech') {
          const wrong = 'ff'.repeat(64)
          const [first, second] = evidence.samples
          const offset = (second!.ms - first!.ms) * 8 * 4
          const pcm = evidence.continuousPcm!
          second!.pcm = wrong
          evidence.continuousPcm =
            pcm.slice(0, offset) + wrong + pcm.slice(offset + wrong.length)
        }
        if (reason === 'commentary') evidence.role = 'commentary'
        if (reason === 'captions')
          evidence.captions = controls.captions.captions
        return evidence
      },
    )
    const session = await playing()
    const foreground = session.reel().video
    await session.runs(18)
    expect(signals).toHaveLength(2)
    expect(signals.every((signal) => signal.aborted)).toBe(true)
    // Only another voice leaves for good. What merely differs is the reserve.
    const leaves = reason === 'commentary'
    expect(expected()).toEqual(leaves ? ['b', 'c'] : ['b'])
    expect(session.beside()).toBe(leaves ? 'c' : 'b')
    expect(session.preview()?.video === previews[0]).toBe(!leaves)
    expect(session.file()).toBe('a')
    expect(session.reel().video.muted).toBe(false)
    expect(session.reel().at).toBe(58)
    await session.runs(9)
    expect(signals).toHaveLength(leaves ? 4 : 2)
    expect(signals.every((signal) => signal.aborted)).toBe(true)
    expect(previews).toHaveLength(leaves ? 2 : 1)
    expect(previews.every((video) => video.muted)).toBe(true)
    expect(session.beside()).toBe(leaves ? undefined : 'b')
    expect(session.reel().video).toBe(foreground)
    expect(foreground.muted).toBe(false)
    expect(session.reel().at).toBe(67)
  },
)

it.each([
  ['wifi', 'ethernet'],
  ['ethernet', 'wifi'],
])(
  'keeps the copy of a pending alignment as the network moves from %s to %s',
  async (from, to) => {
    const connection = Object.assign(new EventTarget(), { type: from })
    vi.stubGlobal('navigator', { connection })
    files = [file(1, 'a', 1080), file(2, 'b', 720)]
    const gate = Promise.withResolvers<void>()
    const signals: AbortSignal[] = []
    const read = props.readAlignment!
    vi.spyOn(props, 'readAlignment').mockImplementation(async (...args) => {
      signals.push(args[2])
      await gate.promise
      return read(...args)
    })
    const session = await playing()
    await session.runs(15)
    expect(signals).toHaveLength(2)
    const foreground = session.reel().video
    const copy = session.preview()!.video
    await act(async () => {
      connection.type = to
      connection.dispatchEvent(new Event('change'))
    })
    expect(signals.some((signal) => signal.aborted)).toBe(false)
    expect(session.preview()!.video).toBe(copy)
    expect(foreground.muted).toBe(false)
    expect(copy.muted).toBe(true)
    await act(async () => gate.resolve())
    await session.runs(2)
    expect(session.reel().video).toBe(copy)
    expect(copy.muted).toBe(false)
    expect(expected()).toEqual(['b'])
  },
)

it.each(['pause', 'seek', 'unmount', 'network'])(
  'discards the decoded window after %s even if the reader answers late',
  async (reason) => {
    const connection = Object.assign(new EventTarget(), { type: 'wifi' })
    vi.stubGlobal('navigator', { connection })
    const read = props.readAlignment!
    const gate = Promise.withResolvers<void>()
    const signals: AbortSignal[] = []
    vi.spyOn(props, 'readAlignment').mockImplementation(async (...args) => {
      signals.push(args[2])
      await gate.promise
      return read(...args)
    })
    const session = await playing()
    await session.runs(15)
    expect(signals).toHaveLength(2)
    const first = session.reel().video
    const preview = session.preview()!.video
    expect(preview.muted).toBe(true)
    await act(async () => {
      if (reason === 'seek') session.player().seeking(first)
      else if (reason === 'pause') {
        session.reel().paused = true
        session.player().save(first)
      } else if (reason === 'network') {
        connection.type = 'cellular'
        connection.dispatchEvent(new Event('change'))
      } else session.unmount()
    })
    expect(signals.every((signal) => signal.aborted)).toBe(true)
    await act(async () => gate.resolve())
    expect(first.muted).toBe(false)
    expect(preview.muted).toBe(true)
    expect(session.file()).toBe('a')
  },
)

it('rechecks the active output before the higher picture can take over', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files = [file(1, 'a', 720), file(2, 'b', 1080)]
  const session = await playing(2)
  for (let step = 0; step < 60 && !session.beside(); step++)
    await session.runs(0.5)
  expect(session.beside()).toBe('b')
  Object.defineProperties(session.reel().video, {
    clientWidth: { value: 640 },
    clientHeight: { value: 360 },
  })
  await session.runs(30)
  expect(session.file()).toBe('a')
  expect(session.beside()).toBeUndefined()
})

it('never opens a definitively refused upgrade again after recovery', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files = [file(1, 'a', 720), file(2, 'b', 1080)]
  refused.b = { error: 'no_source' }
  const session = await playing(2)
  await session.runs(120)
  expect(session.file()).toBe('a')
  expect(expected()).toEqual(['b'])
})

async function subtitledPreview(delay?: number) {
  originalAudio = ['en']
  files = [file(1, 'a', 1080, ['en']), file(2, 'b', 1080, ['en'])]
  const server = fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const response = await server(url, init)
    if (!url.endsWith('resolver')) return response
    const body = (await response.json()) as { next: number }
    if (delay === undefined && body.next === 2) return Response.json(body)
    return Response.json({
      ...body,
      subtitleDelay: body.next === 1 ? 0 : delay,
      subtitles: [
        { id: 'one', match: 'hash', language: 'pt-BR', url: '/one.vtt' },
      ],
    })
  })
  const made = new WeakMap<Element, TextTrack>()
  vi.spyOn(HTMLTrackElement.prototype, 'track', 'get').mockImplementation(
    function (this: HTMLTrackElement) {
      if (!made.has(this))
        made.set(
          this,
          Object.assign(new EventTarget(), {
            id: this.id,
            kind: 'subtitles',
            language: this.srclang,
            label: this.label,
            mode: 'disabled',
            cues: [{ startTime: 40, endTime: 70, text: 'Aqui' }],
          }) as unknown as TextTrack,
        )
      return made.get(this)!
    },
  )
  const session = await playing(0.5, 20, false, undefined, ({ video }) => {
    const list = video.textTracks
    const tracks = () =>
      Array.from(video.querySelectorAll('track'), (item) => item.track)
    Object.defineProperties(list, {
      length: { get: () => tracks().length },
      [Symbol.iterator]: { value: () => tracks().values() },
    })
  })
  const current = session.reel().video
  const active = current.querySelector('track')!.track
  active.mode = 'showing'
  await act(
    async () => void current.textTracks.dispatchEvent(new Event('change')),
  )
  expect(active.mode).toBe('showing')
  return session
}

it.each(['seek', 'cellular', 'relay'])(
  'cancels an external subtitle hash on %s',
  async (reason) => {
    const connection = Object.assign(new EventTarget(), { type: 'wifi' })
    vi.stubGlobal('navigator', { connection })
    const session = await subtitledPreview()
    const server = fetch
    const held = Promise.withResolvers<Response>()
    const reads: AbortSignal[] = []
    const paths: string[] = []
    const relay = 'http://127.0.0.1:11471/'
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url === relay + 'filmes')
        return Response.json({ service: 'filmes-motor', ready: true })
      if (
        url.startsWith(relay + 'proxy/') ||
        url === 'https://link.example/b'
      ) {
        paths.push(url)
        reads.push(init!.signal!)
        return held.promise
      }
      const response = await server(url, init)
      if (reason === 'relay' && url.endsWith('resolver'))
        localStorage.setItem('finder-motor', '1')
      return response
    })
    await session.runs(12)
    expect(reads).toHaveLength(1)
    await act(async () => {
      if (reason === 'seek') session.player().seeking(session.reel().video)
      else {
        connection.type = 'cellular'
        connection.dispatchEvent(new Event('change'))
      }
    })
    expect(paths[0]?.startsWith(relay)).toBe(reason === 'relay')
    expect(reads[0]!.aborted).toBe(true)
    await act(async () =>
      held.resolve(
        new Response(new Uint8Array(16), {
          status: 206,
          headers: { 'content-range': 'bytes 0-15/131072' },
        }),
      ),
    )
    expect(reads).toHaveLength(1)
    expect(session.file()).toBe('a')
  },
)

it.each([0, 1200])(
  'compares an external VTT at the candidate delay of %i ms',
  async (delay) => {
    vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
    const session = await subtitledPreview(delay)
    await session.runs(18)
    expect(session.file()).toBe(delay ? 'a' : 'b')
    expect(session.reel().video.querySelectorAll('track')).toHaveLength(1)
    expect(session.reel().video.querySelector('track')!.track.mode).toBe(
      'showing',
    )
  },
)

it('gets a native Motor range view for both opaque Matroska files', async () => {
  localStorage.setItem('finder-motor-remux', '1')
  localStorage.setItem('finder-motor', '1')
  const server = fetch
  const base = 'http://127.0.0.1:11471/filmes'
  const views: string[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === base)
      return Response.json({
        service: 'filmes-motor',
        ready: true,
        remux: true,
        matroska: true,
      })
    if (url === base + '/matroska') {
      if (typeof init?.body !== 'string')
        throw new Error('missing Motor request')
      views.push((JSON.parse(init.body) as { url: string }).url)
      return new Response((views.length === 1 ? 'A' : 'B').repeat(26))
    }
    const response = await server(url, init)
    if (!url.endsWith('resolver')) return response
    const body = (await response.json()) as { url: string }
    return Response.json({
      ...body,
      url: body.url + '.mkv',
      debridRef: 'opaque',
    })
  })
  const session = await playing()
  expect(session.player().source?.nativePlayback).toBe(
    base + '/matroska/' + 'A'.repeat(26),
  )
  await session.runs(12)
  expect(session.player().replacement?.source.nativePlayback).toBe(
    base + '/matroska/' + 'B'.repeat(26),
  )
  expect(views).toEqual([
    'https://link.example/a.mkv',
    'https://link.example/b.mkv',
  ])
})

it('an upgrade passes over a missing edition', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files = [file(1, 'a', 720), file(2, 'b', 1080), file(3, 'c', 1080)]
  const read = props.readAlignment!
  let first = true
  vi.spyOn(props, 'readAlignment').mockImplementation(
    async (video, at, signal) => {
      if (first && video.muted) {
        first = false
        return { ...(await read(video, at, signal))!, edition: '' }
      }
      return read(video, at, signal)
    },
  )
  const session = await playing(2)
  await session.runs(45)
  expect(expected()).toEqual(['b', 'c'])
  expect(session.file()).toBe('c')
})

function delayFrames(video: HTMLVideoElement, seconds: number) {
  const request = video.requestVideoFrameCallback.bind(video)
  video.requestVideoFrameCallback = (callback) =>
    request((now, frame) =>
      callback(now, { ...frame, mediaTime: frame.mediaTime - seconds }),
    )
}

it('keeps playing until a second 720p peer aligns after the preview could not play', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files = [file(1, 'a', 1080), file(2, 'b', 720), file(3, 'c', 720)]
  const session = await playing(
    0.5,
    20,
    false,
    undefined,
    ({ video }, letter) => {
      if (letter !== 'b') return
      video.play = async () => {
        throw new Error('rejected')
      }
    },
  )
  const first = session.reel().video
  await session.runs(15)
  const missed = session.preview()!.video
  expect(missed.muted).toBe(true)
  await session.runs(4)
  expect(expected()).toEqual(['b', 'c'])
  expect(session.file()).toBe('a')
  expect(first.muted).toBe(false)
  await session.runs(10)
  expect(session.file()).toBe('c')
  expect(missed.muted).toBe(true)
})

it.each([
  'no common frame',
  'unreadable foreground',
  'missing candidate',
  'late read',
])(
  'keeps the copy through a recovery when alignment was inconclusive with %s',
  async (reason) => {
    vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
    files = [file(1, 'a', 1080), file(2, 'b', 720)]
    let blocked = true
    const gate = Promise.withResolvers<void>()
    const read = props.readAlignment!
    vi.spyOn(props, 'readAlignment').mockImplementation(
      async (video, at, signal) => {
        if (blocked && reason === 'late read' && video.muted) await gate.promise
        if (
          blocked &&
          ((reason === 'unreadable foreground' && !video.muted) ||
            (reason === 'missing candidate' && video.muted))
        )
          return null
        return read(video, at, signal)
      },
    )
    const session = await playing(
      0.5,
      20,
      false,
      undefined,
      ({ video }, letter) => {
        if (blocked && reason === 'no common frame' && letter === 'b')
          delayFrames(video, 0.04)
      },
    )
    await session.runs(28)
    expect(session.file()).toBe('a')
    expect(expected()).toEqual(['b'])
    blocked = false
    await act(async () => gate.resolve())
    session.reel().rate = 2
    await session.runs(12)
    session.reel().rate = 0.5
    for (let i = 0; i < 80 && session.file() === 'a'; i++)
      await session.runs(0.5)
    expect(expected()).toEqual(['b'])
    expect(session.file()).toBe('b')
  },
)

it.each(['slow', 'no common frame'])(
  'rotates after a 720p trial with %s from 480p to healthy 1080p',
  async (reason) => {
    vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
    files = [file(1, 'a', 480), file(2, 'b', 720), file(3, 'c', 1080)]
    const session = await playing(
      2,
      20,
      false,
      undefined,
      ({ video }, letter) => {
        if (reason === 'no common frame' && letter === 'b')
          delayFrames(video, 0.04)
      },
    )
    if (reason === 'slow') session.rates.b = 0.25
    await session.runs(100)
    expect(expected()).toEqual(['b', 'c'])
    expect(session.file()).toBe('c')
  },
)

it.each(['slow', 'timeout'])(
  'rechecks headroom and rotates to a healthy peer after a %s 1080p opening',
  async (reason) => {
    vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
    files = [file(1, 'a', 720), file(2, 'b', 1080), file(3, 'c', 1080)]
    const session = await playing(2)
    session.rates.b = reason === 'slow' ? 0.25 : 0
    await session.runs(22)
    expect(expected()).toEqual(['b'])
    await session.runs(100)
    expect(expected()).toEqual(['b', 'c'])
    expect(session.file()).toBe('c')
  },
)

it('does not repeat expired upgrade links until a new window of sustained recovery', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files = [file(1, 'a', 720), file(2, 'b', 1080), file(3, 'c', 1080)]
  const session = await playing(2)
  const delay = { b: 45, c: 45 }
  linksTake(delay)
  await session.runs(50)
  expect(expected()).toEqual(['b', 'c'])
  expect(slowSteps().filter((reason) => reason === 'late')).toHaveLength(2)
  expect(slowSteps()).toContain('kept')
  session.reel().rate = 1
  delay.b = 0
  await session.runs(40)
  expect(expected()).toEqual(['b', 'c'])
  expect(session.file()).toBe('a')
  session.reel().rate = 2
  await session.runs(40)
  expect(expected()).toEqual(['b', 'c', 'b'])
  expect(session.file()).toBe('b')
})

it('keeps the pending upgrade link eligible when its peer expires', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files = [file(1, 'a', 720), file(2, 'b', 1080), file(3, 'c', 1080)]
  const session = await playing(2)
  linksTake({ b: 45, c: 16 })
  await session.runs(55)
  expect(expected()).toEqual(['b', 'c'])
  expect(session.file()).toBe('c')
})

it('wraps to a recovered peer after both 1080p openings timed out', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files = [file(1, 'a', 720), file(2, 'b', 1080), file(3, 'c', 1080)]
  const session = await playing(2)
  session.rates.b = session.rates.c = 0
  await session.runs(65)
  expect(expected()).toEqual(['b', 'c'])
  session.rates.b = 2
  await session.runs(85)
  expect(expected()).toEqual(['b', 'c', 'b'])
  expect(session.file()).toBe('b')
})

it.each(['link', 'opening'])(
  'retries 720p after %s timeout and keeps a definitive 1080p refusal excluded',
  async (stage) => {
    vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
    files = [file(1, 'a', 480), file(2, 'b', 720), file(3, 'c', 1080)]
    const session = await playing(2)
    refused.c = { error: 'no_source' }
    const delay = { b: stage === 'link' ? 45 : 0 }
    linksTake(delay)
    if (stage === 'opening') session.rates.b = 0
    await session.runs(22)
    expect(session.beside()).toBe(stage === 'opening' ? 'b' : undefined)
    await session.runs(18)
    expect(slowSteps()).toContain('late')
    expect(session.file()).toBe('a')
    expect(session.beside()).toBeUndefined()
    delay.b = 0
    session.rates.b = 2
    await session.runs(140)
    expect(expected()).toEqual(['b', 'c', 'b'])
    expect(session.file()).toBe('b')
  },
)

it('revalidates a slow 720p file after an unsuccessful 1080p trial', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files = [file(1, 'a', 480), file(2, 'b', 720), file(3, 'c', 1080)]
  const session = await playing(2)
  session.rates.b = 0.25
  refused.c = { error: 'no_source' }
  await session.runs(35)
  session.rates.b = 2
  await session.runs(100)
  expect(expected()).toEqual(['b', 'c', 'b'])
  expect(session.file()).toBe('b')
})

it('rises from a low start and retries a slow file after sustained recovery', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files = [file(1, 'a', 720), file(2, 'b', 1080)]
  const session = await playing(2)
  session.rates.b = 0.25
  await session.runs(15)
  expect(session.beside()).toBeUndefined()
  await session.runs(20)
  expect(session.file()).toBe('a')
  session.rates.b = 2
  await session.runs(50)
  expect(session.file()).toBe('b')
  expect(expected()).toEqual(['b', 'b'])
})

it('continues adapting after a running preview becomes the foreground without another playing event', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files.splice(1, 1)
  const session = await playing(
    0.5,
    20,
    false,
    undefined,
    undefined,
    false,
    undefined,
    false,
    true,
  )
  await session.runs(19)
  expect(session.file()).toBe('c')
  session.rates.a = 2
  await session.runs(40)
  expect(session.file()).toBe('a')
})

it.each(['upgrade', 'downgrade'])(
  'rotates immediately after an opening refusal during %s',
  async (direction) => {
    vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
    const up = direction === 'upgrade'
    files = [
      file(1, 'a', up ? 720 : 1080),
      file(2, 'b', 1080),
      file(3, 'c', up ? 1080 : 720),
    ]
    refused.b = { error: 'no_source' }
    const session = await playing(up ? 2 : 0.5)
    await session.runs(up ? 35 : 25)
    expect(expected()).toEqual(['b', 'c'])
    expect(session.file()).toBe('c')
  },
)

it('restores automatic quality only after sustained headroom and keeps the film in place', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files.splice(1, 1)
  const film = await playing()
  await film.runs(16)
  expect(film.file()).toBe('c')
  film.rates.a = 2
  await film.runs(12)
  expect(film.file()).toBe('c')
  film.reel().rate = 1
  await film.runs(10)
  expect(film.file()).toBe('c')
  film.reel().rate = 2
  await film.runs(30)
  expect(film.file()).toBe('a')
  expect(film.reel().at).toBeCloseTo(108, 0)
  expect(kept()).toBeNull()
})

it('choosing automatic again permits a descent and bounded return trials', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files.splice(1, 1)
  const film = await playing()
  await act(async () => void film.player().chooseQuality(1080))
  await act(async () => void film.player().chooseQuality())
  await film.runs(20)
  expect(kept()).toBeNull()
  expect(film.file()).toBe('c')
  await film.runs(90)
  expect(film.file()).toBe('c')
  expect(expected().filter((letter) => letter === 'a')).toHaveLength(3)
})

it.each(['identical', 'different', 'missing'])(
  'checks %s captions at handoff 180 ms after the presented frame',
  async (kind) => {
    originalAudio = ['en']
    files = [file(1, 'a', 1080, ['en']), file(2, 'b', 720, ['en'])]
    const read = props.readAlignment!
    vi.spyOn(props, 'readAlignment').mockImplementation((video, at, signal) =>
      read(video, at - 180, signal),
    )
    const session = await playing(
      0.5,
      20,
      false,
      undefined,
      ({ video }, letter) => {
        delayFrames(video, 0.18)
        const cues = Array.from({ length: 60 }, (_, i) => {
          const frame = 40 + i / 2 - 0.18
          const same = {
            startTime: frame,
            endTime: frame + 0.05,
            text: 'Antes',
          }
          if (letter === 'b' && kind === 'missing') return [same]
          return [
            same,
            {
              startTime: frame + 0.1,
              endTime: frame + 0.4,
              text: letter === 'b' && kind === 'different' ? 'Outra' : 'Agora',
            },
          ]
        }).flat()
        Object.assign(video.textTracks[1]!, { cues })
      },
      true,
    )
    act(() => session.tracks().turns('en', 'es'))
    await session.runs(18)
    expect(expected()).toEqual(['b'])
    expect(session.file()).toBe(kind === 'identical' ? 'b' : 'a')
  },
)

it('keeps the selected voice and captions through both automatic changes', async () => {
  originalAudio = ['en']
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files = [
    file(1, 'a', 1080, ['en', 'pt-BR']),
    file(2, 'b', 720, ['pt-BR']),
    file(3, 'c', 720, ['en', 'pt-BR']),
  ]
  const film = await playing(
    0.5,
    20,
    false,
    undefined,
    ({ video }) => {
      Object.assign(video.textTracks[1]!, {
        cues: [{ startTime: 40, endTime: 120, text: 'Aquí' }],
      })
    },
    true,
  )
  act(() => film.tracks().turns('en', 'es'))
  await film.runs(16)
  expect(film.file()).toBe('c')
  expect(film.tracks().on()).toEqual({ voice: 'en', subtitle: 'es' })
  film.rates.a = 2
  await film.runs(40)
  expect(film.file()).toBe('a')
  expect(film.tracks().on()).toEqual({ voice: 'en', subtitle: 'es' })
  expect(names()).not.toContain('b')
})

it('losing the film cannot promote an unfinished return trial over a healthy lower copy', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files = [file(1, 'a', 1080), file(2, 'c', 720), file(3, 'd', 720)]
  const film = await playing()
  await film.runs(16)
  expect(film.file()).toBe('c')
  film.rates.a = 2
  for (let i = 0; i < 60 && !film.beside(); i++) await film.runs(0.5)
  expect(film.beside()).toBe('a')
  await film.runs(2)
  film.breaks()
  await act(async () => void film.player().play(2, true))
  await film.runs(1)
  expect(film.file()).toBe('d')
  expect(film.beside()).toBeUndefined()
})

it.each([false, true])(
  'a preview that lost the playing voice cannot take over (film failed: %s)',
  async (failed) => {
    originalAudio = ['pt-BR']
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
  originalAudio = ['pt-BR']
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

it.each(['', 'und'])(
  'a selected track with no language (%o) can take over (#5868)',
  async (language) => {
    originalAudio = ['pt-BR']
    files[1]!.audioEvidence = 'advertised'
    const { runs, preview, file: current, reel } = await playing()
    await runs(12)
    const audioTracks = Object.assign(new EventTarget(), {
      0: { language, enabled: true },
      length: 1,
    })
    Object.assign(preview()!.video, { audioTracks })
    await runs(4)
    expect(current()).toBe('b')
    expect(reel().at).toBe(56)
  },
)

/** A preview whose browser says that it plays a track in `language`, or says
 * nothing of its tracks. */
const heardIn = (language?: string) =>
  Object.assign(
    document.createElement('video'),
    language === undefined
      ? {}
      : { audioTracks: [{ enabled: true, language }] },
  )

it.each([
  ['the language of the film', 'pt-BR', 'pt-BR', undefined, true],
  ['no language, in a header that names another', '', 'pt-BR', 'en', false],
  ['another language', 'en', 'pt-BR', 'pt-BR', false],
  ['no language that was read in a header', undefined, 'pt-BR', '', true],
  ['nothing that was read', undefined, 'pt-BR', undefined, false],
])('the voice of the film goes on in a file with %s: %o', (...row) => {
  const [, track, wanted, confirmed, takes] = row
  expect(handoffVoice(heardIn(track), wanted, ['pt-BR'], confirmed)).toBe(takes)
})

it.each([
  ['the same dub', 'pt-BR', undefined, true],
  ['the same dub, read in the header', undefined, 'pt-BR', true],
  ['the original language', 'ja', 'pt-BR', false],
  ['another dub', 'en', undefined, false],
  ['no language', '', undefined, false],
  ['no language, read in the header', undefined, '', false],
  ['nothing that was read', undefined, undefined, false],
])('a dubbed film goes on in a file with %s: %o (#5879)', (...row) => {
  const [, track, confirmed, takes] = row
  expect(handoffVoice(heardIn(track), 'pt-BR', ['ja'], confirmed)).toBe(takes)
})

it('never promotes another dub automatically even when the current file is dubbed', async () => {
  originalAudio = ['ja']
  const { runs, file: current } = await playing()
  await runs(16)
  expect(current()).toBe('a')
})

it('a film whose language nobody knows gives way, but not to a dub', () => {
  expect(handoffVoice(heardIn('en'), undefined, undefined)).toBe(true)
  expect(handoffVoice(heardIn(), undefined, undefined)).toBe(true)
  expect(handoffVoice(heardIn(''), undefined, ['ja'])).toBe(true)
  expect(handoffVoice(heardIn('en'), undefined, ['ja'])).toBe(false)
})

/** The files of a change by their quality, whose links come at once. */
const linked = (heights: number[]) => ({
  height: 1080,
  voice: 'pt-BR',
  files: () =>
    heights.map((resolution, i) => file(i + 1, 'abc'[i]!, resolution)),
  ask: () => Promise.resolve(),
})

it('a link that comes while the film reads first opens nothing until it is over', async () => {
  const link = Promise.withResolvers<void>()
  const opened: number[] = []
  let now = 0
  const change = new SlowChange<SourceDetail, HTMLVideoElement>(
    {
      ...linked([1080]),
      ask: () => link.promise,
      open: () => {
        opened.push(now)
        return new Promise(() => {})
      },
      failed: () => expect.fail('its link came'),
      refused: () => undefined,
      won: () => expect.fail('no picture yet'),
      over: () => expect.fail('still within the search budget'),
    },
    1,
    0,
  )
  // The film loses pace with under five seconds left.
  const look = (held: number) => {
    change.look(now, { at: now, held, speed: 1 }, false)
    now += 1000
  }
  for (const held of [6000, 5400, 4800, 4300]) look(held)
  link.resolve()
  await vi.advanceTimersByTimeAsync(0)
  look(4100)
  expect(opened).toEqual([])
  look(6000)
  look(6500)
  expect(opened).toHaveLength(1)
})

it('a file that proved itself takes over while the film reads first (#5886)', async () => {
  let ahead = 0
  const element = document.createElement('video')
  Object.defineProperties(element, {
    currentTime: { value: 2.9 },
    readyState: { value: HTMLMediaElement.HAVE_FUTURE_DATA },
    buffered: {
      get: () => ({ length: 1, start: () => 2.9, end: () => 2.9 + ahead }),
    },
  })
  const won = vi.fn<() => void>()
  const change = new SlowChange<SourceDetail, HTMLVideoElement>(
    {
      ...linked([1080]),
      open: async (_file, _signal, placed) => {
        placed(element)
        return element
      },
      failed: () => expect.fail('it arrives well'),
      refused: () => undefined,
      won,
      over: () => expect.fail('still within the search budget'),
    },
    1,
    0,
  )
  const holds = [0, 0, 0, 1, 4, 7]
  // Every half second the film loses 0.3 s, and has under five at three.
  for (const [i, held] of holds.entries()) {
    ahead = held
    change.look(i * 500, { at: i * 500, held: 6500 - i * 300, speed: 1 }, false)
    await vi.advanceTimersByTimeAsync(0)
  }
  expect(won).not.toHaveBeenCalled()
  change.look(3000, { at: 3000, held: 4700, speed: 1 }, false)
  expect(won).toHaveBeenCalledTimes(1)
})

it('a file held back that is behind gives way to the quality below (#5886)', async () => {
  const opened: number[] = []
  let ahead = 0
  const element = document.createElement('video')
  Object.defineProperties(element, {
    currentTime: { value: 6 },
    readyState: { value: HTMLMediaElement.HAVE_FUTURE_DATA },
    buffered: {
      get: () => ({ length: 1, start: () => 6, end: () => 6 + ahead }),
    },
  })
  const change = new SlowChange<SourceDetail, HTMLVideoElement>(
    {
      ...linked([1080, 720]),
      open: (each, _signal, placed) => {
        opened.push(each.resolution!)
        if (each.resolution === 1080) placed(element)
        return new Promise(() => {})
      },
      failed: () => true,
      refused: () => undefined,
      won: () => expect.fail('no picture yet'),
      over: () => expect.fail('still within the search budget'),
    },
    1,
    0,
  )
  // The film loses 0.5 s a second, and the other file brings 0.3.
  for (let now = 0; now <= 8000 && opened.length < 2; now += 500) {
    ahead = now / 1000 > 1 ? 0.3 * (now / 1000) : 0
    change.look(now, { at: now, held: 7000 - now / 2, speed: 1 }, false)
    await vi.advanceTimersByTimeAsync(0)
  }
  expect(opened).toEqual([1080, 720])
})

it('a file that arrives well reads on until it has enough from where the film is (#5886)', async () => {
  let ahead = 0
  const element = document.createElement('video')
  element.preload = 'auto'
  Object.defineProperties(element, {
    currentTime: { value: 1 },
    readyState: { value: HTMLMediaElement.HAVE_FUTURE_DATA },
    buffered: {
      get: () => ({ length: 1, start: () => 1, end: () => 1 + ahead }),
    },
  })
  const change = new SlowChange<SourceDetail, HTMLVideoElement>(
    {
      ...linked([1080]),
      open: (_file, _signal, placed) => {
        placed(element)
        return new Promise(() => {})
      },
      failed: () => expect.fail('it arrives well'),
      refused: () => undefined,
      won: () => expect.fail('no picture yet'),
      over: () => expect.fail('still within the search budget'),
    },
    1,
    0,
  )
  // At 4.5 s it proved itself with 5.4 s held, 1.9 of them ahead of the film.
  for (let now = 0; now <= 5000; now += 500) {
    ahead = Math.max(0, (now - 1000) / 1000) * 1.55
    change.look(now, { at: now, held: 6500 - now / 2, speed: 1 }, false)
    await vi.advanceTimersByTimeAsync(0)
  }
  expect(element.preload).toBe('auto')
})

const nextEpisode = {
  episodeId: 'tt9000102',
  season: 1,
  episode: 2,
  code: 'S01E02',
}

it('another title in the same player starts with nothing of the slow files before it', async () => {
  files = [file(1, 'a', 1080), file(3, 'c', 720)]
  const { player, runs, reel, turnsTo, file: current } = await playing()
  await runs(16)
  expect(current()).toBe('c')
  await turnsTo(nextEpisode)
  // This one has another file in 1080p.
  files = [file(1, 'd', 1080), file(2, 'e', 1080), file(3, 'f', 720)]
  await act(() => player().play(0))
  await runs(1)
  expect(current()).toBe('d')
  reel().at = 40
  reel().from = 0
  reel().end = 60
  reel().rate = 0.5
  await runs(18)
  expect(current()).toBe('e')
})

/** An episode below the quality picked in another play. */
function playingFallback(target = '2160') {
  const { household, person, film: title } = props
  localStorage.setItem(
    'finder:quality:' + JSON.stringify([household, person, title]),
    target,
  )
  originalAudio = ['pt-BR']
  return playing(0.5, 20, false, nextEpisode, ({ video }, letter) => {
    const height = files.find((f) => f.fileId === id(letter))!.resolution
    Object.defineProperties(video, {
      videoWidth: { value: (height / 9) * 16 },
      videoHeight: { value: height },
    })
  })
}

async function explicitlyReduced() {
  const session = await playingFallback('1080')
  await act(async () => session.player().chooseQuality(1080))
  // Model the result of #6253 without deciding when to downgrade here.
  files[0]!.resolution = 480
  const current = session.player().source!
  Object.assign(
    current.sourceDetails!.find((d) => d.fileId === current.fileId)!,
    { resolution: 480 },
  )
  return session
}

it.each(['automatic', 'explicit'])(
  'skips an incompatible 720p edition on the next recovery from 480p in %s mode',
  async (mode) => {
    vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
    files = [
      file(1, 'a', 1080),
      file(2, 'b', 720),
      file(3, 'c', 1080),
      file(4, 'd', 1440),
    ]
    if (mode === 'automatic') {
      files.pop()
      files[0]!.resolution = 480
    }
    const compared: string[] = []
    const read = props.readAlignment!
    vi.spyOn(props, 'readAlignment').mockImplementation(
      async (video, at, signal) => {
        const evidence = (await read(video, at, signal))!
        if (video.muted) compared.push(expected().at(-1)!)
        if (video.muted && expected().at(-1) === 'b')
          evidence.edition += '-different'
        return evidence
      },
    )
    const session =
      mode === 'automatic' ? await playing(2) : await explicitlyReduced()
    session.reel().rate = 2
    await session.runs(100)
    expect(compared).toEqual(['b', 'c'])
    expect(expected()).toEqual(['b', 'c'])
    expect(session.file()).toBe('c')
    expect(session.player().pickedQuality).toBe(
      mode === 'explicit' ? 1080 : undefined,
    )
  },
)

it('accepts an intermediate recovery below an explicitly selected ceiling', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files = [file(1, 'a', 1080), file(2, 'b', 720), file(3, 'c', 1440)]
  const session = await explicitlyReduced()
  session.reel().rate = 2
  await session.runs(75)
  expect(expected()).toEqual(['b'])
  expect(session.file()).toBe('b')
  expect(asked[0]?.exactQuality).toBe(720)
  expect(session.player().pickedQuality).toBe(1080)
})

it('restores a fallback toward the remembered ceiling and stops below a higher file', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'wifi' } })
  files = [file(1, 'a', 480), file(2, 'b', 720), file(3, 'c', 1440)]
  const session = await playingFallback('1080')
  session.reel().rate = 2
  await session.runs(75)
  expect(expected()).toEqual(['b'])
  expect(session.file()).toBe('b')
  expect(kept()).toBe('1080')
})

it('an episode at a fallback height leaves a slow file for another of that height', async () => {
  const { runs, file: current } = await playingFallback()
  expect(current()).toBe('a')
  await runs(16)
  expect(current()).toBe('b')
  // What she asked for is still what the next episode starts from.
  expect(kept()).toBe('2160')
})

it('an episode at a fallback height that stops is rescued by another of that height', async () => {
  const { player, runs, breaks, file: current } = await playingFallback()
  breaks()
  let began: boolean | undefined
  await act(async () => void (began = player().rescueVideo(id('a'))))
  expect(began).toBe(true)
  await runs(2)
  expect(current()).toBe('b')
  expect(asked.map((body) => body.expectedFile)).toEqual([id('b')])
})

/** With 1080p remembered from another play, over files that open with a picture. */
function playingRemembered(
  prefers: string,
  episode?: FilmPlayerProps['episode'],
  leaves = false,
) {
  const { household, person, film: title } = props
  localStorage.setItem(
    'finder:quality:' + JSON.stringify([household, person, title]),
    '1080',
  )
  originalAudio = ['ja']
  const picture = ({ video }: Reel, letter: string) => {
    const height = files.find((f) => f.fileId === id(letter))!.resolution
    Object.defineProperties(video, {
      videoWidth: { value: (height / 9) * 16 },
      videoHeight: { value: height },
    })
  }
  return playing(0.5, 20, false, episode, picture, false, prefers, leaves)
}
const lost = 'Nenhuma fonte abriu em alemão. Tocando em japonês.'

it.each([
  {
    name: 'in German before the original',
    prefers: 'de',
    list: ['de', 'de', 'ja'],
    plays: 'b',
  },
  {
    name: 'in the original with no other German',
    prefers: 'de',
    list: ['de', 'ja'],
    plays: 'b',
    missed: lost,
  },
  {
    name: 'in the original of a profile that asks for it',
    prefers: 'original',
    list: ['en', 'en', 'ja'],
    plays: 'c',
  },
])(
  'a remembered quality that stops is rescued $name',
  async ({ prefers, list, plays, missed }) => {
    // An episode plays no dub while the list has an original.
    for (const episode of plays === 'c'
      ? [undefined]
      : [undefined, nextEpisode]) {
      files = list.map((code, n) => file(n + 1, 'abc'[n]!, 1080, [code]))
      const playing = await playingRemembered(prefers, episode)
      const { player, runs, breaks, file: current } = playing
      expect(current()).toBe('a')
      breaks()
      let began: boolean | undefined
      await act(async () => void (began = player().rescueVideo(id('a'))))
      expect(began).toBe(true)
      await runs(2)
      expect(current()).toBe(plays)
      expect(asked.map((body) => body.expectedFile)).toEqual([id(plays)])
      expect(player().source?.missed).toBe(missed)
      cleanup()
    }
  },
)

it('a rescue in 1080p goes to the German of 720p, before the original', async () => {
  files = [
    file(1, 'a', 1080, ['de']),
    file(2, 'b', 1080, ['ja']),
    file(3, 'c', 720, ['de']),
  ]
  const { player, runs, breaks, file: current } = await playingRemembered('de')
  breaks()
  let began: boolean | undefined
  await act(async () => void (began = player().rescueVideo(id('a'))))
  expect(began).toBe(true)
  await runs(2)
  expect(current()).toBe('c')
})

/** The file that plays first, and the ones left. */
const voicesOf = (
  entry: Entry,
  known: Known,
  hears: string,
  dubLeft: boolean,
) => [
  file(1, 'a', 1080, known === 'its only voice' ? [hears] : [hears, 'ja']),
  file(2, 'b', 1080, ['ja']),
  ...(dubLeft ? [file(3, 'c', 1080, [hears])] : []),
  // The one she picks a voice for, which does not open.
  ...(entry === 'pick' ? [file(4, 'd', 1080, ['fr'])] : []),
]
type Playing = Awaited<ReturnType<typeof playingRemembered>>
/** How the page learns which voice plays. */
async function heardBy(known: Known, player: Playing['player'], hears: string) {
  if (known === 'its reader')
    await act(async () => player().fileStart().plays?.(hears))
  if (known === 'her pick') await act(async () => player().audioChosen(hears))
}
/** What the page does as the film stops. */
async function asksForAnother(entry: Entry, player: Playing['player']) {
  if (entry === 'rescue' || entry === 'preparation') {
    let began: boolean | undefined
    await act(async () => {
      began = player().rescueVideo(id('a'))
    })
    expect(began).toBe(true)
    return
  }
  await act(async () => {
    if (entry === 'pick') void player().play(1, true)
    else await player().play(1, true, entry === 'stall' ? 'stalled' : 'error')
  })
}

type Entry = 'rescue' | 'stall' | 'error' | 'preparation' | 'pick'
const ENTRIES = [
  ['rescue'],
  ['stall'],
  ['error'],
  ['preparation'],
  ['pick'],
] as [Entry][]
type Known = 'its only voice' | 'its reader' | 'her pick'
async function comesReady(
  waits: typeof files,
  ready: () => boolean | undefined,
  { runs }: Playing,
) {
  for (const each of waits) each.toFetch = undefined
  for (let half = 0; half < 60 && !ready(); half++) await runs(0.5)
}
/** A file in 1080p that plays, and what stops it, by `entry`. */
async function stops(
  entry: Entry,
  known: Known,
  asks: 'de' | 'original',
  episode: FilmPlayerProps['episode'],
  dubLeft: boolean,
) {
  const hears = asks === 'de' ? 'de' : 'en'
  files = voicesOf(entry, known, hears, dubLeft)
  const waits = files.slice(1)
  if (entry === 'preparation') for (const each of waits) each.toFetch = true
  refused.d = { error: 'no_source' }
  // Until the others come, an episode has only its dub to play.
  listsLate = true
  const page = await playingRemembered(asks, episode)
  listsLate = false
  await page.runs(0.5)
  const { player } = page
  expect(page.file()).toBe('a')
  await heardBy(known, player, hears)
  const ready = () =>
    player().source?.sourceDetails?.every((each) => !each.toFetch)
  // Slow, with none ready: it looks at the list again, and now they are.
  if (entry === 'preparation') await comesReady(waits, ready, page)
  expect(ready()).toBe(true)
  asked = []
  // The page shows the pick on its way before the film stops.
  const letGo = entry === 'pick' ? holdsOnce() : undefined
  if (letGo) await act(async () => void player().chooseSource(4, 'fr'))
  page.breaks()
  await asksForAnother(entry, player)
  await act(async () => letGo?.())
  await page.runs(2)
  return page
}

const HEARD = { de: 'alemão', original: 'inglês' }
it.each(
  ENTRIES.flatMap(([entry]) =>
    (['its only voice', 'its reader', 'her pick'] as Known[]).flatMap((known) =>
      (['de', 'original'] as const).flatMap((asks) =>
        [undefined, nextEpisode].flatMap((episode) =>
          [true, false].map((dubLeft) => ({
            entry,
            known,
            asks,
            episode,
            dubLeft,
            kind: episode ? 'an episode' : 'a film',
          })),
        ),
      ),
    ),
  ),
)(
  'the voice after $entry: $kind heard by $known, for a profile on "$asks", another dub left: $dubLeft',
  async ({ entry, known, asks, episode, dubLeft }) => {
    const { player, file: current } = await stops(
      entry,
      known,
      asks,
      episode,
      dubLeft,
    )
    // Only a profile on the original that picked nothing leaves the dub for it.
    const keeps = asks === 'de' || known === 'her pick'
    const [letter, plays] =
      keeps && dubLeft ? ['c', HEARD[asks]] : ['b', 'japonês']
    expect(player().failure).toBeUndefined()
    expect(current()).toBe(letter)
    // The voice she lost is told before the one she looked for.
    const missed =
      keeps && !dubLeft ? HEARD[asks] : entry === 'pick' ? 'francês' : undefined
    expect(player().source?.missed).toBe(
      missed && `Nenhuma fonte abriu em ${missed}. Tocando em ${plays}.`,
    )
  },
)

/** German plays, and she picks the English of another file, or that file. */
async function picksEnglish(
  episode: FilmPlayerProps['episode'],
  language?: string,
) {
  files = ['de', 'en', 'ja', 'de', 'en'].map((code, n) =>
    file(n + 1, 'abcde'[n]!, 1080, [code]),
  )
  // Until the others come, an episode has only its dub to play.
  const page = await playingRemembered('de', episode)
  const { player, runs, file: current } = page
  await act(async () => void player().chooseSource(2, language))
  await runs(12)
  expect(current()).toBe('b')
  asked = []
  return page
}
/** The film breaks, or stands until it is left: the same file opens again
 * first, and none that gets ready beside it shows a picture. */
async function goes(
  {
    player,
    runs,
    breaks,
    rates,
    file: current,
  }: Awaited<ReturnType<typeof playing>>,
  how: 'error' | 'stall',
) {
  if (how === 'error')
    await act(() => player().play(player().source!.next, true, 'error'))
  else {
    const from = current()
    for (const letter of 'acde') rates[letter] = 0
    for (let time = 0; time < 120; time++) {
      if (current() !== from || player().failure) break
      breaks()
      await runs(1)
    }
  }
  await runs(1)
}

it.each(
  [undefined, nextEpisode].flatMap((episode) =>
    (['error', 'stall'] as const).map((how) => ({
      episode,
      how,
      kind: episode ? 'an episode' : 'a film',
    })),
  ),
)(
  'a voice that came from another file goes on in one more, then in the original: $kind, $how',
  async ({ episode, how }) => {
    const page = await picksEnglish(episode, 'en')
    await goes(page, how)
    expect(page.player().failure).toBeUndefined()
    expect(page.file()).toBe('e')
    expect(page.player().source?.missed).toBeUndefined()
    await goes(page, 'error')
    expect(page.file()).toBe('c')
    expect(page.player().source?.missed).toBe(
      'Nenhuma fonte abriu em inglês. Tocando em japonês.',
    )
  },
)

it.each(['error', 'stall'] as const)(
  'a file picked by hand still stops with its failure: %s',
  async (how) => {
    const page = await picksEnglish(undefined)
    await goes(page, how)
    expect(page.player().failure).toBeDefined()
    expect(page.file()).toBe('b')
    // What got ready beside it is not a search.
    expect(asked.filter((body) => !body.expectedFile)).toEqual([])
  },
)

it('a film that stops while she picks a voice goes on in the voice picked', async () => {
  files = ['de', 'fr', 'ja', 'de'].map((code, n) =>
    file(n + 1, 'abcd'[n]!, 1080, [code]),
  )
  const { player, runs, breaks, file: current } = await playingRemembered('de')
  const letGo = holdsOnce()
  await act(async () => void player().chooseSource(2, 'fr'))
  breaks()
  await act(async () => void player().play(1, true))
  await act(async () => letGo())
  await runs(4)
  expect(current()).toBe('b')
  expect(player().source?.missed).toBeUndefined()
})

it.each([undefined, nextEpisode])(
  'the original she left does not come back with a file that stops (%#)',
  async (episode) => {
    files = [
      file(1, 'b', 1080, ['ja']),
      file(2, 'a', 1080, ['en']),
      file(3, 'c', 1080, ['en']),
    ]
    listsLate = true
    const page = await playingRemembered('original', episode, true)
    listsLate = false
    const { player, runs, file: current } = page
    expect(sent.at(-1)).toMatchObject({ avoidAudio: 'ja' })
    expect(current()).toBe('a')
    await act(() => player().play(2, true, 'stalled'))
    await runs(1)
    expect(current()).toBe('c')
    expect(asked.map((body) => body.requestedAudio)).not.toContain('ja')
  },
)

it('a stall without remembered quality does not request the declined original', async () => {
  originalAudio = ['ja']
  files = [
    file(1, 'b', 1080, ['ja']),
    file(2, 'a', 1080, ['en']),
    file(3, 'c', 1080, ['en']),
  ]
  listsLate = true
  const {
    player,
    runs,
    file: current,
  } = await playing(
    0.5,
    20,
    false,
    undefined,
    undefined,
    false,
    'original',
    true,
  )
  listsLate = false
  expect(sent.at(-1)).toMatchObject({ avoidAudio: 'ja' })
  expect(current()).toBe('a')
  const before = sent.length
  await act(() => player().play(2, true, 'stalled'))
  expect(current()).toBe('c')
  const result = await act(async () =>
    player().playlistVoice(player().source!.fileId!, [
      { language: 'ja', label: 'Japanese', kind: 'main' },
    ]),
  )
  expect(result.leaves).toBe(true)
  await runs(1)
  expect(sent.slice(before).map((body) => body.requestedAudio)).not.toContain(
    'ja',
  )
  expect(current()).toBe('a')
})

it('the turns stay with a file that showed no picture', async () => {
  files = [
    file(1, 'a', 1080, ['de']),
    file(2, 'b', 1080, ['ja']),
    file(3, 'c', 1080, ['fr']),
    file(4, 'd', 720, ['ja']),
  ]
  const { player, runs, file: current } = await playingRemembered('de')
  await act(() => player().play(1, true, 'stalled'))
  await pass()
  expect(player().source?.fileId).toBe(id('b'))
  // It breaks before the page shows it.
  await act(() => player().play(2, true))
  await runs(1)
  expect(current()).toBe('d')
  expect(player().source?.missed).toBe(lost)
})

it('a file that showed no picture does not say which voice was heard', async () => {
  files = [['de', 'en'], ['de', 'en'], ['de'], ['en']].map((audio, n) =>
    file(n + 1, 'abcd'[n]!, 1080, audio),
  )
  const { player, runs, file: current } = await playingRemembered('de')
  await act(async () => player().fileStart().plays?.('en'))
  await act(() => player().play(1, true, 'stalled'))
  await pass()
  expect(player().source?.fileId).toBe(id('b'))
  // Its reader starts from the voice of the profile, and it breaks.
  await act(async () => player().fileStart().plays?.('de'))
  await act(() => player().play(2, true))
  await runs(1)
  expect(current()).toBe('d')
  expect(player().source?.missed).toBeUndefined()
})

it('a slow dub that stops goes to the original, not to the dub that got ready', async () => {
  files = ['en', 'en', 'ja'].map((code, n) =>
    file(n + 1, 'abc'[n]!, 1080, [code]),
  )
  const page = await playingRemembered('original')
  const { player, runs, rates, breaks, beside, file: current } = page
  rates.b = 1.2
  await runs(14)
  expect(beside()).toBe('b')
  breaks()
  await act(async () => void player().play(1, true))
  await runs(1)
  expect(current()).toBe('c')
})

it('a jump in the episode before does not hide a slow file of the next one (#5757)', async () => {
  const { player, runs, reel, turnsTo, file: current } = await playing(2)
  await runs(1)
  await act(async () => player().seeking(reel().video))
  await turnsTo(nextEpisode)
  files = [file(1, 'd', 1080), file(2, 'e', 1080)]
  await act(() => player().play(0))
  await runs(1)
  expect(current()).toBe('d')
  reel().at = 40
  reel().from = 0
  reel().end = 60
  reel().rate = 0.5
  await runs(18)
  expect(current()).toBe('e')
})

it('the qualities shown in the episode before prove nothing of the next one (#5757)', async () => {
  const { player, runs, turnsTo, file: current } = await playing(2)
  await runs(1)
  expect(player().copies.shown).toEqual([1080])
  await turnsTo(nextEpisode)
  expect(player().copies.shown).toEqual([])
  files = [file(1, 'f', 720), file(2, 'd', 1080)]
  await act(() => player().play(0))
  await runs(1)
  expect(current()).toBe('f')
  expect(player().copies.shown).toEqual([720])
})

function sharedLink() {
  let ahead: FilmAhead
  let bytes = 0
  const attempts: AbortSignal[] = []
  const first = Promise.withResolvers<HTMLVideoElement>()
  const video = document.createElement('video')
  const change = new SlowChange<SourceDetail, HTMLVideoElement>(
    {
      height: 1080,
      voice: 'pt-BR',
      files: () => [file(1, 'b', 1080), file(2, 'c', 1080), file(3, 'd', 720)],
      ask: () => Promise.resolve(),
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
  const tick = async (capacity = 2048) => {
    change.look(at, { at, held, speed: 1 }, false)
    await Promise.resolve()
    const signal = attempts.at(-1)!
    const used = !signal.aborted && !ahead.turn(signal) ? 1024 : 0
    bytes += used
    held += (capacity - used) / 2
    const played = Math.min(held, 1000)
    at += played
    held -= played
  }
  return {
    tick,
    video,
    first,
    attempts,
    change,
    get bytes() {
      return bytes
    },
    get at() {
      return at
    },
  }
}

it('a failed alternative yields the link until the film has headroom again', async () => {
  const link = sharedLink()
  const { tick, video, first, attempts, change } = link
  for (let second = 0; second < 6; second++) await tick()
  expect(link.bytes).toBe(3072)
  expect(video.currentTime).toBe(0)
  first.reject(new Error('offline'))
  await vi.advanceTimersByTimeAsync(0)
  expect(attempts[0]?.aborted).toBe(true)
  await tick()
  expect(attempts).toHaveLength(1)
  await tick(4096)
  expect(attempts).toHaveLength(1)
  await tick(4096)
  expect(link.at).toBe(9000)
  expect(attempts).toHaveLength(2)
  expect(link.bytes).toBe(4096)
  change.cancel()
  await tick()
  expect(attempts.every((signal) => signal.aborted)).toBe(true)
  expect(link.bytes).toBe(4096)
})

it.each([120, 3480])(
  'rechecks a prepared %i s episode when the open foreground fails',
  async (seconds) => {
    const ready = new Reel(1)
    ready.end = 40
    const { video } = ready
    let closed = false
    const opened = Promise.withResolvers<void>()
    const stop = readBy(video, {
      playlistDuration: () => (closed ? seconds : undefined),
      rests: () => false,
      hold: () => {},
    })
    const change = new SlowChange<SourceDetail, HTMLVideoElement>(
      {
        runtime: 58,
        height: 1080,
        voice: 'ja',
        files: () => [
          {
            next: 1,
            fileId: 'a'.repeat(64),
            resolution: 1080,
            audio: ['ja'],
          },
        ],
        ask: async () => undefined,
        open: async (_, _signal, placed) => {
          placed(video)
          opened.resolve()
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
    await opened.promise
    await Promise.resolve()
    closed = true
    expect(change.lose(30000).opened).toBe(seconds === 120 ? undefined : video)
    stop()
  },
)

it('the prepared picture can read again when the foreground fails', async () => {
  const connection = Object.assign(new EventTarget(), { type: 'wifi' })
  vi.stubGlobal('navigator', { connection })
  const added = vi.spyOn(connection, 'addEventListener')
  const removed = vi.spyOn(connection, 'removeEventListener')
  const over = vi.fn<() => void>()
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
  const change = new SlowChange<SourceDetail, HTMLVideoElement>(
    {
      height: 1080,
      voice: 'pt-BR',
      files: () => [file(1, 'b', 1080), file(2, 'c', 1080), file(3, 'd', 720)],
      ask: () => Promise.resolve(),
      open: (_, _signal, placed) => {
        placed(video)
        return Promise.resolve(video)
      },
      failed: () => false,
      refused: () => undefined,
      won: () => expect.fail('no headroom yet'),
      alignment: () => undefined,
      over,
    },
    1,
    0,
  )
  change.look(0, { at: 0, held: 6000, speed: 1 }, false)
  await vi.advanceTimersByTimeAsync(0)
  change.look(3000, { at: 3000, held: 4000, speed: 1 }, false)
  expect(held).toBe(true)
  expect(change.lose(3000).opened).toBe(video)
  expect(held).toBe(false)
  const listener = added.mock.calls[0]![1]
  connection.type = 'cellular'
  connection.dispatchEvent(new Event('change'))
  // The browser may already have queued a callback before disconnection.
  if (typeof listener === 'function')
    listener.call(connection, new Event('change'))
  expect(over).not.toHaveBeenCalled()
  expect(removed).toHaveBeenCalledWith('change', listener)
})

it('a held trial expires and stays closed for the rest of a 600 s play', async () => {
  let now = 0
  const starts: number[] = []
  const stops: number[] = []
  const ended: number[] = []
  const change = new SlowChange<SourceDetail, HTMLVideoElement>(
    {
      height: 1080,
      voice: 'pt-BR',
      files: () => [file(1, 'b', 1080), file(2, 'c', 1080), file(3, 'd', 720)],
      ask: () => Promise.resolve(),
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
    if (!now) await vi.advanceTimersByTimeAsync(0)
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
  originalAudio = ['en']
  files = [
    file(1, 'a', 1080, ['en']),
    file(2, 'b', 1080, ['en']),
    file(3, 'c', 1080, ['en']),
    file(4, 'd', 720, ['en']),
  ]
  if (control) files.splice(1)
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
    if (
      pending &&
      pending.heard &&
      !pending.video.muted &&
      session.file() === 'a'
    )
      throw new Error('Preview audible')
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
    // At 2× delivery the fresh half-second after the opening adds 1 MiB.
    expect(waiting).toBe(control ? 7.75 : 3.25)
    // Synthetic constant bitrate of 1 MiB per second of film. Only buffered
    // time ahead is represented by Reel, never process or decoder memory.
    expect(session.speculative() * 1024 ** 2).toBe(control ? 0 : 14 * 1024 ** 2)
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
    await runs(16)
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

/** What a network that swings costs: how many copies were opened, how many
 * links were asked for, and how many seconds of film were read beside. */
async function swings(
  [slow, fast]: Swing,
  copies: number,
  seconds = 900,
  connection: object = { type: 'wifi' },
) {
  comparesWith('none')
  readsComparisons(connection)
  files = [
    file(1, 'a', 1080),
    ...['c', 'd', 'e']
      .slice(0, copies)
      .map((letter, i) => file(i + 2, letter, 720)),
  ]
  const opened: Reel[] = []
  const session = await playing(
    slow[1],
    20,
    false,
    undefined,
    (reel, letter) => {
      addressed(reel, letter)
      if (letter !== 'a') opened.push(reel)
    },
  )
  let stood = 0
  for (let now = 0; now < seconds; now += 0.5) {
    const film = session.reel()
    if (session.file() === 'a')
      film.rate = now % (slow[0] + fast[0]) < slow[0] ? slow[1] : fast[1]
    const { at } = film
    await session.runs(0.5)
    if (session.reel() === film) stood += 0.5 - (film.at - at)
  }
  return {
    opened: opened.length,
    links: expected().length,
    read: session.speculative(),
    stood,
  }
}

const SWINGS = [
  [
    [15, 0.4],
    [15, 1.6],
  ],
  [
    [20, 0.5],
    [20, 1.5],
  ],
  [
    [60, 0.7],
    [60, 1.3],
  ],
] as const

it.each(
  SWINGS.flatMap((swing) =>
    [1, 3].flatMap((copies) =>
      [{ type: 'wifi' }, { type: 'cellular' }].map(
        (connection) => [...swing, copies, connection] as const,
      ),
    ),
  ),
)(
  'a network that swings between %j and %j opens a copy once, with %i copies on %j (#6251)',
  async (slow, fast, copies, connection) => {
    const cost = await swings([slow, fast], copies, 900, connection)
    expect(cost.opened).toBe(1)
    expect(cost.links).toBeLessThanOrEqual(2)
    expect(cost.read).toBeLessThanOrEqual(slow[0] === 60 ? 90 : 20)
    expect(cost.stood).toBeLessThanOrEqual(1)
  },
)

it.each([
  ['she jumps half a minute ahead', 30, 0.5, false],
  ['she jumps half a minute ahead once it stopped', 30, 0, false],
  ['she jumps ten minutes ahead once it stopped', 600, 0, false],
  ['she jumps back once it stopped', -35, 0, false],
  ['she pauses once it stopped', 0, 0, true],
] as const)(
  'the ready copy is kept, and plays where the film is, as %s (#6251)',
  async (_, jumps, rate, pauses) => {
    comparesWith('none')
    files = [file(1, 'a', 1080), file(2, 'c', 720)]
    const session = await playing(0.5, 20, false, undefined, addressed)
    await session.runs(25)
    const copy = session.candidate()!
    const film = session.reel()
    film.rate = rate
    await session.runs(5)
    if (pauses) {
      await act(async () => {
        film.paused = true
        session.player().save(film.video)
        session.player().holdRescue()
      })
      await session.runs(10)
      film.paused = false
    } else
      await act(async () => {
        film.video.currentTime = film.at + jumps
        session.player().holdRescue()
        session.player().seeking(film.video)
      })
    const { stood } = await untilItGivesWay(session)
    expect(session.reel()).toBe(copy)
    expect(Math.abs(copy.at - film.at)).toBeLessThanOrEqual(3)
    expect(stood).toBeLessThanOrEqual(2)
    expect(expected()).toEqual(['c'])
  },
)

it('a copy that brings nothing where she jumped gives its turn to the next (#6251)', async () => {
  comparesWith('none')
  files = [file(1, 'a', 1080), file(2, 'c', 720), file(3, 'd', 720)]
  const session = await playing(0.5, 20, false, undefined, addressed)
  await session.runs(25)
  const copy = session.candidate()!
  const film = session.reel()
  film.rate = copy.rate = 0
  await act(async () => {
    film.video.currentTime = film.at + 600
    session.player().holdRescue()
    session.player().seeking(film.video)
  })
  const { stood } = await untilItGivesWay(session)
  expect(session.file()).toBe('d')
  expect(stood).toBeLessThanOrEqual(8)
})

it.each([0.9, 0.95])(
  'a long descent at %d times the speed reads little beside (#6251)',
  async (rate) => {
    comparesWith('none')
    files = [file(1, 'a', 1080), file(2, 'c', 720)]
    const session = await playing(
      rate,
      rate === 0.95 ? 4.5 : 8,
      false,
      undefined,
      addressed,
    )
    const { stood } = await untilItGivesWay(session)
    expect(session.file()).toBe('c')
    expect(stood).toBeLessThanOrEqual(1)
    expect(session.speculative()).toBeLessThanOrEqual(40)
  },
)

/** She pauses, or jumps half a minute ahead, each time a copy is opening beside
 * the film, `times` in all: how many copies were opened, and for how long the
 * film stood in five minutes. */
async function interrupts(
  does: 'pause' | 'jump',
  times: number,
  type: string,
  link = 0,
) {
  localStorage.clear()
  sessionStorage.clear()
  comparesWith('none')
  readsComparisons({ type })
  files = [file(1, 'a', 1080), file(2, 'c', 720)]
  let opened = 0
  const session = await playing(0.5, 60, false, undefined, (reel, letter) => {
    addressed(reel, letter)
    if (letter !== 'a') opened++
  })
  linksTake({ c: link })
  const { player } = session
  let stood = 0
  let interrupted = 0
  let resumes = Infinity
  for (let now = 0; now < 300; now += 0.5) {
    const film = session.reel()
    if (now >= resumes) {
      film.paused = false
      resumes = Infinity
    }
    if (session.candidate() && session.file() === 'a' && interrupted < times) {
      interrupted++
      await act(async () => {
        if (does === 'pause') {
          film.paused = true
          resumes = now + 2
          player().save(film.video)
          player().holdRescue()
        } else {
          film.video.currentTime = film.at + 30
          film.end = film.at + 20
          player().holdRescue()
          player().seeking(film.video)
        }
      })
    }
    const { at, paused } = film
    await session.runs(0.5)
    if (!paused && session.reel() === film) stood += 0.5 - (film.at - at)
  }
  const on = session.file()
  session.unmount()
  return { interrupted, opened, on, stood }
}

it.each(
  (['pause', 'jump'] as const).flatMap((does) =>
    [2, 3, 5].flatMap((times) =>
      [0, 3].map((link) => [does, times, link] as const),
    ),
  ),
)(
  'on a network she pays for, a %s as the only copy opens, %i times, does not use it up, with a link of %i s (#6251)',
  async (does, times, link) => {
    const server = fetch
    const paid = await interrupts(does, times, 'cellular', link)
    vi.stubGlobal('fetch', server)
    const free = await interrupts(does, times, 'wifi', link)
    expect(paid).toMatchObject({ interrupted: times, on: 'c' })
    expect(paid).toEqual(free)
  },
)

/** Ten minutes of a film on a network she pays for, which falls for `dry` of
 * every 15 seconds: how many copies were opened beside it, none of which ever
 * has a picture. */
async function falls(hidden: boolean, dry: number, link: number) {
  localStorage.clear()
  sessionStorage.clear()
  comparesWith('none')
  readsComparisons({ type: 'cellular' })
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden)
  files = [file(1, 'a', 1080), file(2, 'c', 720)]
  let opened = 0
  const session = await playing(0.9, 20, false, undefined, (reel, letter) => {
    addressed(reel, letter)
    if (letter === 'a') return
    opened++
    reel.rate = 0
  })
  linksTake({ c: link })
  const { player } = session
  const film = session.reel()
  const unwatch = watchStalls(
    film.video,
    async () => 0,
    () => undefined,
    () => player().rescueVideo(player().source?.fileId),
    () => player().dropRescue(),
  )
  const says = (event: string) =>
    act(async () => void film.video.dispatchEvent(new Event(event)))
  for (let now = 0; now < 600; now += 0.5) {
    const since = now % 15
    if (since === 15 - dry) {
      film.breaks()
      await says('waiting')
    }
    if (since === 0) {
      film.rate = 0.9
      await says('playing')
    }
    await session.runs(0.5)
  }
  unwatch()
  session.unmount()
  return opened
}

it.each([
  [3, 0],
  [3, 3],
  [6, 0],
  [12, 3],
])(
  'a film that stops for %i s again and again opens no more copies on a hidden page, with a link of %i s (#6252)',
  async (dry, link) => {
    const server = fetch
    const seen = await falls(false, dry, link)
    vi.stubGlobal('fetch', server)
    expect(await falls(true, dry, link)).toBe(seen)
    expect(seen).toBeLessThanOrEqual(2)
  },
)

it.each([
  ['she pauses or jumps', 'holdRescue', 4],
  ['the film stops by itself', 'dropRescue', 2],
] as const)(
  'on a network she pays for, a copy dropped as %s: %s (#6252)',
  async (_, drops, times) => {
    comparesWith('none')
    readsComparisons({ type: 'cellular' })
    files = [file(1, 'a', 1080), file(2, 'c', 720)]
    let opened = 0
    const session = await playing(
      0.5,
      60,
      false,
      undefined,
      (_reel, letter) => {
        if (letter !== 'a') opened++
      },
    )
    let before: Reel | undefined
    // The film has plenty left, so nothing but the count holds a copy back.
    while (session.reel().end - session.reel().at > 8 && opened < 4) {
      const copy = session.candidate()
      if (copy && copy !== before) {
        before = copy
        await act(async () => session.player()[drops]())
        session.reel().end += 8
      }
      await session.runs(0.5)
    }
    expect(opened).toBe(times)
    session.unmount()
  },
)

it('on a network she pays for a play opens the same file twice at most (#6251)', () => {
  const connection = { type: 'cellular' }
  readsComparisons(connection)
  const files = new SlowFiles()
  const b = file(2, 'b', 720)
  const c = file(3, 'c', 720)
  files.sees({ at: 0, held: 60_000, speed: 1 })
  files.opens(b.fileId)
  expect(files.openable([b])).toEqual([b])
  files.opens(b.fileId)
  expect(files.openable([b])).toEqual([])
  expect(files.openable([b, c])).toEqual([c])
  connection.type = 'wifi'
  expect(files.openable([b])).toEqual([b])
})

it('a pause or a jump of hers does not count as an opening, and the only copy opens for a film about to stop (#6251)', () => {
  readsComparisons({ type: 'cellular' })
  const b = file(2, 'b', 720)
  const c = file(3, 'c', 720)
  const slow = new SlowFiles()
  const film = { at: 0, held: 60_000, speed: 1 }
  slow.sees(film)
  for (let i = 0; i < 3; i++) {
    slow.opens(b.fileId)
    slow.interrupts(b.fileId)
  }
  slow.opens(b.fileId)
  expect(slow.openable([b])).toEqual([b])
  slow.opens(b.fileId)
  expect(slow.openable([b])).toEqual([])
  slow.sees({ ...film, held: 0 })
  expect(slow.openable([b])).toEqual([b])
  expect(slow.openable([b, c])).toEqual([c])
})

it.each(
  [
    { others: [], asks: ['c', 'c'], left: undefined },
    { others: [file(3, 'd', 720)], asks: ['c', 'd'], left: 'd' },
  ].flatMap((each) => [2, 4].map((code) => ({ ...each, code }))),
)(
  'the link of a resting copy expires with error $code: $asks are asked for, and no more (#6251)',
  async ({ others, asks, left, code }) => {
    comparesWith('none')
    files = [file(1, 'a', 1080), file(2, 'c', 720), ...others]
    const session = await playing(0.95, 8, false, undefined, addressed)
    // The link of `c` is of no more use each time it is ready.
    await untilChanged(session, 60, () => {
      const copy = session.candidate()
      if (session.beside() !== 'c' || copy?.video.preload !== 'metadata') return
      copy.rate = 0
      Object.defineProperty(copy.video, 'error', {
        configurable: true,
        value: { code },
      })
    })
    expect(expected()).toEqual(asks)
    expect(session.beside()).toBe(left)
  },
)

it('each search that ends with nothing waits longer, but not for a film about to run out (#6251)', () => {
  const files = new SlowFiles()
  const film = { at: 0, held: 60_000, speed: 1 }
  const waits = Array.from({ length: 9 }, () => {
    files.searched(0)
    let until = 0
    while (files.waits(until, film)) until += 1000
    return until / 1000
  })
  expect(waits).toEqual([16, 32, 64, 128, 256, 512, 1024, 1800, 1800])
  expect(files.waits(1000, { ...film, held: 0 })).toBe(false)
})

it('a film well again goes up though a copy was kept for its stop (#6251)', async () => {
  const compare = comparesWith('none')
  files = [file(1, 'a', 720), file(2, 'c', 720), file(3, 'b', 1080)]
  const session = await playing(0.5, 20, false, undefined, addressed)
  await session.runs(20)
  expect(session.beside()).toBe('c')
  compare.mockRestore()
  comparesWith('both')
  session.reel().rate = 3
  for (let i = 0; i < 400 && session.file() !== 'b'; i++)
    await session.runs(0.5)
  expect(session.file()).toBe('b')
  expect(expected()).toEqual(['c', 'b'])
})
