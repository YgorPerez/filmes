// @vitest-environment happy-dom
// A play whose server conversion says nothing for 2 s prepares the next source
// beside it, and plays the first one ready (#3242).
import { receiveFailures } from '@filmes/finder/failure-report'
import { playlistReading, readBy } from '@filmes/finder/media-reading'
import { siteFailures } from '@filmes/finder/web-failure-report'
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import * as torrents from '../../../packages/finder/browser-torrent'
import * as motor from '@filmes/finder/local-service'
import { OverPicture } from './finder-skip'
import { film } from './film-props.fixture'

type Body = Record<string, unknown> & { expectedFile?: string }
const file = (next: number, id: string, audio = ['pt-BR']) => ({
  next,
  fileId: id.repeat(64),
  resolution: 1080,
  audio,
  addons: ['torrentio'],
})
const [A, B, C] = ['a', 'b', 'c'].map((id) => id.repeat(64))

let files: ReturnType<typeof file>[]
let resolved: Body[]
let positions: Body[]
let conversions: AbortSignal[]
let told: Body[]
let reported: string[]
/** What a request for one file waits for, and the files that do not open. */
let holds: Map<string, Promise<void>>
let gone: Set<string>
/** Files whose converted version the server says there is none of. */
let unconverted: Set<string>
/** The server knows that the converter is down (#4917). */
let converterDown: boolean | undefined
/** The same, of a file that only the converter opens (#5111). */
let converterLast: boolean | undefined
/** What the page said the converter did. */
let gave: Body[]
/** The file of an addon still searching, and when it answers (#3239). */
let late: { file: ReturnType<typeof file>; arrives: Promise<void> } | undefined

const answer = (given: ReturnType<typeof file>) =>
  Response.json({
    ...given,
    deliveryAttempt: given.fileId.slice(0, 32),
    url: `https://link.example/${given.next}`,
    linkId: 'link' + given.next,
    download: 'D' + given.next,
    ...listing(files),
    more: late && true,
    converterDown,
    converterLast,
  })
const listing = (all: typeof files) => ({
  sources: all.map((f) => f.next),
  sourceDetails: all,
})

/** The file a request names, the one she chose, or the best one left. */
function wantedFile({ expectedFile, manual, from, failedFiles }: Body) {
  if (expectedFile)
    return [...files, ...(late ? [late.file] : [])].find(
      (f) => f.fileId === expectedFile,
    )
  if (manual) return files[from as number]
  return files.find((f) => !(failedFiles as string[]).includes(f.fileId))
}

const server: Record<
  string,
  (body: Body, init?: RequestInit) => Response | Promise<Response>
> = {
  posicao(body) {
    if (body.position !== undefined) positions.push(body)
    return Response.json({ position: 0, revisions: [1] })
  },
  falhas(body, init) {
    if (init) reported.push((body.report as { code: string }).code)
    return Response.json({ automatic: true })
  },
  desfecho(body) {
    told.push(body)
    return new Response(null, { status: 204 })
  },
  conversao(body, init) {
    if (body.gave !== undefined) {
      gave.push(body)
      return Response.json({})
    }
    conversions.push(init!.signal!)
    if (unconverted.has(body.download as string))
      return Response.json({}, { status: 404 })
    return new Promise<Response>(() => {})
  },
  async resolver(body) {
    if (body.list) {
      if (!late) return Response.json(listing(files))
      await late.arrives
      return Response.json(listing([...new Set([...files, late.file])]))
    }
    resolved.push(body)
    const chosen = wantedFile(body)
    if (chosen) await holds.get(chosen.fileId)
    return chosen && !gone.has(chosen.fileId)
      ? answer(chosen)
      : Response.json({ error: 'no_source' }, { status: 404 })
  },
}

beforeEach(() => {
  vi.useFakeTimers()
  // happy-dom has none of the browser's names for a readyState.
  Object.assign(HTMLMediaElement, { HAVE_METADATA: 1, HAVE_FUTURE_DATA: 3 })
  localStorage.clear()
  files = [file(1, 'a'), file(2, 'b'), file(3, 'c')]
  positions = []
  resolved = []
  conversions = []
  told = []
  reported = []
  holds = new Map()
  gone = new Set()
  unconverted = new Set()
  late = undefined
  converterDown = undefined
  converterLast = undefined
  gave = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = JSON.parse((init?.body as string) ?? '{}') as Body
    const path = /\w+$/u.exec(url.split('?')[0]!)![0]
    return (
      server[path]?.(body, init) ??
      Response.json({ position: 0, revisions: [1] })
    )
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** An element whose stream has reached `readyState`. */
function element(readyState = 4) {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { configurable: true, value: readyState },
    buffered: {
      configurable: true,
      value: { length: readyState > 1 ? 1 : 0, start: () => 0, end: () => 9 },
    },
    textTracks: {
      value: Object.assign(new EventTarget(), { length: 0 }),
    },
  })
  return video
}

const pass = (ms = 0) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

/** Presses play: the first source is on the screen, and its page asked the
 * server to convert it. */
async function open(props: FilmPlayerProps = film, play?: () => void) {
  const { result, unmount } = renderHook(() => usePlayer(props, () => {}))
  const player = () => result.current
  await act(async () => (play ? play() : void player().play(0)))
  await pass()
  const video = element(0)
  await act(async () => void player().attach(video))
  const waits = (on = true) =>
    act(async () => player().fileStart().converting?.(on))
  return {
    player,
    unmount,
    video,
    waits,
    /** Which file is on the screen, and which prepares beside it. */
    files: () => [player().source?.fileId, player().replacement?.source.fileId],
    /** The first source's first frame can show. */
    firstReady: () =>
      act(async () => void video.dispatchEvent(new Event('canplay'))),
    besideReady: async () =>
      act(async () => player().replacement!.check(element())),
    besideFails: async () => act(async () => player().replacement!.check()),
  }
}

it('after 2 s with no answer, the next source is prepared beside the first, which stays on the screen', async () => {
  const { files, waits } = await open()
  await waits()
  await pass(1999)
  expect(resolved).toHaveLength(1)
  await pass(1)
  expect(resolved.map((r) => r.expectedFile)).toEqual([undefined, B])
  expect(files()).toEqual([A, B])
})

it('with the converter known to be down, the page asks nothing of it for a file the browser opens', async () => {
  converterDown = true
  const { player } = await open()
  expect(await player().source!.converted!.ask()).toBeUndefined()
  expect(conversions).toHaveLength(0)
})

it('with the converter known to be down, a file that needs it asks for it last', async () => {
  converterLast = true
  const { player } = await open()
  const { ask, last } = player().source!.converted!
  expect(last).toBe(true)
  void ask()
  await pass()
  expect(conversions).toHaveLength(1)
})

it('the page tells the server how the converter did with the file, for every Casa', async () => {
  const { player } = await open()
  const { failures, download } = player().source!.converted!
  failures!.gaveNone(
    { download, url: '', duration: 1, audio: [] },
    { answer: 'silent', stage: 'first_byte' },
  )
  await pass()
  expect(gave).toMatchObject([{ download: 'D1', gave: false }])
})

it('skips a camera recording before resolving a challenger for a silent conversion', async () => {
  Object.assign(files[1]!, { camera: true })
  const { files: shown, waits } = await open()
  await waits()
  await pass(2000)
  expect(resolved.map((r) => r.expectedFile)).toEqual([undefined, C])
  expect(shown()).toEqual([A, C])
})

it('a profile with no quality limit prepares one too', async () => {
  const profile = { ...film.profile, maxResolution: 0 as const }
  const { files, waits } = await open({ ...film, profile })
  await waits()
  await pass(2000)
  expect(files()).toEqual([A, B])
})

