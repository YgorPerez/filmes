// How a film's element reads its file: whether it rests on purpose, and how
// another film has it wait (#5001). The browser reads a plain address by
// itself; a stream the page builds and a playlist each say their own way.

import { Delivery, unknownDelivery } from './delivery.ts'
import { measure, measuring, notMeasured } from './playback-start-guard.ts'
import { heldUntil } from './playback-recovery.ts'
import type { FilmLook } from './slow-file.ts'

type Reading = {
  /** It holds all it may, and reads no more for now. */
  rests: () => boolean
  /** Reads no more while `on`. */
  hold: (on: boolean) => void
}
const readings = new WeakMap<HTMLVideoElement, Reading>()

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
export const heldTo = (element: HTMLVideoElement) =>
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

type Segment = {
  start: number
  duration: number
  cc: number
  programDateTime: number | null
  gap?: boolean
}

type Rendition = {
  height: number
  bitrate: number
  videoCodec?: string
  audioGroups?: (string | undefined)[]
  subtitleGroups?: (string | undefined)[]
  details?: { live: boolean; fragments: readonly Segment[] }
}

type EpisodeReader = {
  media: HTMLMediaElement | null
  levels: readonly Rendition[]
  currentLevel: number
  maxAutoLevel: number
  autoLevelEnabled: boolean
  bandwidthEstimate: number
  audioTrack: number
  audioTracks: readonly { groupId: string; url: string }[]
  nextAutoLevel: number
}

function aligned(a: Rendition, b: Rendition) {
  if (!a.details || !b.details || a.details.live || b.details.live) return false
  const { fragments } = b.details
  return (
    fragments.length > 0 &&
    fragments.length === a.details.fragments.length &&
    a.details.fragments.every((part, index) => {
      const other = fragments[index]
      return (
        other &&
        !part.gap &&
        !other.gap &&
        part.cc === other.cc &&
        part.start === other.start &&
        part.duration === other.duration &&
        Number.isFinite(part.programDateTime) &&
        part.programDateTime === other.programDateTime
      )
    })
  )
}

/** Only suggest the next segment of the same master playlist. Keep the
 * decoder, buffered picture, selected external audio and text tracks alive.
 * Independent files and unseen timelines stay in the manual menu. */
export function upgradeEpisode(
  element: HTMLVideoElement,
  engine: EpisodeReader,
  ceiling: number,
) {
  if (
    engine.media !== element ||
    !engine.autoLevelEnabled ||
    element.paused ||
    element.seeking ||
    element.ended ||
    element.error ||
    element.readyState < 3 ||
    !(element.currentTime > 0) ||
    heldTo(element) - element.currentTime * 1000 < 20_000
  )
    return
  const current = engine.levels[engine.currentLevel]
  const voice = engine.audioTracks[engine.audioTrack]
  if (!current?.height || !current.videoCodec || !voice?.url) return
  const sameVoice = (level: Rendition) =>
    level.audioGroups?.length === 1 && level.audioGroups[0] === voice.groupId
  if (!sameVoice(current)) return
  let best = current.height
  let next = -1
  engine.levels.forEach((level, index) => {
    if (
      index <= engine.maxAutoLevel &&
      level.height > best &&
      level.height <= ceiling &&
      level.bitrate > 0 &&
      level.bitrate * 1.25 <= engine.bandwidthEstimate &&
      level.videoCodec === current.videoCodec &&
      sameVoice(level) &&
      JSON.stringify(level.subtitleGroups) ===
        JSON.stringify(current.subtitleGroups) &&
      aligned(current, level)
    ) {
      best = level.height
      next = index
    }
  })
  if (next >= 0) engine.nextAutoLevel = next
}

type Playlist = {
  readonly engine: {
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
