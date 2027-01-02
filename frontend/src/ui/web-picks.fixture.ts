// The site's player over the sessions of `slow-sessions.fixture`: what she picks
// by hand, on a network that falls and recovers (#6253). The page shows the film
// and the file beside it, and both share what the network brings.
import { watchStalls } from '@filmes/finder/playback-recovery'
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, renderHook } from '@testing-library/react'
import { vi } from 'vite-plus/test'
import controls from '../../../packages/finder/alignment-golden.json'
import { readAlignment } from './media-alignment'
import { film } from './film-props.fixture'
import { openStorage } from './open-storage'
import { Reel } from './reel.fixture'
import type { Result, Session } from './tv-page/slow-sessions.fixture'

/** What the browser says of itself. Without a network type, as on an iPhone,
 * nothing is compared. */
export const BROWSERS = {
  computer: { memory: 8, typed: true },
  phone: { memory: 4, typed: true },
  'phone with no network type': { memory: undefined, typed: false },
} as const
export type Browser = keyof typeof BROWSERS

const STEP_S = 0.5
const AHEAD_S = 60
/** What a file takes, in Mb for a second of film. */
const WEIGHS: Record<number, number> = { 1080: 8, 720: 4, 480: 2 }
const LETTERS = 'abcd'

type Screen = {
  reel: Reel
  url: string
  letter: string
  copy: Session['files'][number]
  played: number
  error?: number
}
type Body = {
  list?: boolean
  manual?: boolean
  from: number
  expectedFile?: string
  exactQuality?: number
  failedFiles?: string[]
}

