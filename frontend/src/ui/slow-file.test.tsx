// @vitest-environment happy-dom
// A film whose file arrives slower than it plays goes on from another file
// before it stops (#5001).
import { playingNow } from '@filmes/finder/failure-report'
import { NetworkSpeeds } from '@filmes/finder/network-speed'
import { startOutcome, type StartReport } from '@filmes/finder/playback-start'
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import type { SourceDetail } from '@filmes/finder/source-details'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'
import { Reel, tracks } from './reel.fixture'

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
) => ({ next, fileId: id(letter), resolution, audio, addons: ['torrentio'] })

let files: (ReturnType<typeof file> &
  Pick<SourceDetail, 'toFetch' | 'size' | 'fits'>)[]
let originalAudio: string[] | undefined
let asked: Body[]
/** Every search, also the ones before the film plays. */
let sent: Body[]
/** What the server says of a file that it does not open, by its letter. */
let refused: Record<string, object>
/** What the server counts of the play. */
let told: {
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
  files = [file(1, 'a', 1080), file(2, 'b', 1080), file(3, 'c', 720)]
  originalAudio = undefined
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
      originalAudio,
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
  withTracks = false,
) {
  const options = originalAudio
    ? { ...props, profile: { ...props.profile, preferredAudioLanguage: 'en' } }
    : props
  const { result } = renderHook(() => usePlayer(options, () => {}))
  const player = () => result.current
  await act(() => player().play(0))
  /** How fast each file arrives. */
  const rates: Record<string, number> = { a: rate }
  /** How many seconds each file has, when it is not as long as the film. */
  const lasts: Record<string, number> = {}
  let shown = player().source!.url
  let active = tracks()
  const available = new Map<Reel, ReturnType<typeof tracks>>()
  let reel = new Reel(rate, withTracks ? active.fakes : undefined)
  function reelOf(fileId: string, arrives = 2) {
    const media = tracks()
    const next = new Reel(arrives, withTracks ? media.fakes : undefined)
    available.set(next, media)
    next.lasts = lasts[fileId[0]!] ?? 5400
    return next
  }
  async function opened() {
    await act(async () => void player().attach(reel.video))
    await act(async () => player().loaded(reel.video))
    // The browser tells of the seek that `loaded` asks for.
    await act(async () => player().seeking(reel.video))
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
  /** Half a second of the file that gets ready. */
  async function getsReady() {
    if (!beside) return
    beside.reel.goes(false)
    const { video } = beside.reel
    if (video.readyState > 2)
      await act(async () => player().replacement?.check(video))
  }
  /** `seconds` of the film, with what the page would do meanwhile. */
  async function runs(seconds: number) {
    for (let look = 0; look < seconds * 2; look++) {
      const now = player()
      await shows(now)
      await mounts(now)
      reel.goes(true)
      await act(async () => player().track(reel.video))
      await getsReady()
      await pass(500)
    }
  }
  return {
    player,
    rates,
    tracks: () => active,
    lasts,
    runs,
    reel: () => reel,
    candidate: () => beside?.reel,
    /** Nothing more of the film arrives. */
    breaks: () => reel.breaks(),
    file: () => player().source?.fileId?.[0],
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
  expect(told.filter(({ stages }) => stages?.slow !== undefined)).toMatchObject(
    [{ client: 'site', route: 'debrid' }],
  )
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

it('a fixed quality never asks below, even if every copy is slow', async () => {
  const { player, runs, rates, file: current } = await playing(0.5, 40)
  rates.b = 0.4
  await act(async () => void player().chooseQuality(1080))
  await runs(75)
  expect(current()).toBe('a')
  expect(player().replacement).toBeUndefined()
  expect(player().qualityOffer).toBeUndefined()
  expect(asked.some((body) => body.expectedFile === id('c'))).toBe(false)
  expect(player().pickedQuality).toBe(1080)
  expect(kept()).toBe('1080')
})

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
    if (result !== 'refused again') delete refused.b
    if (result === 'waiting')
      files[1] = { ...file(2, 'b', 1080, originalAudio), toFetch: true }
    if (result === 'dub') files[1] = file(2, 'b', 1080, ['pt-BR'])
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

it('restores automatic quality only after sustained headroom and keeps the film in place', async () => {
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

it('choosing automatic again permits a descent and a single return trial', async () => {
  files.splice(1, 1)
  const film = await playing()
  await act(async () => void film.player().chooseQuality(1080))
  await act(async () => void film.player().chooseQuality())
  await film.runs(20)
  expect(kept()).toBeNull()
  expect(film.file()).toBe('c')
  await film.runs(90)
  expect(film.file()).toBe('c')
  expect(expected().filter((letter) => letter === 'a')).toHaveLength(1)
})

it('keeps the selected voice and captions through both automatic changes', async () => {
  files = [
    file(1, 'a', 1080, ['en', 'pt-BR']),
    file(2, 'b', 720, ['pt-BR']),
    file(3, 'c', 720, ['en', 'pt-BR']),
  ]
  const film = await playing(0.5, 20, false, true)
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
