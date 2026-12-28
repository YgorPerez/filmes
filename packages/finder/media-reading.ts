// How a film's element reads its file: whether it rests on purpose, and how
// another film has it wait (#5001). The browser reads a plain address by
// itself; a stream the page builds and a playlist each say their own way.

import { heldUntil } from './playback-recovery.ts'

type Reading = {
  /** It holds all it may, and reads no more for now. */
  rests: () => boolean
  /** Reads no more while `on`. */
  hold: (on: boolean) => void
}
const readings = new WeakMap<HTMLVideoElement, Reading>()

/** `element` is read by `reading`, until the returned function runs. */
export function readBy(element: HTMLVideoElement, reading: Reading) {
  readings.set(element, reading)
  return () => {
    if (readings.get(element) === reading) readings.delete(element)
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

export const readingRests = (element: HTMLVideoElement) =>
  readingOf(element).rests()
export const holdReading = (element: HTMLVideoElement, on: boolean) =>
  readingOf(element).hold(on)

/** Where the film that `element` holds around its place ends, in ms. */
export const heldTo = (element: HTMLVideoElement) =>
  heldUntil(element.buffered, element.currentTime) * 1000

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
