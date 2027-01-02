// How a film's element reads its file: whether it rests on purpose, and how
// another film has it wait (#5001). The browser reads a plain address by
// itself; a stream the page builds and a playlist each say their own way.

import { isShortEpisode } from '@filmes/engine/episode-duration'
import { audioRole } from './audio-role.ts'
import { languageBase } from './language-lists.ts'
import { Delivery, unknownDelivery } from './delivery.ts'
import { measure, measuring, notMeasured } from './playback-start-guard.ts'
import { outputResolution } from './playback-lifecycle.ts'
import { heldUntil } from './playback-recovery.ts'
import { ENOUGH_MS, READY_MS, type FilmLook } from './slow-file.ts'

type Reading = {
  firstFragmentAt?: number
  /** The segments the Motor is making or bringing, by the kind of each. */
  asked?: Map<string, object>
  /** Only a closed media playlist knows its full length. */
  playlistDuration?: () => number | undefined
  /** It holds all it may, and reads no more for now. */
  rests: () => boolean
  /** Reads no more while `on`. */
  hold: (on: boolean) => void
}
export const recoveryDelay = (delay: number) =>
  Math.min(READY_MS, delay ? delay * 2 : ENOUGH_MS)

const readings = new WeakMap<HTMLVideoElement, Reading>()

/** An open playlist only describes a window, even if that window is long.
 * A closed rendition knows its duration before the element catches up. */
export function episodeSeconds(
  video: HTMLVideoElement,
  runtime?: number | null,
) {
  const playlist = runtime && readings.get(video)?.playlistDuration
  return playlist ? playlist() : video.duration
}

/** An early end can prove a short play, never a complete open playlist. */
export function episodeLength(
  video: HTMLVideoElement,
  runtime?: number | null,
  ended = video.ended,
) {
  if (!runtime) return
  const seconds = episodeSeconds(video, runtime)
  if (seconds === undefined) {
    if (ended && isShortEpisode(video.duration * 1000, runtime)) return 'short'
    return 'pending'
  }
  if (isShortEpisode(seconds * 1000, runtime)) return 'short'
}

const heldBack = new WeakSet<HTMLVideoElement>()
const deliveries = new WeakMap<HTMLVideoElement, Delivery | null>()

/** `element` is read by `reading`, until the returned function runs. */
export function readBy(element: HTMLVideoElement, reading: Reading) {
  readings.set(element, reading)
  heldBack.delete(element)
  deliveries.delete(element)
  const reset = measuring(() => deliveries.get(element)?.reset())
  measure(() => {
    element.addEventListener('seeking', reset)
    element.addEventListener('pause', reset)
    // Only enable sampling when both interruptions can reset the window.
    deliveries.set(element, null)
  })
  return () => {
    measure(() => element.removeEventListener('seeking', reset))
    measure(() => element.removeEventListener('pause', reset))
    if (readings.get(element) === reading) {
      readings.delete(element)
      deliveries.delete(element)
    }
  }
}

function stopped(element: HTMLVideoElement) {
  if (element.seeking) return 'seek'
  if (element.readyState < 2 && !element.played.length) return 'preparing'
  if (element.paused || heldBack.has(element)) return 'held'
  if (readings.get(element)?.rests()) return 'full'
}

/** The timeline observes the reader without resetting its delivery window. */
export function observedRate(element: HTMLVideoElement) {
  const delivery = deliveries.get(element)
  if (!delivery || stopped(element)) return null
  return delivery.sample(performance.now()).bytesPerSecond
}

export function deliveryOf(element: HTMLVideoElement) {
  const delivery = deliveries.get(element)
  if (!delivery) return unknownDelivery('unsupported')
  const state = stopped(element)
  if (!state) return delivery.sample(performance.now())
  delivery.reset()
  return unknownDelivery(state)
}

/** Only the playback body, after headers, outside appends and buffer waits.
 * A new run (seek, track or route change) owns a fresh window. */