export async function watches(given: Session, browser: Browser) {
  const { memory, typed } = BROWSERS[browser]
  const connection = Object.assign(
    new EventTarget(),
    typed && { type: given.kind },
  )
  vi.stubGlobal('navigator', { connection, deviceMemory: memory })
  for (const api of ['VideoDecoder', 'AudioDecoder', 'OffscreenCanvas'])
    vi.stubGlobal(api, class {})
  openStorage()?.clear()
  sessionStorage.clear()
  const clock = performance.now()
  const seconds = () => (performance.now() - clock) / 1000
  const files = given.files.map(({ height }, i) => ({
    next: i + 1,
    fileId: LETTERS[i]!.repeat(64),
    resolution: height,
    audio: ['pt-BR'],
    audioEvidence: 'confirmed' as const,
    addons: ['torrentio'],
  }))
  const result: Omit<Result, 'height'> = {
    stood: 0,
    changes: 0,
    openings: 0,
    beside: 0,
    read: 0,
    over: 0,
    on: '',
  }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('desfecho')) return new Response(null, { status: 204 })
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1], automatic: true })
    const body = JSON.parse(init!.body as string) as Body
    const { expectedFile, manual, from, exactQuality, failedFiles = [] } = body
    const found = expectedFile
      ? files.find(({ fileId }) => fileId === expectedFile)
      : manual
        ? files[from]
        : files
            .filter(({ fileId }) => !failedFiles.includes(fileId))
            .toSorted(
              (a, b) =>
                Number(b.resolution === exactQuality) -
                Number(a.resolution === exactQuality),
            )[0]
    if (!found) return Response.json({ error: 'no_source' }, { status: 404 })
    const wait = body.list ? 0 : given.files[found.next - 1]!.link
    if (wait) await new Promise((done) => setTimeout(done, wait * 1000))
    const letter = found.fileId[0]!
    return Response.json({
      ...found,
      originalAudio: ['pt-BR'],
      deliveryAttempt: found.fileId.slice(0, 32),
      url: `https://link.example/${letter}?${seconds()}`,
      linkId: 'link' + letter,
      sources: files.map(({ next }) => next),
      sourceDetails: files,
    })
  })
  const read = async (video: HTMLVideoElement, at: number) => {
    if (given.shows === 'nothing') return null
    const { samples, ...rest } = controls[video.muted ? given.shows : 'film']
    return {
      ...rest,
      language: 'pt',
      captions: null,
      continuousPcm: samples
        .map(({ pcm }, i) =>
          i === samples.length - 1 ? pcm : pcm.padEnd(250 * 8 * 4, '0'),
        )
        .join(''),
      samples: samples.map((each) => ({
        ...each,
        ms: each.ms + at,
        audioMs: each.audioMs + at,
      })),
    }
  }
  const props: FilmPlayerProps = {
    ...film,
    readAlignment: Object.assign(read, { allowed: readAlignment.allowed }),
  }
  const { result: hook, unmount } = renderHook(() =>
    usePlayer(props, () => undefined),
  )
  const player = () => hook.current

  function opens(url: string, begins: number): Screen {
    const letter = new URL(url).pathname[1]!
    const copy = given.files[LETTERS.indexOf(letter)]!
    const reel: Reel = new Reel(0, {
      webkitAudioDecodedByteCount: {
        get: () => (copy.fault === 'silent' ? 0 : reel.heard),
      },
    })
    const screen: Screen = { reel, url, letter, copy, played: 0 }
    result.openings++
    reel.paused = begins > 0
    reel.lasts = copy.fault === 'short' ? 3000 : 5400
    const { video } = reel
    video.play = async () => void (reel.paused = false)
    video.pause = () => void (reel.paused = true)
    const loads = () => {
      reel.from = reel.end = reel.at
      const asked = Number(new URL(url).search.slice(1))
      screen.error = seconds() - asked > given.good ? 4 : undefined
    }
    video.load = () => {
      result.openings++
      loads()
    }
    Object.defineProperties(video, {
      currentSrc: { value: url },
      error: { get: () => screen.error && { code: screen.error } },
      videoWidth: { value: Math.round((copy.height * 16) / 9) },
      videoHeight: { value: copy.height },
    })
    loads()
    return screen
  }
  await act(async () => void player().play(0))
  while (!player().source)
    await act(async () => void (await vi.advanceTimersByTimeAsync(500)))
  let shown = opens(player().source!.url, 0)
  let beside: Screen | undefined
  let unwatch = () => {}
  async function takes(screen: Screen) {
    shown = screen
    const { video } = screen.reel
    unwatch()
    unwatch = watchStalls(
      video,
      async () => 0,
      () => {
        const { source } = player()
        if (source) void player().play(source.next, true, 'stalled')
      },
      () => player().rescueVideo(player().source?.fileId),
      () => player().dropRescue(),
    )
    await act(async () => void player().attach(video))
    const seeking = () => player().seeking(video)
    video.addEventListener('seeking', seeking)
    await act(async () => player().loaded(video))
    video.removeEventListener('seeking', seeking)
    await act(async () => player().recovered())
    screen.reel.paused = false
  }
  await takes(shown)
  shown.reel.at = 40
  shown.reel.from = 0
  shown.reel.end = 40 + given.held

  const shares = (brings: number) => {
    const open = [shown, beside].filter((each) => each !== undefined)
    for (const { reel } of open) reel.rate = 0
    const reads = open
      .filter(
        ({ reel, error }) =>
          !error &&
          reel.video.preload !== 'metadata' &&
          reel.end - reel.at < AHEAD_S,
      )
      .sort((a, b) => a.copy.sends - b.copy.sends)
    let left = brings
    for (const [i, screen] of reads.entries()) {
      const { copy, reel } = screen
      const gets = Math.min(copy.sends, left / (reads.length - i))
      left -= gets
      reel.rate = gets / WEIGHS[copy.height]!
      const bytes = (gets * STEP_S) / 8
      result.read += bytes
      if (screen !== shown) result.beside += bytes
    }
  }
  let pausedUntil = -1
  let asked: { source: number } | { quality: number } | undefined
  let reached = false
  let stoodSince = 0
  const isHers = ({ letter, copy }: Screen) =>
    asked && 'source' in asked
      ? letter === LETTERS[asked.source - 1]
      : copy.height === asked?.quality
  let on = 'a'
  for (let step = 0; step * STEP_S < given.lasts; step++) {
    const now = step * STEP_S
    const { video } = shown.reel
    if (now % 5 === 0)
      await act(async () => void connection.dispatchEvent(new Event('change')))
    const does = given.acts.get(now)
    if (does === 'pause') {
      pausedUntil = now + 10
      await act(async () => {
        shown.reel.paused = true
        player().save(video)
      })
    } else if (does === 'ahead' || does === 'back')
      await act(async () => {
        video.currentTime += does === 'ahead' ? 90 : -30
        player().seeking(video)
      })
    else if (typeof does === 'object') {
      asked = does
      reached = false
      await act(async () => {
        if ('source' in does) void player().chooseSource(does.source)
        else void player().chooseQuality(does.quality)
      })
    }
    if (now === pausedUntil)
      await act(async () => {
        shown.reel.paused = false
        video.dispatchEvent(new Event('play'))
      })
    const { source, replacement } = player()
    if (source && source.url !== shown.url) {
      await takes(beside?.url === source.url ? beside : opens(source.url, 0))
      if (now < pausedUntil) shown.reel.paused = true
      if (shown === beside) beside = undefined
    }
    const next = player().replacement ?? replacement
    if (!player().replacement) beside = undefined
    else if (next && next.source.url !== beside?.url) {
      beside = opens(next.source.url, 1)
      const { reel } = beside
      await act(async () => player().placed(reel.video))
    }
    shares(given.network[Math.floor(now / 5)]!)
    const { at } = shown.reel
    shown.reel.goes(!shown.error && source !== undefined)
    const moved = shown.reel.at - at
    shown.played += moved
    await act(async () => player().track(shown.reel.video))
    if (beside) {
      const { reel } = beside
      const before = reel.at
      reel.goes(!beside.error)
      beside.played += reel.at - before
      if (beside.error || reel.video.readyState > 2)
        await act(async () => player().replacement?.check(reel.video))
    }
    for (const each of [shown, beside])
      if (each?.copy.fault === 'breaks' && each.played > 12) each.error ??= 2
    if (shown.error && !player().pending && !player().failure && source)
      await act(async () => void player().play(source.next, true, 'error'))
    if (now >= pausedUntil) result.stood += Math.max(0, STEP_S - moved)
    if (asked && moved > 0) {
      if (isHers(shown)) {
        if (!reached || shown.letter !== on.at(-1)) stoodSince = 0
        reached = true
      } else if (
        reached &&
        (!stoodSince ||
          ('quality' in asked && shown.copy.height > asked.quality))
      )
        result.over += moved
    }
    // A film that comes in bits stands too.
    if (reached && moved < STEP_S && now >= pausedUntil) stoodSince += STEP_S
    if (moved > 0 && shown.letter !== on.at(-1)) on += shown.letter
    await act(async () => void (await vi.advanceTimersByTimeAsync(500)))
  }
  unwatch()
  const failed = player().failure !== undefined
  unmount()
  return {
    ...result,
    on,
    failed,
    changes: on.length - 1,
    height: shown.copy.height,
    hers: reached ? isHers(shown) : undefined,
  }
}
