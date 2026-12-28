// What a browser's `<video>` shows of a playback start (#4326): when the
// picture moves, when the sound plays, and what stops them. It only looks, and
// changes nothing of what plays. The page of a TV runs it too, so it stays in
// what Chromium 68 has.
//
// The browser says `playing` and `canplay` before anything is on the screen,
// so neither is told. What each browser cannot say is never told as if it were
// known: `unsure` says since when.
import type { StartEvent } from './playback-start.ts'
import { startClock } from './start-intent.ts'
import { isElsewhere, isSeen } from './stutter-watch.ts'

/** How often it looks. */
export const LOOK_MS = 250
/** The film stood still this long: a stop. */
const STOPPED_MS = 1000
/** The film goes on this long and its picture, or its sound, does not. */
const LAGS_MS = 2000

type Video = HTMLVideoElement & {
  /** Chromium alone counts it. */
  webkitAudioDecodedByteCount?: number
  /** Firefox alone says it. */
  mozHasAudio?: boolean
  /** Safari alone lists them. */
  audioTracks?: { length: number }
}

const byItself = new WeakSet<HTMLVideoElement>()
/** The player, and not her, is about to send `video` elsewhere. */
export function movesByItself(video: HTMLVideoElement) {
  byItself.add(video)
}

export type Heard = {
  /** Whether this browser ever counted some sound: only then a zero is
   * silence. */
  counts: boolean
}