it('the one beside plays once it is ready first, and the slow one goes without a word', async () => {
  using _ = { [Symbol.dispose]: receiveFailures(siteFailures('v1')) }
  const { player, files, waits, besideReady, unmount } = await open()
  const slow = player().source!
  void slow.converted!.ask()
  await waits()
  await pass(2000)
  await pass(1000)
  await besideReady()
  expect(files()).toEqual([B, undefined])
  expect(player().source?.replaced).toBeUndefined()
  expect(player().source?.note).toBeUndefined()
  expect(player().failure).toBeUndefined()
  // Its question to the server ends with it, and is no failed step.
  expect(conversions[0]!.aborted).toBe(true)
  await pass()

  // The play is timed once, from the tap, as what played came.
  await act(async () => void player().attach(element()))
  await act(async () => player().recovered())
  const [timing, ...others] = told.filter((t) => 'stages' in t)
  expect(others).toEqual([])
  expect(timing).toMatchObject({
    route: 'debrid',
    stages: { list: 0, playerReady: 3000, firstFrame: 3000 },
  })
  expect(told.filter((t) => t.played === false)).toEqual([])
  unmount()
  await pass()
  expect(told.filter((t) => 'stages' in t)).toHaveLength(1)
  expect(reported).toEqual([])
})

it('the files of the addons still searching join the list of the one that took over', async () => {
  const { promise, resolve } = Promise.withResolvers<void>()
  late = { file: file(4, 'd'), arrives: promise }
  const { player, files, waits, besideReady } = await open()
  await waits()
  await pass(2000)
  await besideReady()
  expect(player().source?.sources).toEqual([1, 2, 3])
  resolve()
  await pass()
  expect(files()).toEqual([B, undefined])
  expect(player().source).toMatchObject({ next: 2, sources: [1, 2, 3, 4] })
})

/** The first source on the screen, and a file that plays by itself come late
 * to its list. */
async function openWithLate(resolution = 1080) {
  const alone = { ...file(4, 'd'), selfSufficient: true, resolution }
  late = { file: alone, arrives: Promise.resolve() }
  const opened = await open()
  // It joins the list, and what plays stays.
  expect(opened.player().source).toMatchObject({
    fileId: A,
    sources: [1, 2, 3, 4],
  })
  return { ...opened, alone: alone.fileId }
}

it('a late file that plays by itself is the one prepared beside a slow conversion', async () => {
  const { files, waits, alone } = await openWithLate()
  await waits()
  await pass(2000)
  expect(files()).toEqual([A, alone])
})

it('at a quality she picked, only a file of it is prepared beside a slow one (#3652)', async () => {
  const { player, files: shown, waits, alone } = await openWithLate(720)
  await act(async () => void player().chooseQuality(1080))
  await pass()
  await waits()
  await pass(2000)
  expect(resolved.at(-1)).toMatchObject({ exactQuality: 1080 })
  expect(shown()).toEqual([A, B])
  expect(player().source?.sourceDetails?.at(-1)?.fileId).toBe(alone)
})

it('a late file that plays by itself is the first to follow a source that fails', async () => {
  const { player, files, alone } = await openWithLate()
  await act(async () => void player().play(1, true))
  await pass()
  expect(files()).toEqual([alone, undefined])
})

it('a file in her language that arrives late is prepared beside a slow one with nothing else in it (#3359)', async () => {
  files = [file(1, 'a'), file(2, 'b', ['en'])]
  const { promise, resolve } = Promise.withResolvers<void>()
  late = { file: file(3, 'c'), arrives: promise }
  const { files: shown, waits, besideReady } = await open()
  await waits()
  await pass(3000)
  expect(resolved).toHaveLength(1)
  files.push(late.file)
  resolve()
  await pass()
  // The list is on the page: it is looked at again.
  await pass()
  expect(resolved.map((r) => r.expectedFile)).toEqual([undefined, C])
  expect(shown()).toEqual([A, C])
  await besideReady()
  expect(shown()).toEqual([C, undefined])
})

it('a late file takes its turn after the ones already being prepared, none of them asked for again (#3359)', async () => {
  files = [file(1, 'a'), file(2, 'b')]
  const { promise, resolve } = Promise.withResolvers<void>()
  late = { file: file(3, 'c'), arrives: promise }
  const { files: shown, waits, besideFails } = await open()
  await waits()
  await pass(2000)
  expect(shown()).toEqual([A, B])
  files.push(late.file)
  resolve()
  await pass()
  expect(shown()).toEqual([A, B])
  await besideFails()
  await pass()
  expect(shown()).toEqual([A, C])
  expect(resolved.map((r) => r.expectedFile)).toEqual([undefined, B, C])
})

it('a late self-sufficient copy joins behind the files already queued', async () => {
  const { promise, resolve } = Promise.withResolvers<void>()
  const alone = { ...file(4, 'd'), selfSufficient: true }
  late = { file: alone, arrives: promise }
  const { files: shown, waits, besideFails } = await open()
  await waits()
  await pass(2000)
  files.push(late.file)
  resolve()
  await pass()
  await besideFails()
  await pass()
  expect(shown()).toEqual([A, C])
})

it('the one beside is asked for with the quality she picked, as the list was (#3359)', async () => {
  const profile = { ...film.profile, maxResolution: 2160 as const }
  let choose: (() => Promise<void>) | undefined
  files = files.map((f) => ({ ...f, resolution: 2160 }))
  const { player, waits } = await open({ ...film, profile }, () => choose?.())
  choose = () => player().chooseQuality(2160)
  await act(async () => choose!())
  await waits()
  await pass(2000)
  expect(resolved.map((r) => [r.expectedFile, r.exactQuality])).toEqual([
    [undefined, 2160],
    [B, 2160],
  ])
  expect(resolved[1]!.play).toBe(resolved[0]!.play)
})

it('the one beside is asked for without the language she stopped waiting for, as the list was (#3359)', async () => {
  const { promise } = Promise.withResolvers<void>()
  holds.set(A, promise)
  const { player, waits } = await open()
  holds.clear()
  await act(async () => player().watchAnotherLanguage?.())
  await waits()
  await pass(2000)
  const [, first, second] = resolved
  expect(first!.avoidAudio).toBe('pt-BR')
  expect([second!.expectedFile, second!.avoidAudio]).toEqual([B, 'pt-BR'])
})

it('a conversion that answers within 2 s asks for nothing else', async () => {
  const { player, files, waits } = await open()
  await waits()
  await pass(1900)
  // Film arrived; its first frame is still on the way.
  await act(async () => void player().attach(element(2)))
  await pass(60_000)
  expect(resolved).toHaveLength(1)
  expect(files()).toEqual([A, undefined])
})

it('a file the page stops waiting to have converted asks for nothing else', async () => {
  const { waits } = await open()
  await waits()
  await pass(1000)
  await waits(false)
  await pass(60_000)
  expect(resolved).toHaveLength(1)
})

it('the first one ready first keeps playing, and the one beside is let go of', async () => {
  const { player, files, waits, firstReady } = await open()
  await waits()
  await pass(2000)
  const beside = player().replacement!.source
  void beside.converted!.ask()
  await firstReady()
  expect(files()).toEqual([A, undefined])
  expect(conversions.at(-1)!.aborted).toBe(true)
  await pass(120_000)
  expect(files()).toEqual([A, undefined])
  expect(resolved).toHaveLength(2)
})