export async function readFilm(
  element: HTMLVideoElement,
  run: object,
  reader: ReadableStreamDefaultReader<Uint8Array>,
) {
  const current = deliveries.get(element)
  if (current === undefined) return reader.read()
  const delivery = current ?? new Delivery()
  if (!current) deliveries.set(element, delivery)
  const broke = (error: unknown) => {
    if (deliveries.get(element) === delivery) deliveries.delete(element)
    notMeasured(error)
  }
  const finish = measure(() => {
    if (stopped(element)) return delivery.reset()
    return delivery.start(run, performance.now())
  }, broke)
  if (!finish) return reader.read()
  let bytes = 0
  try {
    const result = await reader.read()
    bytes = result.value?.byteLength ?? 0
    return result
  } finally {
    measure(() => finish(performance.now(), bytes), broke)
  }
}

/** The browser's own reading: it goes idle when it holds enough, and with
 * `metadata` it asks for no more of an element that is paused. */
const native = (element: HTMLVideoElement): Reading => ({
  rests: () => element.networkState === HTMLMediaElement.NETWORK_IDLE,
  hold: (on) => {
    const preload = on ? 'metadata' : 'auto'
    if (element.preload !== preload) element.preload = preload
  },
})
const readingOf = (element: HTMLVideoElement) =>
  readings.get(element) ?? native(element)

/** Only the first main media request proves the playlist opened. An init
 * segment, a subtitle or another attempt cannot buy more startup time. */
export function fragmentLoading(
  element: HTMLVideoElement,
  fragment: { type: string; sn: number | 'initSegment' },
) {
  const reading = readings.get(element)
  if (reading && fragment.type === 'main' && typeof fragment.sn === 'number')
    reading.firstFragmentAt ??= performance.now()
}

export const firstFragmentAt = (element: HTMLVideoElement) =>
  readings.get(element)?.firstFragmentAt

/** The reader of `element` asked the Motor for a segment of this `kind`. One
 * that fails stays asked while hls.js asks for it again. Gives how to say that
 * it came, or that nobody wants it any more. */
export function askSegment(element: HTMLVideoElement, kind: string) {
  const reading = readings.get(element)
  if (!reading) return
  const asked = (reading.asked ??= new Map())
  const request = {}
  asked.set(kind, request)
  return () => {
    if (asked.get(kind) === request) asked.delete(kind)
  }
}

/** No segment comes any more: hls.js gave up. */
export const forgetSegments = (element: HTMLVideoElement) =>
  readings.get(element)?.asked?.clear()

/** Whether the film stands with nothing ahead of it and the Motor owes the
 * segment that goes there. It is slow then, and not stuck: the Motor answers
 * once it gives up (#6022). */
export const awaitsSegment = (element: HTMLVideoElement) =>
  Boolean(readings.get(element)?.asked?.size) &&
  heldTo(element) - element.currentTime * 1000 < 1000

/** Whether the browser reads the file by itself, from its own address. */
export const readsAlone = (element: HTMLVideoElement, url: string) =>
  !readings.has(element) &&
  element.currentSrc === new URL(url, document.baseURI).href

export const readingRests = (element: HTMLVideoElement) =>
  readingOf(element).rests()
export function holdReading(element: HTMLVideoElement, on: boolean) {
  if (on) {
    heldBack.add(element)
    deliveries.get(element)?.reset()
  } else heldBack.delete(element)
  readingOf(element).hold(on)
}

/** Where the film that `element` holds around its place ends, in ms. */
export const heldTo = (element: HTMLMediaElement) =>
  heldUntil(element.buffered, element.currentTime) * 1000

/** What a file's buffer may lack of its end, in ms. */
const ENDS_MS = 1000

/** One look at the film of `element`, which is at `at` of `duration`, in ms:
 * how much it holds, and whether it still reads or stands with nothing. */
export function lookAt(
  element: HTMLVideoElement,
  at: number,
  duration?: number,
) {
  const held = Math.max(0, heldTo(element) - at)
  const left = duration ? duration - at : undefined
  const film: FilmLook = { at, held, left, speed: element.playbackRate }
  const ends = left !== undefined && left - held <= ENDS_MS
  return {
    film,
    reads: !ends && !readingRests(element),
    stands: element.readyState < HTMLMediaElement.HAVE_FUTURE_DATA,
  }
}

/** A master has no proof that two renditions carry the same episode cut,
 * dialogue and cues at the handoff. Keep just the startup rendition before
 * hls.js starts loading. Even error recovery cannot switch to another cut. */
