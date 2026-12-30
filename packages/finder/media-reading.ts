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

/** A master has no proof that two renditions carry the same episode cut,
 * dialogue and cues at the handoff. Keep just the startup rendition before
 * hls.js starts loading. Even error recovery cannot switch to another cut. */
export function pinEpisode(
  engine: {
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
  let keep = first
  if (!levels[first]?.height || levels[first]!.height > ceiling) {
    if (picked !== undefined) return false
    keep = levels.findIndex(
      (level) => level.height > 0 && level.height <= ceiling,
    )
    if (keep < 0) return false
  }
  for (let index = levels.length - 1; index >= 0; index--)
    if (index !== keep) engine.removeLevel(index)
  return true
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