it('the request for the one beside ends when the first is ready before its answer', async () => {
  const { promise, resolve } = Promise.withResolvers<void>()
  holds.set(B!, promise)
  const { files, waits, firstReady } = await open()
  await waits()
  await pass(2000)
  await firstReady()
  resolve()
  await pass(1000)
  expect(files()).toEqual([A, undefined])
})

it('one that does not open beside gives its turn to the next, and is not tried again', async () => {
  gone.add(B!)
  files.push(file(4, 'd'))
  const { files: shown, waits, besideFails, besideReady } = await open()
  await waits()
  await pass(2000)
  expect(shown()).toEqual([A, C])
  await besideFails()
  await pass()
  expect(shown()).toEqual([A, 'd'.repeat(64)])
  await besideReady()
  expect(shown()).toEqual(['d'.repeat(64), undefined])
})

it('when the slow one fails, the player waits for the one on its way instead of asking again', async () => {
  const { player, files, waits, besideReady } = await open()
  await waits()
  await pass(2000)
  await act(() => player().play(1, true))
  expect(player().failure).toBeUndefined()
  expect(player().recovering).not.toBe('')
  expect(resolved).toHaveLength(2)
  await besideReady()
  expect(files()).toEqual([B, undefined])
  expect(player().source?.replaced).toBe(true)
  expect(player().recovering).toBe('')
  expect(resolved).toHaveLength(2)
})

it('when both fail, the search goes on past them', async () => {
  files = files.slice(0, 2)
  const { player, waits, besideFails } = await open()
  await waits()
  await pass(2000)
  await act(() => player().play(1, true))
  await besideFails()
  await pass(1000)
  expect(player().replacement).toBeUndefined()
  expect(player().failure?.message).toContain(
    'As tentativas automáticas terminaram',
  )
})

it('only a source in her language is prepared beside one that has it', async () => {
  files = [file(1, 'a'), file(2, 'b', ['en']), file(3, 'c', ['en', 'pt-BR'])]
  unconverted.add('D3')
  const { player, files: shown, waits } = await open()
  await waits()
  await pass(2000)
  // Without its converted version, the third plays a track nobody knows.
  expect(resolved.map((r) => r.expectedFile)).toEqual([undefined, C])
  expect(shown()).toEqual([A, undefined])
  expect(player().failure).toBeUndefined()
})

it('one that names no language is prepared beside another only when none in hers is left (#3778)', async () => {
  files = [file(1, 'a', []), file(2, 'b', []), file(3, 'c')]
  const first = await open()
  await first.waits()
  await pass(2000)
  expect(resolved.map((r) => r.expectedFile)).toEqual([undefined, C])
  first.unmount()
  files = files.slice(0, 2)
  resolved = []
  const alone = await open()
  await alone.waits()
  await pass(2000)
  expect(resolved.map((r) => r.expectedFile)).toEqual([undefined, B])
})

it('one that turns out to play another language beside is not taken for hers', async () => {
  const { player, files, waits } = await open()
  await waits()
  await pass(2000)
  await act(async () => player().fileStart(B).unheard('pt-br'))
  await pass()
  expect(files()).toEqual([A, C])
  expect(player().languageElsewhere).toBeUndefined()
})

it('a source in another language waits for the one in hers being prepared beside it', async () => {
  const { player, waits, besideFails } = await open()
  await waits()
  await pass(2000)
  let over = false
  void player()
    .fileStart()
    .besideOver()
    ?.then(() => (over = true))
  await besideFails()
  expect(over).toBe(false)
  await besideFails()
  await pass()
  expect(over).toBe(true)
})

it('a source she chose is not replaced, now or when it opens again', async () => {
  const { player, files, waits, besideReady, unmount } = await open(
    film,
    undefined,
  )
  await act(async () => void player().chooseSource(2))
  await pass()
  await besideReady()
  expect(files()).toEqual([B, undefined])
  await act(async () => void player().attach(element(0)))
  await waits()
  await pass(10_000)
  expect(resolved).toHaveLength(2)

  await act(async () => void player().attach(element()))
  await act(async () => player().recovered())
  unmount()
  resolved = []
  const again = await open()
  expect(again.files()[0]).toBe(B)
  await again.waits()
  await pass(10_000)
  expect(resolved.filter((r) => r.expectedFile)).toEqual([])
})

it.each(['chooses another', 'cancels', 'leaves'])(
  'nothing is left preparing when she %s',
  async (how) => {
    const { player, waits, unmount } = await open()
    await waits()
    await pass(2000)
    void player().replacement!.source.converted!.ask()
    if (how === 'chooses another')
      await act(async () => void player().chooseSource(3))
    else if (how === 'cancels')
      await act(async () => player().stopRecovery(false))
    else unmount()
    await pass()
    expect(conversions.at(-1)!.aborted).toBe(true)
  },
)

it.each([6000, 17_000])(
  'keeps a direct copy preparing for %i ms and promotes it without resolving again',
  async (delay) => {
    const { files, waits, besideReady, unmount } = await open()
    await waits()
    await pass(2000)
    await pass(delay)
    expect(files()).toEqual([A, B])
    await besideReady()
    expect(files()).toEqual([B, undefined])
    expect(resolved.map((r) => r.expectedFile)).toEqual([undefined, B])
    unmount()
  },
)

const episode: FilmPlayerProps = {
  ...film,
  episode: { episodeId: 'tt9000202', season: 1, episode: 2, code: 'T1E2' },
  profile: { ...film.profile, maxResolution: 2160 },
}

const hour = { ...episode, episode: { ...episode.episode!, runtime: 58 } }

function lasts(video: HTMLVideoElement, seconds: number) {
  Object.defineProperties(video, {
    duration: { configurable: true, value: seconds },
    readyState: { configurable: true, value: 4 },
  })
  return video
}

it.each([30, 120, 347])(
  'passes over a %i s candidate for a 58 minute episode',
  async (seconds) => {
    const { player, files: shown } = await open(hour)
    await pass(3000)
    await act(async () =>
      player().replacement!.check(lasts(element(), seconds)),
    )
    await pass()
    expect(shown()).toEqual([A, C])
  },
)

it.each<[number | null, number]>([
  [58, 348],
  [2, 120],
  [null, 30],
  [58, Infinity],
  [58, NaN],
])(
  'keeps the candidate with runtime %s and media length %s',
  async (runtime, seconds) => {
    const { player, files: shown } = await open({
      ...episode,
      episode: { ...episode.episode!, runtime },
    })
    await pass(3000)
    await act(async () =>
      player().replacement!.check(lasts(element(), seconds)),
    )
    await pass(5000)
    expect(shown()[0]).toBe(B)
  },
)

function playlist(video: HTMLVideoElement, live: boolean, totalduration = 120) {
  const details = { live, totalduration }
  const engine = {
    config: { maxBufferLength: 30 },
    levels: [{ details }],
  }
  const stop = readBy(
    video,
    playlistReading(video, () => ({ engine })),
  )
  return Object.assign(stop, { details })
}

/** A 4K, and below it only files that are not enough to start at once. */
function only720Beside() {
  for (const row of files) row.resolution = 720
  files[0]!.resolution = 2160
}

it('rechecks HD duration when its wait for UHD ends', async () => {
  only720Beside()
  const { player, files: shown } = await open(hour)
  await pass(3000)
  const hd = lasts(element(), NaN)
  await act(async () => player().replacement!.check(hd))
  expect(shown()).toEqual([A, B])
  lasts(hd, 120)
  await pass(5000)
  expect(shown()).toEqual([A, C])
})