export function pinEpisode(
  engine: {
    media?: HTMLMediaElement | null
    levels: readonly { height: number }[]
    firstAutoLevel: number
    removeLevel(index: number): void
  },
  picked: number | undefined,
  ceiling: number,
) {
  const { levels } = engine
  // A direct media playlist (the Motor's remux) has no variant heights.
  if (levels.length === 1 && !levels[0]!.height) return true
  const first =
    picked === undefined
      ? engine.firstAutoLevel
      : levels.findIndex((level) => level.height === picked)
  function highestFit(limit: number) {
    let best = -1
    for (const [index, level] of levels.entries()) {
      if (level.height <= limit && level.height > (levels[best]?.height ?? 0))
        best = index
    }
    return best
  }
  let keep = first
  if (picked === undefined && engine.media) {
    const output = outputResolution(engine.media)
    if (output && (levels[first]?.height ?? 0) > Math.min(ceiling, output)) {
      const fit = highestFit(Math.min(ceiling, output))
      if (fit >= 0) keep = fit
    }
  }
  if (!levels[keep]?.height || levels[keep]!.height > ceiling) {
    if (picked !== undefined) return false
    keep = highestFit(ceiling)
    if (keep < 0) return false
  }
  for (let index = levels.length - 1; index >= 0; index--)
    if (index !== keep) engine.removeLevel(index)
  return true
}

/** Resolver evidence for a complete VOD rendition. The timeline identifies
 * the source clock, edits the full ordered cut list. Never infer either from
 * durations, filenames, group labels or nominal fragment start times. */
export type EpisodeRendition = {
  local?: boolean
  uri: string
  episode: string
  duration: number
  timeline: string
  edits: string
  audio: string
  subtitles: string | null
}

type EpisodeEngine = {
  media: HTMLMediaElement | null
  firstAutoLevel: number
  currentLevel: number
  autoLevelCapping: number
  nextAutoLevel?: number
  bandwidthEstimate: number
  audioTrack: number
  audioTracks: readonly {
    groupId: string
    url: string
    lang?: string
    name?: string
    characteristics?: string
  }[]
  levels: readonly {
    uri: string
    height: number
    bitrate: number
    videoCodec?: string
    audioGroups?: (string | undefined)[]
    subtitleGroups?: (string | undefined)[]
  }[]
  removeLevel(index: number): void
}

/** Adapt only future fragments of the verified cut. No seek, flush,
 * replacement element, or change to an external cue track. */