export function watchFilm(
  element: HTMLVideoElement,
  tell: (event: StartEvent) => void,
  heard: Heard,
) {
  const video: Video = element
  const byFrame = typeof video.requestVideoFrameCallback === 'function'
  const picture = {
    moving: false,
    /** When the last new frame came. */
    at: 0,
    /** A frame was ever told, so that none is a picture that stands still. */
    any: false,
    /** Of the film, the last frame that was on the screen. */
    last: undefined as number | undefined,
    shown: undefined as number | undefined,
  }
  const sound = {
    state: undefined as 'playing' | 'stopped' | 'none' | 'unknown' | undefined,
    at: 0,
    bytes: 0,
    /** What was decoded by then is not of what plays now. */
    before: 0,
  }
  /** The film's own clock: where it is, when it last moved, and since when it
   * runs. */
  const clock = {
    time: video.currentTime,
    at: 0,
    since: undefined as number | undefined,
  }
  let looked = startClock()
  let callback: number | undefined
  let over = false

  const runs = () => !video.paused && !video.ended && !video.seeking
  const decoded = () => video.webkitAudioDecodedByteCount

  /** Whether the film went on since the last look. */
  function advances(now: number, before: number) {
    const { currentTime } = video
    const on = runs() && currentTime > clock.time
    clock.time = currentTime
    if (!on) return false
    clock.at = now
    clock.since ??= before
    return true
  }

  function hears(
    state: 'playing' | 'stopped' | 'none' | 'unknown',
    at: number,
  ) {
    if (sound.state === state) return
    sound.state = state
    tell({ type: 'sound', state, at })
  }
  /** This browser counts no sound: all it may know is that there is none. */
  function uncounted(now: number) {
    if (!picture.moving || sound.state) return
    const none =
      video.mozHasAudio === false ||
      (video.audioTracks?.length === 0 && video.mozHasAudio === undefined)
    hears(none ? 'none' : 'unknown', now)
  }
  function listen(now: number, on: boolean) {
    const bytes = decoded()
    if (bytes === undefined) return uncounted(now)
    if (bytes > 0) heard.counts = true
    const more = bytes > sound.bytes
    sound.bytes = bytes
    const starts = sound.state !== 'playing' && bytes > sound.before
    if (!on || !(more || starts)) return
    sound.at = now
    hears('playing', now)
  }

  function moves(now: number) {
    picture.at = now
    clock.since ??= now
    listen(now, true)
    if (picture.moving) return
    picture.moving = true
    tell({ type: 'picture', moving: true, at: now })
    listen(now, true)
  }
  /** Only of a film that plays: asked of a paused one, Chromium opens and seeks
   * it in another order, and the player follows those events. */
  function asksFrame() {
    if (byFrame && !over && !video.paused && callback === undefined)
      callback = video.requestVideoFrameCallback(onFrame)
  }
  function onFrame(_: number, { mediaTime }: { mediaTime: number }) {
    callback = undefined
    if (over) return
    picture.any = true
    if (!runs()) picture.last = undefined
    else {
      if (picture.last !== undefined && mediaTime > picture.last)
        moves(startClock())
      picture.last = mediaTime
    }
    asksFrame()
  }
  /** Where the browser tells of no frame, how many it counts. */
  function countFrames(now: number, on: boolean) {
    const count = video.getVideoPlaybackQuality?.()
    if (!count) return
    const shown = count.totalVideoFrames - count.droppedVideoFrames
    const more = picture.shown !== undefined && shown > picture.shown
    picture.shown = shown
    if (!more || !on) return
    picture.any = true
    moves(now)
  }

  function stands(now: number) {
    if (!picture.moving || now - picture.at < STOPPED_MS) return
    const stopped = now - clock.at >= STOPPED_MS
    if (!stopped && now - picture.at < LAGS_MS) return
    // Out of sight, the browser may draw nothing of a film that goes on.
    if (!stopped && !isSeen(video))
      return tell({ type: 'lost', at: picture.at })
    picture.moving = false
    picture.last = undefined
    tell({ type: 'picture', moving: false, at: picture.at })
  }
  function silences(now: number) {
    if (sound.state !== 'playing' || decoded() === undefined) return
    if (now - clock.at >= LOOK_MS * 2 || now - sound.at < LAGS_MS) return
    sound.before = sound.bytes
    hears('stopped', sound.at)
  }

  /** Nothing vouches for a film that plays where it cannot be seen. */
  function hides() {
    if (clock.since !== undefined && !video.paused && isElsewhere(video))
      tell({ type: 'lost', at: startClock() })
  }
  const events: Record<string, () => void> = {
    playing() {
      asksFrame()
      const now = startClock()
      // The pause before it was no stop.
      for (const each of [picture, sound, clock]) if (each.at) each.at = now
      hides()
    },
    pause() {
      if (!video.ended) tell({ type: 'pause', at: startClock() })
    },
    seeking() {
      picture.last = undefined
      clock.time = video.currentTime
      sound.before = sound.bytes = decoded() ?? 0
      if (!byItself.delete(video)) tell({ type: 'seek', at: startClock() })
    },
    ended: () => tell({ type: 'ended', at: startClock() }),
    // Another file, or the same one again: nothing seen is of it.
    emptied() {
      picture.last = picture.shown = undefined
      picture.any = false
      sound.before = sound.bytes = clock.time = 0
      clock.since = undefined
    },
  }

  for (const name of Object.keys(events))
    video.addEventListener(name, events[name]!)
  document.addEventListener('visibilitychange', hides)
  asksFrame()

  return {
    look() {
      const now = startClock()
      // The page was held up: what it was not told may still come.
      const late = now - looked > LOOK_MS * 3
      const on = advances(now, looked)
      looked = now
      if (!byFrame) countFrames(now, on)
      listen(now, on)
      if (late || !runs()) return
      stands(now)
      if (!over) silences(now)
    },
    /** Until when the film is known to have gone on. */
    sure: () =>
      sound.state === 'playing' ? Math.min(picture.at, sound.at) : picture.at,
    /** Since when the film runs with this browser not saying whether it is
     * seen (`picture`) or heard (`sound`). */
    unsure(): { of: 'picture' | 'sound'; at: number } | undefined {
      const { since: at } = clock
      if (at === undefined) return undefined
      if (!picture.any) return { of: 'picture', at }
      const silent = picture.moving && !sound.state && !heard.counts
      return silent ? { of: 'sound', at } : undefined
    },
    /** When its picture last moved, while it does. */
    moving: () => (picture.moving ? picture.at : undefined),
    end() {
      over = true
      for (const name of Object.keys(events))
        video.removeEventListener(name, events[name]!)
      document.removeEventListener('visibilitychange', hides)
      if (callback !== undefined) video.cancelVideoFrameCallback(callback)
    },
  }
}