it.each([120, Infinity])(
  'rejects a short closed playlist before promotion with element duration %s',
  async (seconds) => {
    const { player, files: shown } = await open(hour)
    await pass(3000)
    const video = lasts(element(), seconds)
    const stop = playlist(video, false)
    await act(async () => player().replacement!.check(video))
    await pass()
    expect(shown()).toEqual([A, C])
    stop()
  },
)

it('waits for the growing playlist before offering credits', async () => {
  const { player, video, files: shown } = await open(hour)
  const stop = playlist(lasts(video, 120), true)
  await act(async () => player().loaded(video))
  video.currentTime = 115
  const offer = () => (
    <OverPicture
      video={video}
      runtime={58}
      markers={{ credits: { start: 110, end: 120 } }}
      autoSkip={false}
    >
      next
    </OverPicture>
  )
  const view = render(offer())
  expect(view.queryByText('next')).toBeNull()
  await act(async () => player().track(video))
  expect(shown()[0]).toBe(A)
  Object.assign(stop.details, { live: false, totalduration: 3480 })
  lasts(video, 3480)
  view.rerender(offer())
  expect(view.queryByText('next')).not.toBeNull()
  stop()
})

it.each([true, false])(
  'keeps the local place across an episode switch (open playlist: %s)',
  async (live) => {
    const { player, video } = await open(hour)
    const seconds = live ? 360 : 3480
    const stop = playlist(lasts(video, seconds), live, seconds)
    await act(async () => player().loaded(video))
    video.currentTime = 330
    await act(async () => {
      player().track(video)
      player().save(video)
    })
    const next = lasts(element(), 3480)
    await act(async () => player().placed(next))
    expect(next.currentTime).toBe(330)
    expect(player().ended).toBe(false)
    expect(positions).toHaveLength(live ? 0 : 1)
    expect(told.some((t) => t.deliveryResult === 'completed')).toBe(false)
    next.currentTime = 0
    await act(async () => void player().attach(next))
    await act(async () => player().loaded(next))
    expect(next.currentTime).toBe(330)
    stop()
  },
)

it('never finishes from the moving end of a six-minute window', async () => {
  const { player, video } = await open(hour)
  const stop = playlist(lasts(video, 360), true, 360)
  await act(async () => player().loaded(video))
  video.currentTime = 330
  await act(async () => player().track(video))
  expect(positions).toEqual([])
  const view = render(
    <OverPicture
      video={video}
      runtime={58}
      markers={{ credits: { start: 320, end: 360 } }}
      autoSkip={false}
    >
      next
    </OverPicture>,
  )
  expect(view.queryByText('next')).toBeNull()
  await act(async () => player().end(video))
  expect(player().ended).toBe(false)
  expect(told.some((t) => t.deliveryResult === 'completed')).toBe(false)
  Object.assign(stop.details, { live: false, totalduration: 3480 })
  await act(async () => player().save(video))
  expect(positions.at(-1)).toMatchObject({
    completed: false,
    position: 330000,
    duration: 3480000,
  })
  stop()
})

it('recovers when a playlist closes short before metadata settles', async () => {
  const { player, video, files: shown } = await open(hour)
  const stop = playlist(lasts(video, Infinity), true)
  await act(async () => player().loaded(video))
  expect(shown()[0]).toBe(A)
  stop.details.live = false
  await act(async () => player().durationChanged(video))
  await pass()
  expect(shown()[0]).toBe(B)
  expect(positions).toEqual([])
  stop()
})

it('rejects a short foreground file before opening or saving it', async () => {
  using _ = { [Symbol.dispose]: receiveFailures(siteFailures('v1')) }
  const { player, video, files: shown } = await open(hour)
  await act(async () => {
    player().loaded(lasts(video, 120))
    player().save(video)
    player().end(video)
  })
  await pass()
  expect(shown()[0]).toBe(B)
  expect(player().ended).toBe(false)
  expect(positions).toEqual([])
  expect(reported).toContain('media_wrong_length')
})

it('a two-minute episode still finishes and reports delivery', async () => {
  const { player, video } = await open({
    ...episode,
    episode: { ...episode.episode!, runtime: 2 },
  })
  const stop = playlist(lasts(video, Infinity), false)
  await act(async () => player().loaded(video))
  video.currentTime = 120
  await act(async () => player().end(video))
  expect(player().ended).toBe(true)
  expect(told.some((t) => t.deliveryResult === 'completed')).toBe(true)
  expect(positions.at(-1)).toMatchObject({ completed: true, duration: 120000 })
  stop()
})

it('recovers on the same episode without saving or advancing', async () => {
  const { player, video, files: shown } = await open(hour)
  const stop = playlist(lasts(video, 120), true)
  await act(async () => player().loaded(video))
  video.currentTime = 119
  await act(async () => {
    player().track(video)
    Object.defineProperty(video, 'ended', { value: true })
    player().save(video)
    player().end(video)
  })
  await pass()
  expect(player().ended).toBe(false)
  expect(shown()[0]).toBe(B)
  expect(player().resumes()).toBe(true)
  expect(resolved.at(-1)).toMatchObject({ episodeId: hour.episode.episodeId })
  expect(positions).toEqual([])
  expect(told.some((t) => t.deliveryResult === 'completed')).toBe(false)
  stop()
})

it('starts the direct deadline only after an active episode conversion gives way', async () => {
  files = [{ ...file(1, 'a'), resolution: 2160 }]
  const { result } = renderHook(() => usePlayer(episode, () => {}))
  await act(() => result.current.chooseQuality(2160))
  const video = element(0)
  await act(async () => void result.current.attach(video))
  const reader = result.current.fileStart()
  await act(async () => {
    reader.converting(true)
    void result.current.source!.converted!.ask()
  })
  await pass(31_000)
  expect(conversions).toHaveLength(1)
  expect(resolved).toHaveLength(1)
  expect(result.current.video()).toBe(video)
  expect(result.current.failure).toBeUndefined()
  await act(async () => reader.converting(false))
  await pass(31_000)
  expect(result.current.failure).toBeDefined()
})

it('keeps a ready 720p until eight seconds from the episode tap', async () => {
  only720Beside()
  const { files: shown, besideReady } = await open(episode)
  await pass(2999)
  expect(resolved).toHaveLength(1)
  await pass(1)
  expect(shown()).toEqual([A, B])
  await besideReady()
  await pass(4999)
  expect(shown()).toEqual([A, B])
  await pass(1)
  expect(shown()).toEqual([B, undefined])
})

it.each(['ready', 'pending'])(
  'keeps the current UHD when she picks 2160p with HD %s',
  async (state) => {
    only720Beside()
    const hd = Promise.withResolvers<void>()
    if (state === 'pending') holds.set(B!, hd.promise)
    const { player, files: shown, besideReady } = await open(episode)
    const current = player().source!
    const requests = vi.spyOn(server, 'resolver')
    void current.converted!.ask()
    await pass(3000)
    expect(resolved.map((r) => r.expectedFile)).toEqual([undefined, B])
    const signal = requests.mock.calls[0]![1]!.signal!
    expect(signal.aborted).toBe(false)
    if (state === 'ready') {
      void player().replacement!.source.converted!.ask()
      await besideReady()
    }
    await pass(1000)
    await act(async () => player().chooseQuality(2160))
    expect(player().pickedQuality).toBe(2160)
    expect(signal.aborted).toBe(true)
    expect(shown()).toEqual([A, undefined])
    await pass(4000)
    expect(shown()).toEqual([A, undefined])
    hd.resolve()
    await pass(1000)
    expect(shown()).toEqual([A, undefined])
    expect(player().source!.converted).toBe(current.converted)
    expect(conversions.map((signal) => signal.aborted)).toEqual(
      state === 'ready' ? [false, true] : [false],
    )
    expect(resolved.map((r) => r.expectedFile)).toEqual([undefined, B])
  },
)