export function followEpisode(
  engine: EpisodeEngine,
  episode: string,
  originals: readonly string[],
  proof: readonly EpisodeRendition[],
  ceiling: number,
) {
  const video = engine.media
  const first = engine.levels[engine.firstAutoLevel]
  if (
    !video ||
    !first ||
    !Number.isFinite(first.height) ||
    first.height <= 0 ||
    first.height > ceiling ||
    !first.videoCodec
  )
    return
  const evidence = (uri: string) => {
    const matches = proof.filter(
      (item) => item.uri === uri && item.episode === episode,
    )
    return matches.length === 1 ? matches[0] : undefined
  }
  const base = evidence(first.uri)
  const group = first.audioGroups?.[0]
  // Only external page cues or captions off. In-band cues cannot be proven.
  if (
    !base?.timeline ||
    !base.edits ||
    !base.audio ||
    !originals.length ||
    base.subtitles !== null ||
    !group ||
    first.audioGroups?.length !== 1 ||
    first.subtitleGroups?.length ||
    !Number.isFinite(base.duration) ||
    base.duration <= 0
  )
    return
  for (let i = engine.levels.length - 1; i >= 0; i--) {
    const level = engine.levels[i]!
    if (level === first) continue
    const item = evidence(level.uri)
    if (
      !item ||
      item.local !== base.local ||
      item.timeline !== base.timeline ||
      item.edits !== base.edits ||
      item.audio !== base.audio ||
      item.subtitles !== null ||
      item.duration !== base.duration ||
      level.videoCodec !== first.videoCodec ||
      level.audioGroups?.length !== 1 ||
      level.audioGroups[0] !== group ||
      level.subtitleGroups?.length ||
      !Number.isFinite(level.height) ||
      level.height <= 0 ||
      level.height === first.height ||
      !Number.isFinite(level.bitrate) ||
      level.height > ceiling ||
      level.bitrate <= 0
    )
      engine.removeLevel(i)
  }
  // A high startup level can have proven lower siblings. Keep the
  // bitrate ordering used by hls.js and its level indices.
  if (
    engine.levels.some(
      (level, i) => i > 0 && level.height <= engine.levels[i - 1]!.height,
    )
  )
    return
  engine.autoLevelCapping = engine.levels.indexOf(first)
  let delay = 0
  let recovery: { at: number; reserve: number; cap: number } | undefined
  function limit(cap: number) {
    engine.autoLevelCapping = cap
    if (base?.local) engine.nextAutoLevel = cap
  }
  function retreat(cap: number) {
    recovery = undefined
    if (!delay || cap < engine.autoLevelCapping) delay = recoveryDelay(delay)
    limit(cap)
  }
  const events = ['error', 'emptied', 'ended']
  let stopped = false
  let suspended = false
  let soughtAt = -1
  function seek() {
    soughtAt = performance.now()
    suspend()
  }
  function suspend() {
    suspended = true
    recovery = undefined
    if (engine.media === video) {
      limit(Math.min(engine.autoLevelCapping, Math.max(0, engine.currentLevel)))
    }
  }
  function resume() {
    // The manifest stays attached. Only a fresh playback sample can widen the cap.
    if (!video?.paused && !video?.seeking) suspended = false
  }
  function cancel() {
    if (stopped) return
    stopped = true
    video?.removeEventListener('timeupdate', check)
    video?.removeEventListener('pause', suspend)
    video?.removeEventListener('seeking', seek)
    video?.removeEventListener('playing', resume)
    video?.removeEventListener('seeked', resume)
    for (const event of events) video?.removeEventListener(event, cancel)
    suspend()
  }
  function check() {
    if (!video || engine.media !== video || video.error || video.ended)
      return cancel()
    if (suspended || video.seeking || video.paused) return
    const reserve = heldTo(video) - video.currentTime * 1000
    const voice = engine.audioTracks[engine.audioTrack]
    if (
      !base ||
      video.readyState < 3 ||
      !Number.isFinite(video.duration) ||
      Math.abs(video.duration - base.duration) > 0.00001 ||
      !(video.currentTime > 0) ||
      video.currentTime >= video.duration ||
      !engine.levels[engine.currentLevel] ||
      !Number.isFinite(engine.bandwidthEstimate)
    ) {
      recovery = undefined
      return
    }
    const spoken = voice?.lang && languageBase(voice.lang)
    if (
      !spoken ||
      !voice ||
      audioRole({ language: voice.lang, name: voice.name }) !== 'main' ||
      voice.characteristics?.includes('describes-video') ||
      voice.url !== base.audio ||
      voice.groupId !== group ||
      !originals.some((tag) => languageBase(tag) === spoken)
    )
      return cancel()
    // The loopback rate includes encoding time. A solid-colour picture
    // can cost as much to decode but transfer almost no bytes. Both tiers
    // read the same input. Spend only the reserve already in the element.
    const output = outputResolution(video) ?? ceiling
    if (reserve < READY_MS) {
      if ((video.duration - video.currentTime) * 1000 > READY_MS) retreat(0)
      return
    }
    let cap = 0
    while (engine.levels[cap + 1] && engine.levels[cap + 1]!.height <= output)
      cap++
    if (cap < engine.autoLevelCapping) limit(cap)
    if (!base.local) {
      while (
        cap > 0 &&
        engine.levels[cap]!.bitrate * 1.25 > engine.bandwidthEstimate
      )
        cap--
    }
    if (cap < engine.autoLevelCapping) return retreat(cap)
    if (cap === engine.autoLevelCapping) {
      recovery = undefined
      return limit(cap)
    }
    if (!recovery || recovery.cap !== cap || video.currentTime < recovery.at)
      recovery = { at: video.currentTime, reserve, cap }
    // Require the reader to replace at least what played during the window.
    if (
      (video.currentTime - recovery.at) * 1000 >= delay &&
      reserve >= recovery.reserve
    ) {
      recovery = undefined
      limit(cap)
    }
  }
  for (const event of events) video.addEventListener(event, cancel)
  video.addEventListener('pause', suspend)
  video.addEventListener('seeking', seek)
  video.addEventListener('playing', resume)
  video.addEventListener('seeked', resume)
  video.addEventListener('timeupdate', check)
  // hls.js can report no growth on a level switch after MSE already
  // holds the entire fragment. Require continuous A/V up to its end.
  function onError(
    _event: string,
    data: {
      details: string
      fatal: boolean
      response?: { code?: number }
      frag?: {
        type: string
        start: number
        end: number
        level?: number
        stats?: { loading: { start: number } }
      }
    },
  ) {
    if (stopped || !video || video.seeking || engine.media !== video) return
    const frag = data.frag
    if (
      frag &&
      (frag.end <= video.currentTime ||
        (frag.stats && frag.stats.loading.start < soughtAt))
    )
      return
    const code = data.response?.code
    const failedFragment =
      (frag?.type === 'main' || frag?.type === 'audio') &&
      (data.details === 'fragLoadError' || data.details === 'fragLoadTimeOut')
    if (failedFragment) {
      // Audio indices are independent of the video ladder. A smaller cap
      // does not invalidate a refusal from a fragment already in flight.
      const level = frag.type === 'main' ? frag.level : undefined
      if (code && [401, 403, 404, 410].includes(code)) {
        cancel()
        if (level !== undefined && level > 0) limit(0)
        return
      }
      if (level !== undefined && level > engine.autoLevelCapping) return
    }
    // Pausing keeps the same requests alive, but their timing cannot
    // establish delivery or a stall until playback resumes.
    if (suspended || video.paused) return
    if (
      base?.local &&
      !video.error &&
      data.details === 'bufferAppendNoProgress' &&
      data.fatal === false &&
      frag?.type === 'main' &&
      frag.start >= video.currentTime &&
      frag.end > frag.start
    ) {
      const ranges = video.buffered
      for (let i = 0; i < ranges.length; i++)
        if (
          ranges.start(i) <= video.currentTime &&
          ranges.end(i) + 0.001 >= frag.end
        )
          return
    }
    if (
      !data.fatal &&
      (data.details === 'bufferStalledError' || failedFragment)
    )
      return retreat(0)
    cancel()
    // currentLevel is the frame on screen, which may already be UHD.
    // Let hls.js retry the same sequence number on the proven low tier.
    if (base?.local) limit(0)
  }
  // hls.js clears nextAutoLevel on FRAG_LOADED. Recheck reserve
  // before it asks for another fragment, even between timeupdates.
  function loaded() {
    if (!stopped && base?.local && engine.autoLevelCapping > 0) check()
  }
  return Object.assign(cancel, { onError, loaded })
}

