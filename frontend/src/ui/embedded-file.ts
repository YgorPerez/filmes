// A file whose tracks the page plays itself, whatever reads it: Mediabunny,
// from the file (embedded-audio-stream.ts), or Real-Debrid's converted pieces
// (converted-stream.ts). What both share of a <video> fed by Media Source
// Extensions is here, apart from Mediabunny, which is heavy.

import type { ConversionFailure } from '@filmes/finder/converted-file'
import type { EmbeddedTrack } from '@filmes/finder/embedded-audio'
import { STREAM_CHANGES } from '@filmes/finder/play-watch'
import { movesByItself } from '@filmes/finder/playback-start-watch'

/** How long a switch may take to show its first frame. */
const SWITCH_MS = 15_000

/** Why a switch did not happen; the player says it in Portuguese. `video`
 * is a picture the browser plays only from the file as it is; `converter`,
 * Real-Debrid's gave nothing of the track (#3004); `conversion`,
 * a Dolby track this device can neither play nor convert; `slow`, a picture
 * it converts or draws slower than it plays (#2878); `graphics`, the graphics
 * card that drew the picture was lost (#3159). */
export type SwitchFailure =
  | 'format'
  | 'connection'
  | 'converter'
  | 'memory'
  | 'video'
  | 'conversion'
  | 'slow'
  | 'graphics'

/** What the converter did instead of giving film: `refused`, with its status;
 * `empty`, an answer with none; `silent`, nothing in time; `unreachable`, no
 * answer at all. */
export type ConverterAnswer = ConversionFailure

/** Why the Finder's own path gave no file (#3619): `refused`, with its status;
 * `unreachable`, no answer at all; `format`, bytes that are no film the page
 * reads. */
export type Unread = {
  origin: 'refused' | 'unreachable' | 'format'
  status?: number
}

/** Hears why a play stopped, and what the converter did when it was that. */
export type Lost = (reason: SwitchFailure, converter?: ConverterAnswer) => void

export class EmbeddedSwitchError extends Error {
  constructor(
    readonly reason: SwitchFailure,
    readonly converter?: ConverterAnswer,
  ) {
    super('Embedded audio switch failed: ' + reason)
  }
}

export class RestrictedFile extends EmbeddedSwitchError {
  constructor(status = 451) {
    super('connection', { answer: 'refused', stage: 'first_byte', status })
  }
}

/** A failure as the player tells it: the browser's buffer or the decoder's
 * memory running out is `memory`; anything else unknown, `fallback`. */
export function failureOf(error: unknown, fallback: SwitchFailure) {
  if (error instanceof EmbeddedSwitchError) return error
  const text = error instanceof Error ? `${error.name} ${error.message}` : ''
  if (
    error instanceof RangeError ||
    /QuotaExceeded|out of memory|\bOOM\b/i.test(text)
  )
    return new EmbeddedSwitchError('memory')
  return new EmbeddedSwitchError(fallback)
}

export type EmbeddedFile = {
  /** Who reads it now: this page, from the file's host or through the
   * Finder's server (#3619), or Real-Debrid's converter. */
  readonly reader: 'page' | 'proxy' | 'motor' | 'converter'
  readonly tracks: EmbeddedTrack[]
  /** How long the file says it is, in seconds. */
  readonly duration?: number
  /** The browser cannot decode the picture as it is: played from the file,
   * it may give the sound alone (#2878). */
  readonly pictureConverts: boolean
  /** The browser would show the picture in wrong colours: it never plays the
   * file as it is (#3160). */
  readonly wrongColours?: boolean
  /** Plays the video with `track` on `element`, from `time`. Resolves once
   * the element can play there, or rejects and leaves nothing attached;
   * `lost` hears a read that fails after that. */
  play(
    element: HTMLVideoElement,
    track: number,
    time: number,
    lost?: Lost,
  ): Promise<EmbeddedPlayback>
  /** The same, without waiting for the element: the player watches its first
   * frame, and `lost` hears every failure once attached. */
  start(
    element: HTMLVideoElement,
    track: number,
    time: number,
    lost: Lost,
  ): Promise<EmbeddedPlayback>
  /** Whether what converts the file gives the film of `track` at `time` now;
   * only where it may be down (#2936). */
  gives?(track: number, time: number): Promise<boolean | 'refused'>
  dispose(): void
}

export type EmbeddedPlayback = {
  stop(): void
  /** What converts the file has sent nothing at all so far (#5751). */
  mute?(): boolean
}

/** Gives the element another stream of its file. */
export function changeStream(element: HTMLVideoElement, url: string) {
  element.dispatchEvent(new Event(STREAM_CHANGES))
  element.src = url
}

/** The element plays `media`; its URL goes once the two are bound, or the
 * element refuses it. */
export async function attach(element: HTMLVideoElement, media: MediaSource) {
  const url = URL.createObjectURL(media)
  const stop = new AbortController()
  try {
    await new Promise<void>((resolve, reject) => {
      media.addEventListener('sourceopen', () => resolve(), stop)
      element.addEventListener(
        'error',
        () => reject(new EmbeddedSwitchError('format')),
        stop,
      )
      changeStream(element, url)
    })
  } finally {
    stop.abort()
    URL.revokeObjectURL(url)
  }
}

/** Whether the element holds the picture at `time`, or from `early` seconds
 * after it: a stream may begin a little past the place it was asked for. */
export function covers(
  { buffered }: HTMLVideoElement,
  time: number,
  early = 0.5,
) {
  for (let index = 0; index < buffered.length; index++)
    if (buffered.start(index) <= time + early && buffered.end(index) > time)
      return true
  return false
}

/** Resolves once `element` can play at `time`, or where she went since;
 * rejects on a failure, which `listen` passes on, or gives at once when it
 * already came. */
export function playable(
  element: HTMLVideoElement,
  time: number,
  listen: (
    failed: (error: EmbeddedSwitchError) => void,
  ) => EmbeddedSwitchError | undefined,
) {
  return new Promise<void>((resolve, reject) => {
    const stop = new AbortController()
    const done = (error?: EmbeddedSwitchError) => {
      stop.abort()
      window.clearTimeout(deadline)
      if (error) reject(error)
      else resolve()
    }
    const check = (event?: Event) => {
      // A fresh element starts at 0; the stream starts at `time`, unless she
      // went elsewhere while it opened (#3223).
      if (event?.type === 'loadedmetadata' && !element.currentTime) {
        movesByItself(element)
        element.currentTime = time
      }
      if (element.error) done(new EmbeddedSwitchError('format'))
      else if (
        element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA &&
        covers(element, element.currentTime || time)
      )
        done()
    }
    const deadline = window.setTimeout(
      () => done(new EmbeddedSwitchError('connection')),
      SWITCH_MS,
    )
    const failure = listen(done)
    if (failure) return done(failure)
    const events = ['loadedmetadata', 'loadeddata', 'canplay', 'progress']
    for (const name of [...events, 'seeked', 'error'])
      element.addEventListener(name, check, { signal: stop.signal })
    check()
  })
}