it('can return to automatic after picking the current UHD', async () => {
  only720Beside()
  const { player, files: shown, besideReady } = await open(episode)
  await pass(3000)
  await besideReady()
  await act(async () => player().chooseQuality(2160))
  await act(async () => void player().chooseQuality())
  await pass()
  expect(player().pickedQuality).toBeUndefined()
  expect(resolved).toHaveLength(3)
  expect(resolved.at(-1)).not.toHaveProperty('exactQuality')
  expect(shown()).toEqual([A, undefined])
})

it('opens the 1080p beside a silent 4K, even if another 4K comes first', async () => {
  files[0]!.resolution = files[1]!.resolution = 2160
  const { files: shown, besideReady } = await open(episode)
  await pass(3000)
  expect(shown()).toEqual([A, C])
  await besideReady()
  // Nothing waits for the 4K (#6240).
  expect(shown()).toEqual([C, undefined])
})

it('keeps the alternative through canplay and cancels it on confirmed playback', async () => {
  files[0]!.resolution = 2160
  const { player, files: shown, firstReady, besideReady } = await open(episode)
  await pass(3000)
  await firstReady()
  await besideReady()
  expect(shown()).toEqual([A, B])
  await act(async () => {
    player().recovered()
  })
  await pass(6000)
  expect(shown()).toEqual([A, undefined])
})

it('only advancing buffered media renews inactivity, never the UHD deadline', async () => {
  only720Beside()
  const { video, files: shown, besideReady } = await open(episode)
  await pass(2000)
  Object.defineProperty(video, 'buffered', {
    value: { length: 1, start: () => 0, end: () => 1 },
  })
  video.dispatchEvent(new Event('progress'))
  await pass(2000)
  video.dispatchEvent(new Event('progress'))
  await pass(999)
  expect(resolved).toHaveLength(1)
  await pass(1)
  expect(shown()).toEqual([A, B])
  await besideReady()
  await pass(3000)
  expect(shown()).toEqual([B, undefined])
})

it('exhausts distinct compatible episode alternatives one at a time beyond three', async () => {
  files.push(file(4, 'd'), file(5, 'e', ['en']), file(6, 'f'), file(7, 'b'))
  const { files: shown, besideFails, besideReady } = await open(episode)
  await pass(3000)
  for (const id of [B, C, 'd'.repeat(64)]) {
    expect(shown()).toEqual([A, id])
    await besideFails()
    await pass()
  }
  await pass(41000)
  await besideReady()
  expect(shown()).toEqual(['f'.repeat(64), undefined])
  expect(resolved.map((r) => r.expectedFile)).toEqual([
    undefined,
    B,
    C,
    'd'.repeat(64),
    'f'.repeat(64),
  ])
})

it('releases ready HD immediately when the foreground UHD fails', async () => {
  only720Beside()
  const { player, files: shown, besideReady } = await open(episode)
  await pass(3000)
  await besideReady()
  await act(() => player().play(1, true))
  expect(shown()).toEqual([B, undefined])
  expect(resolved).toHaveLength(2)
})

it('a promoted route never retries the stalled foreground before confirmation', async () => {
  files.pop()
  const { besideReady } = await open(episode)
  await pass(3000)
  await besideReady()
  await pass(5000)
  expect(resolved.map((r) => r.expectedFile)).toEqual([undefined, B])
})

async function originalEpisode(uhd = false) {
  files = [file(1, 'a', ['ja']), file(2, 'b', ['ja']), file(3, 'c', ['ja'])]
  if (uhd) only720Beside()
  for (const row of files) Object.assign(row, { originalAudio: ['ja'] })
  return open({
    ...hour,
    profile: {
      ...hour.profile,
      preferredAudioLanguage: 'original',
      audioLanguages: ['original'],
      onlyAudioLanguages: true,
    },
  })
}

it.each([
  { current: 120, live: true, next: 3480, accepted: true },
  { current: 3480, live: false, next: 3480, accepted: true },
  { current: 3480, live: false, next: 120, accepted: true },
  { current: 2400, live: false, next: 3480, accepted: false },
])(
  'compares confirmed original audio lengths ($current/$next, live $live)',
  async ({ current, live, next, accepted }) => {
    const { player, video, files: shown } = await originalEpisode()
    const stop = playlist(lasts(video, current), live, current)
    await pass(3000)
    const candidate = Object.assign(lasts(element(), next), {
      audioTracks: [{ language: 'ja', enabled: true }],
    })
    const release = playlist(candidate, false, 3480)
    await act(async () => player().replacement!.check(candidate))
    await pass()
    release()
    expect(resolved[1]?.requestedAudio).toBe('ja')
    expect(shown()[0]).toBe(accepted ? B : A)
    stop()
  },
)

it.each([2400, 3480])(
  'rechecks the original HD cut after waiting for %i s UHD',
  async (seconds) => {
    const { player, video, files: shown } = await originalEpisode(true)
    const current = playlist(lasts(video, seconds), false, seconds)
    await pass(3000)
    const hd = Object.assign(lasts(element(), 120), {
      audioTracks: [{ language: 'ja', enabled: true }],
    })
    const pending = playlist(hd, true)
    await act(async () => player().replacement!.check(hd))
    expect(shown()).toEqual([A, B])
    Object.assign(pending.details, { live: false, totalduration: 3480 })
    await pass(5000)
    expect(shown()[0]).toBe(seconds === 3480 ? B : A)
    pending()
    current()
  },
)

it('rejects an advertised original when the prepared episode only has a dub', async () => {
  const { player, files: shown } = await originalEpisode()
  await pass(3000)
  const dub = Object.assign(element(), {
    audioTracks: [{ language: 'en', enabled: true }],
  })
  await act(async () => player().replacement!.check(dub))
  await pass()
  expect(shown()).toEqual([A, C])
  expect(resolved.at(-1)?.requestedAudio).toBe('ja')
})

async function pendingEpisode(hd?: Promise<void>) {
  files = [file(1, 'a'), file(2, 'b')]
  only720Beside()
  const offer = ({ next, fileId }: ReturnType<typeof file>) => ({
    next,
    fileId,
    torrent: { infoHash: fileId.slice(0, 40), webTrackers: [] },
  })
  vi.spyOn(server, 'resolver').mockImplementation((body) => {
    resolved.push(body)
    const chosen = wantedFile(body)!
    return Response.json({
      ...chosen,
      ...listing(files),
      ...offer(chosen),
      beside: body.manual ? [] : [offer(files[1]!)],
    })
  })
  vi.spyOn(motor, 'findLocalService').mockResolvedValue(null)
  vi.spyOn(torrents, 'browserTorrents').mockReturnValue(true)
  const uhd = Promise.withResolvers<void>()
  const closed: string[] = []
  const opens = vi
    .spyOn(torrents, 'openBrowserTorrent')
    .mockImplementation(async ({ infoHash }) => {
      const id = infoHash[0]!
      if (id === 'a') await uhd.promise
      else if (hd) await hd
      return {
        url: '/stream/' + id,
        seen: () => ({ peers: 1, throughput: 100 }),
        close: () => {
          closed.push(id)
        },
      }
    })
  const play = await open(episode)
  await pass(3000)
  expect(opens).toHaveBeenCalledTimes(2)
  return { ...play, uhd, closed, opens }
}

async function browserEpisode(hd?: Promise<void>) {
  const { uhd, ...play } = await pendingEpisode(hd)
  uhd.resolve()
  await pass()
  await pass()
  return play
}