export type Playlist = {
  readonly engine: {
    readonly currentLevel?: number
    readonly levels?: readonly {
      details?: { live: boolean; totalduration: number } | null
    }[]
    readonly config: { maxBufferLength: number; maxMaxBufferLength?: number }
    startLoad?: () => void
    stopLoad?: () => void
  } | null
} | null

/** Seconds of a playlist's piece at most: with less room than that, hls.js
 * waits for the film to go on. */
const PIECE = 6

/** A playlist is read by hls.js, once `media` has it, or by the browser. */
export function playlistReading(
  element: HTMLVideoElement,
  media: () => Playlist,
): Reading {
  const own = native(element)
  let held = false
  return {
    playlistDuration() {
      const engine = media()?.engine
      const levels = engine?.levels
      const index = levels?.length === 1 ? 0 : engine?.currentLevel
      const details = index === undefined ? undefined : levels?.[index]?.details
      if (!engine && element.ended) return element.duration
      if (
        details?.live === false &&
        Number.isFinite(details.totalduration) &&
        details.totalduration > 0
      )
        return details.totalduration
    },
    rests() {
      const engine = media()?.engine
      if (!engine) return own.rests()
      const { maxBufferLength, maxMaxBufferLength = Infinity } = engine.config
      const most = Math.min(maxBufferLength, maxMaxBufferLength)
      return heldTo(element) / 1000 - element.currentTime >= most - PIECE
    },
    hold(on) {
      const engine = media()?.engine
      if (!engine) return own.hold(on)
      if (held === on) return
      held = on
      if (on) engine.stopLoad?.()
      else engine.startLoad?.()
    },
  }
}