it('keeps the browser torrent with bytes through UHD decode failure', async () => {
  const {
    player,
    files: shown,
    besideReady,
    closed,
    opens,
  } = await browserEpisode()
  expect(closed).toEqual([])
  expect(shown()).toEqual([A, B])
  await besideReady()
  await act(() => player().play(1, true))
  expect(shown()).toEqual([B, undefined])
  expect(opens).toHaveBeenCalledTimes(2)
  expect(closed).toEqual(['a'])
})

it('closes the other browser torrent on motion, not canplay', async () => {
  const { player, firstReady, closed, unmount } = await browserEpisode()
  await firstReady()
  expect(closed).toEqual([])
  await act(async () => {
    player().recovered()
  })
  expect(closed).toEqual(['b'])
  unmount()
  expect(closed).toEqual(['b', 'a'])
})

it('closes both browser torrents when she leaves before motion', async () => {
  const { closed, unmount } = await browserEpisode()
  unmount()
  expect(closed.sort()).toEqual(['a', 'b'])
})

it('prepares a fallback again when the same URL reopens after pagehide', async () => {
  const { player, waits, files: shown, besideReady } = await open()
  const url = player().source!.url
  await waits()
  for (const type of ['pagehide', 'pageshow']) {
    await act(async () => {
      window.dispatchEvent(Object.assign(new Event(type), { persisted: true }))
    })
  }
  await act(async () => player().play(0))
  await pass()
  expect(player().source?.url).toBe(url)
  await waits()
  await pass(2000)
  expect(shown()).toEqual([A, B])
  await besideReady()
  expect(shown()).toEqual([B, undefined])
})

it('allows replay after pagehide interrupted the first torrent race', async () => {
  const hd = Promise.withResolvers<void>()
  const { player, uhd, opens } = await pendingEpisode(hd.promise)
  await act(async () => {
    window.dispatchEvent(new Event('pagehide'))
  })
  expect(opens.mock.calls[0]![1].aborted).toBe(true)
  expect(opens.mock.calls[1]![1].aborted).toBe(true)
  uhd.resolve()
  hd.resolve()
  await pass()
  await act(async () => {
    window.dispatchEvent(new Event('pageshow'))
    void player().play(0)
  })
  await pass()
  expect(player().source?.fileId).toBe(A)
})

it('aborts pending peers on pagehide and discards a late result after replay', async () => {
  const hd = Promise.withResolvers<void>()
  const { player, closed, opens, unmount } = await browserEpisode(hd.promise)
  const signal = opens.mock.calls[1]![1]
  expect(signal.aborted).toBe(false)
  await act(async () => {
    window.dispatchEvent(new Event('pagehide'))
  })
  expect(signal.aborted).toBe(true)
  expect(closed).toEqual(['a'])
  await act(async () => {
    window.dispatchEvent(new Event('pageshow'))
    void player().play(0)
  })
  await pass()
  expect(opens).toHaveBeenCalledTimes(3)
  expect(opens.mock.calls[2]![1].aborted).toBe(false)
  hd.resolve()
  await pass()
  expect(closed).toEqual(['a', 'b'])
  unmount()
  expect(closed).toEqual(['a', 'b', 'a'])
})

it('cancels a pending browser torrent and closes a late result', async () => {
  const hd = Promise.withResolvers<void>()
  const { player, closed, opens } = await browserEpisode(hd.promise)
  const signal = opens.mock.calls[1]![1]
  expect(signal.aborted).toBe(false)
  await act(async () => {
    player().recovered()
  })
  expect(signal.aborted).toBe(true)
  hd.resolve()
  await pass()
  expect(closed).toEqual(['b'])
})

it('after the first source fails, a ready 1080p starts at once, and the 4K that comes late restarts nothing', async () => {
  files[1]!.resolution = 2160
  const { promise, resolve } = Promise.withResolvers<void>()
  holds.set(B!, promise)
  const { player, files: shown } = await open(episode)
  await act(async () => void player().play(1, true))
  await pass()
  expect(resolved.map((r) => r.expectedFile)).toEqual([undefined, B, C])
  expect(shown()[0]).toBe(C)
  await act(async () => player().recovered())
  const current = player().source
  resolve()
  await pass(10_000)
  expect(player().source).toBe(current)
  expect(shown()).toEqual([C, undefined])
  expect(resolved).toHaveLength(3)
})

it('a film goes on in the ready 1080p too, without five seconds for the 4K', async () => {
  files[1]!.resolution = 2160
  const late = Promise.withResolvers<void>()
  holds.set(B!, late.promise)
  const { player, files: shown } = await open({
    ...film,
    profile: episode.profile,
  })
  await act(async () => void player().play(1, true))
  await pass()
  expect(shown()[0]).toBe(C)
  const current = player().source
  late.resolve()
  await pass(10_000)
  expect(player().source?.url).toBe(current?.url)
})

it.each([
  ['a debrid file', {}],
  ['a direct link', { addons: ['nuvio'], selfSufficient: true }],
])(
  'a ready 1080p plays in the place of a 4K that shows nothing, once: %s',
  async (_, kind) => {
    files[0]!.resolution = 2160
    Object.assign(files[1]!, kind)
    const { files: shown, firstReady, besideReady } = await open(episode)
    await pass(3000)
    await besideReady()
    expect(shown()).toEqual([B, undefined])
    await firstReady()
    await pass(10_000)
    expect(shown()[0]).toBe(B)
  },
)

it('on mobile data nothing above the silent file is opened beside it', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'cellular' } })
  files[1]!.resolution = 2160
  files[2]!.resolution = 720
  const { files: shown } = await open(episode)
  await pass(3000)
  expect(shown()).toEqual([A, C])
  expect(resolved.map((r) => r.expectedFile)).toEqual([undefined, C])
})

it('on mobile data a height nobody knows opens no 4K beside it', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'cellular' } })
  const unknown = { resolution: undefined as unknown as number }
  files = [file(1, 'a'), file(2, 'b'), file(3, 'c'), file(4, 'd')]
  Object.assign(files[0]!, unknown)
  files[1]!.resolution = 2160
  Object.assign(files[2]!, unknown)
  files[3]!.resolution = 720
  const { files: shown } = await open(episode)
  await pass(3000)
  expect(shown()).toEqual([A, files[3]!.fileId])
  expect(resolved).toHaveLength(2)
})

/** Torrents of this browser side by side, each with its first bytes `opens` ms
 * after it was asked for. Gives the file on the screen, and what was asked. */
async function torrentRace(
  props: FilmPlayerProps,
  opens: Record<string, number>,
) {
  const offer = ({ next, fileId }: ReturnType<typeof file>) => ({
    next,
    fileId,
    torrent: { infoHash: fileId.slice(0, 40), webTrackers: [] },
  })
  vi.spyOn(server, 'resolver').mockImplementation((body) => {
    resolved.push(body)
    const chosen = wantedFile(body)!
    return Response.json({
      ...chosen,
      ...listing(files),
      ...offer(chosen),
      beside: body.manual ? [] : files.slice(1).map(offer),
    })
  })
  vi.spyOn(motor, 'findLocalService').mockResolvedValue(null)
  vi.spyOn(torrents, 'browserTorrents').mockReturnValue(true)
  const asked: string[] = []
  vi.spyOn(torrents, 'openBrowserTorrent').mockImplementation(
    async ({ infoHash }) => {
      const id = infoHash[0]!
      asked.push(id)
      await new Promise((done) => setTimeout(done, opens[id]))
      return {
        url: '/stream/' + id,
        seen: () => ({ peers: 1, throughput: 100 }),
        close: () => {},
      }
    },
  )
  const { files: shown } = await open(props)
  return { shown: () => shown()[0], asked }
}

const inLanguage = (language: string) => ({
  ...episode.profile,
  preferredAudioLanguage: language,
})

it.each([
  ['1080p', 1080, 1500],
  ['4K', 2160, 2000],
])(
  'the original in %s, ready after an English dub, still plays without "Só estes"',
  async (_, resolution, opens) => {
    files = [file(1, 'a', ['ja']), file(2, 'b', ['en'])]
    files[0]!.resolution = resolution
    for (const row of files) Object.assign(row, { originalAudio: ['ja'] })
    const race = await torrentRace(
      { ...film, profile: inLanguage('original') },
      { a: opens, b: 1000 },
    )
    await pass(1900)
    await pass(opens)
    expect(race.shown()).toBe(A)
  },
)

it('an episode plays the 720p in her language, and not the English 1080p behind it', async () => {
  files = [file(1, 'a', ['ja']), file(2, 'b', ['en'])]
  files[0]!.resolution = 720
  const race = await torrentRace(
    { ...episode, profile: inLanguage('ja') },
    { a: 1000, b: 1000 },
  )
  await pass(1000)
  expect(race.shown()).toBe(A)
  expect(race.asked).toEqual(['a'])
})

it('with no file left in her language, the one ranked first still has its five seconds', async () => {
  files = [file(1, 'a', ['ja']), file(2, 'b', ['fr']), file(3, 'c', ['en'])]
  const held = Promise.withResolvers<void>()
  holds.set(B!, held.promise)
  const play = await open({ ...film, profile: inLanguage('ja') })
  await act(async () => void play.player().play(1, true))
  await pass(4000)
  held.resolve()
  await pass()
  // She is asked before a file in none of hers plays.
  await act(async () => play.player().askedFirst!.choose('another'))
  await pass()
  expect(play.files()[0]).toBe(B)
})

it('with "Só estes", a ready 1080p in her second language does not wait for its 4K', async () => {
  files = [file(1, 'a', ['ja']), file(2, 'b', ['en']), file(3, 'c', ['en'])]
  files[1]!.resolution = 2160
  const held = Promise.withResolvers<void>()
  holds.set(B!, held.promise)
  const play = await open({
    ...film,
    profile: {
      ...inLanguage('ja'),
      audioLanguages: ['ja', 'en'],
      onlyAudioLanguages: true,
    },
  })
  await act(async () => void play.player().play(1, true))
  await pass()
  // The race is over: hers are looked for once more before another plays.
  expect(resolved.at(-1)).toMatchObject({ requestedAudio: 'ja' })
  held.resolve()
  await pass()
  await act(async () => play.player().askedFirst?.choose('another'))
  await pass()
  expect(play.files()[0]).toBe(C)
})

const sharpFilm = { ...film, profile: episode.profile }

it.each([
  ['a debrid file', {}],
  ['a direct link', { addons: ['nuvio'], selfSufficient: true }],
])(
  'a film plays the 1080p beside a 4K that shows nothing, with no conversion: %s',
  async (_, kind) => {
    files[0]!.resolution = 2160
    files[1]!.resolution = 2160
    Object.assign(files[2]!, kind)
    const { files: shown, besideReady, firstReady } = await open(sharpFilm)
    await pass(2999)
    expect(resolved).toHaveLength(1)
    await pass(1)
    expect(shown()).toEqual([A, C])
    await besideReady()
    expect(shown()).toEqual([C, undefined])
    await firstReady()
    await pass(10_000)
    expect(shown()).toEqual([C, undefined])
    expect(resolved).toHaveLength(2)
  },
)

it('a film whose 4K has its picture opens nothing beside it', async () => {
  files[0]!.resolution = 2160
  const { files: shown, firstReady } = await open(sharpFilm)
  await pass(2000)
  await firstReady()
  await pass(10_000)
  expect(shown()).toEqual([A, undefined])
  expect(resolved).toHaveLength(1)
})

it('a film that only told its length is silent too', async () => {
  files[0]!.resolution = 2160
  const { video, files: shown } = await open(sharpFilm)
  Object.defineProperty(video, 'readyState', { value: 1 })
  await pass(3000)
  expect(shown()).toEqual([A, B])
})

it('a file to download never opens beside a silent 4K', async () => {
  files[0]!.resolution = 2160
  Object.assign(files[1]!, { toFetch: true })
  const { files: shown } = await open(sharpFilm)
  await pass(3000)
  expect(shown()).toEqual([A, C])
})

it.each([
  ['loads nothing until she taps', 1, false],
  ['refused to play the film', 2, true],
])(
  'the silence of a film counts from her tap when the browser %s',
  async (_, networkState, refuses) => {
    files[0]!.resolution = 2160
    const { player, video, files: shown } = await open(sharpFilm)
    let rests = networkState
    Object.defineProperties(video, {
      networkState: { get: () => rests },
      readyState: { value: refuses ? 1 : 0 },
      paused: { configurable: true, value: true },
    })
    await pass(1000)
    if (refuses) {
      video.play = () => Promise.reject(new DOMException('', 'NotAllowedError'))
      await act(async () => player().loaded(video))
      await pass(20_000)
      // Data that comes before the tap does not start the wait either.
      video.dispatchEvent(new Event('progress'))
    } else video.dispatchEvent(new Event('suspend'))
    await pass(9000)
    expect(resolved).toHaveLength(1)
    Object.defineProperty(video, 'paused', { value: false })
    rests = 2
    video.dispatchEvent(new Event('play'))
    await pass(2999)
    expect(resolved).toHaveLength(1)
    await pass(1)
    expect(shown()).toEqual([A, B])
  },
)

it.each([
  ['a film', sharpFilm],
  ['an episode', episode],
])(
  'a browser that rests by mistake opens the ready file beside %s after ten seconds, and downloads none',
  async (_, props) => {
    files[0]!.resolution = 2160
    Object.assign(files[1]!, { toFetch: true })
    const { video, files: shown } = await open(props)
    Object.defineProperties(video, {
      networkState: { value: 1 },
      readyState: { value: 0 },
      paused: { configurable: true, value: true },
    })
    video.dispatchEvent(new Event('suspend'))
    await pass(9999)
    expect(resolved).toHaveLength(1)
    await pass(2)
    expect(shown()).toEqual([A, C])
    await pass(60_000)
    expect(resolved.map(({ expectedFile }) => expectedFile)).not.toContain(B)
  },
)

it('a file that the debrid prepares is not asked for beside the next silent one', async () => {
  const D = 'd'.repeat(64)
  files = ['a', 'b', 'c', 'd'].map((id, at) => file(at + 1, id))
  files[0]!.resolution = files[1]!.resolution = 2160
  const resolver = server.resolver!
  vi.spyOn(server, 'resolver').mockImplementation(async (body, init) => {
    const given = await resolver(body, init)
    return body.expectedFile === C
      ? Response.json({ error: 'preparing' }, { status: 409 })
      : given
  })
  const { player, files: shown } = await open(sharpFilm)
  await pass(3000)
  expect(shown()).toEqual([A, D])
  await act(async () => void player().play(1, true))
  await pass()
  await act(async () => void player().attach(element(0)))
  const before = resolved.length
  await pass(3000)
  expect(shown()).toEqual([B, D])
  const asked = resolved.slice(before).map(({ expectedFile }) => expectedFile)
  expect(asked).toEqual([D])
})

it('leaving a film cancels what opens beside its silent 4K', async () => {
  files[0]!.resolution = 2160
  holds.set(B!, new Promise(() => {}))
  const requests = vi.spyOn(server, 'resolver')
  const { unmount } = await open(sharpFilm)
  await pass(3000)
  const signal = requests.mock.calls.at(-1)![1]!.signal!
  expect(signal.aborted).toBe(false)
  unmount()
  expect(signal.aborted).toBe(true)
})

it('a film with only lower files left opens none beside a silent 4K', async () => {
  only720Beside()
  await open(sharpFilm)
  await pass(10_000)
  expect(resolved).toHaveLength(1)
})

it.each([
  ['little memory', { deviceMemory: 2 }],
  ['data saving', { connection: { saveData: true } }],
])('a film opens nothing beside a silent 4K with %s', async (_, device) => {
  vi.stubGlobal('navigator', device)
  files[0]!.resolution = 2160
  await open(sharpFilm)
  await pass(10_000)
  expect(resolved).toHaveLength(1)
})

it('on mobile data a film opens nothing above the silent file', async () => {
  vi.stubGlobal('navigator', { connection: { type: 'cellular' } })
  files[1]!.resolution = 1440
  const { files: shown } = await open(sharpFilm)
  await pass(3000)
  expect(shown()).toEqual([A, C])
})

it('a film heard only in its original opens no dub beside a silent 4K', async () => {
  files = [file(1, 'a', ['en']), file(2, 'b'), file(3, 'c', ['en'])].map(
    (each) => ({ ...each, originalAudio: ['en'] }),
  )
  files[0]!.resolution = 2160
  const { files: shown } = await open({
    ...sharpFilm,
    profile: {
      ...sharpFilm.profile,
      preferredAudioLanguage: 'original',
      onlyAudioLanguages: true,
      audioLanguages: ['original'],
    },
  })
  await pass(3000)
  expect(shown()).toEqual([A, C])
  expect(resolved.at(-1)).toMatchObject({ requestedAudio: 'en' })
})

it('a film that the server converts keeps its own wait', async () => {
  files[0]!.resolution = 2160
  const { files: shown, waits } = await open(sharpFilm)
  await waits()
  await pass(2000)
  expect(shown()).toEqual([A, B])
  await waits(false)
  await pass(10_000)
  expect(resolved).toHaveLength(2)
})

it('a film whose conversion starts after the silence opens the 720p that is left', async () => {
  only720Beside()
  const { files: shown, waits, besideReady } = await open(sharpFilm)
  await pass(3500)
  expect(resolved).toHaveLength(1)
  await waits()
  await pass(1999)
  expect(resolved).toHaveLength(1)
  await pass(1)
  expect(shown()).toEqual([A, B])
  await besideReady()
  expect(shown()).toEqual([B, undefined])
})

it('a conversion that starts beside a 1080p leaves it its turn, and then the 720p', async () => {
  files[0]!.resolution = 2160
  files[2]!.resolution = 720
  const { files: shown, waits, besideFails } = await open(sharpFilm)
  await pass(3500)
  expect(shown()).toEqual([A, B])
  await waits()
  await pass(2500)
  expect(shown()).toEqual([A, B])
  await besideFails()
  await pass()
  expect(shown()).toEqual([A, C])
})

it.each<[string, (ms: number) => [number, number][]]>([
  ['its index, with no range yet', () => []],
  ['film', (ms) => [[0, ms / 1000]]],
  [
    'film before the index at the end of the file',
    (ms) => [
      [0, ms / 1000],
      [890, 900],
    ],
  ],
])('a film keeps its 4K while data comes: %s', async (_, ranges) => {
  files[0]!.resolution = 2160
  const { video, files: shown } = await open(sharpFilm)
  const arrives = (all: [number, number][]) => {
    Object.defineProperty(video, 'buffered', {
      configurable: true,
      value: {
        length: all.length,
        start: (at: number) => all[at]![0],
        end: (at: number) => all[at]![1],
      },
    })
    video.dispatchEvent(new Event('progress'))
  }
  Object.defineProperty(video, 'readyState', { value: 1 })
  for (let ms = 250; ms <= 5000; ms += 250) {
    arrives(ranges(ms))
    await pass(250)
  }
  expect(resolved).toHaveLength(1)
  // The same range again is no data, and with none nothing came at all.
  if (ranges(5000).length)
    for (let ms = 0; ms < 2500; ms += 250) {
      arrives(ranges(5000))
      await pass(250)
    }
  await pass(3000)
  expect(shown()).toEqual([A, B])
})

it('a film whose 4K breaks beside a silent file goes on at once', async () => {
  files[0]!.resolution = 2160
  const { player, files: shown } = await open(sharpFilm)
  await pass(3000)
  expect(shown()).toEqual([A, B])
  await act(async () => void player().play(1, true))
  await pass()
  expect(shown()).toEqual([B, undefined])
})

it('a film she picked stays alone while it shows nothing', async () => {
  files[1]!.resolution = 2160
  const { player, files: shown, besideReady } = await open(sharpFilm)
  await act(async () => void player().chooseSource(2))
  await pass()
  await besideReady()
  await act(async () => void player().attach(element(0)))
  await pass(10_000)
  expect(shown()).toEqual([B, undefined])
})

it('a file she picked stays alone, however long it takes', async () => {
  files[1]!.resolution = 2160
  const { player, files: shown, besideReady } = await open(episode)
  await act(async () => void player().chooseSource(2))
  await pass()
  await besideReady()
  await act(async () => void player().attach(element(0)))
  await pass(10_000)
  expect(shown()).toEqual([B, undefined])
})

it('leaving one page cancels only the files of that page', async () => {
  const held = Promise.withResolvers<void>()
  holds.set(B!, held.promise)
  files[0]!.resolution = 2160
  const requests = vi.spyOn(server, 'resolver')
  const one = await open(episode)
  const two = await open(episode)
  await pass(3000)
  const signals = requests.mock.calls.slice(-2).map(([, init]) => init!.signal!)
  one.unmount()
  expect(signals.map(({ aborted }) => aborted)).toEqual([true, false])
  held.resolve()
  await pass()
  await two.besideReady()
  expect(two.files()).toEqual([B, undefined])
})

it('keeps the resolved HD when the replacement UHD decoder fails before motion', async () => {
  files[1]!.resolution = 2160
  files[2]!.resolution = 720
  const { promise, resolve } = Promise.withResolvers<void>()
  holds.set(B!, promise)
  const { player, files: shown, besideReady } = await open(episode)
  await act(async () => void player().play(1, true))
  await pass(3000)
  expect(resolved.map((r) => r.expectedFile)).toEqual([undefined, B, C])
  resolve()
  await pass()
  await pass()
  expect(shown()).toEqual([B, C])
  await besideReady()
  await act(() => player().play(2, true))
  expect(shown()).toEqual([C, undefined])
  expect(resolved).toHaveLength(3)
})

it('reuses a pending HD request and releases it when the new UHD moves', async () => {
  files[1]!.resolution = 2160
  const uhd = Promise.withResolvers<void>()
  const hd = Promise.withResolvers<void>()
  holds.set(B!, uhd.promise)
  holds.set(C!, hd.promise)
  const { player, files: shown } = await open(episode)
  await act(async () => void player().play(1, true))
  await pass(3000)
  uhd.resolve()
  await pass()
  await pass()
  expect(shown()).toEqual([B, undefined])
  hd.resolve()
  await pass()
  expect(shown()).toEqual([B, C])
  expect(resolved).toHaveLength(3)
  void player().replacement!.source.converted!.ask()
  await act(async () => {
    player().recovered()
  })
  expect(shown()).toEqual([B, undefined])
  expect(conversions.at(-1)?.aborted).toBe(true)
})
