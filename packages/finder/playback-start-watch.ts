// What a browser's `<video>` shows of a playback start (#4326): when the
// picture moves, when the sound plays, and what stops them. It only looks, and
// changes nothing of what plays. The page of a TV runs it too, so it stays in
// what Chromium 68 has.
//
// The browser says `playing` and `canplay` before anything is on the screen,
// so neither is told. What each browser cannot say is never told as if it were
// known: `unsure` says since when.
import { heldUntil, QUIET_MS } from './playback-recovery.ts'
import type { StartEvent } from './playback-start.ts'
import { measure, measuring } from './playback-start-guard.ts'
import { startClock } from './start-intent.ts'
import { isElsewhere, isSeen } from './stutter-watch.ts'

/** How often it looks. */
export const LOOK_MS = 250
/** The film stood still this long: a stop. */
const STOPPED_MS = 1000
/** The film goes on this long and its picture, or its sound, does not. */
const LAGS_MS = 2000
/** The film went on this long and this browser told nothing of its frames, or
 * of its sound: it never will. */
export const UNTOLD_MS = 4000

type Video = HTMLVideoElement & {
  /** Chromium alone counts it. */
  webkitAudioDecodedByteCount?: number
  /** Firefox alone says it. */
  mozHasAudio?: boolean
  /** Safari alone lists them. */
  audioTracks?: { length: number; unlisted?: boolean }
}

const moving = new WeakSet<HTMLVideoElement>()
/** `video` takes the place of the film already playing: it told its `playing`
 * before anything here listened. */
export const entersMoving = (video: HTMLVideoElement) => void moving.add(video)
/** Said once: the element may open another file later. */
export const enteredMoving = (video: HTMLVideoElement) => moving.delete(video)

/** Each with what forgets it. */
const byItself = new WeakMap<HTMLVideoElement, () => void>()
/** The player, and not her, is about to send `video` elsewhere. It is of the
 * next seek alone, watched or not, and of the file that `video` has now. */
export const movesByItself = measuring((video: HTMLVideoElement) => {
  staysPut(video)
  // Whoever watches hears the same event, before or after this.
  const went = () => void setTimeout(forget)
  function forget() {
    video.removeEventListener('seeking', went)
    video.removeEventListener('emptied', forget)
    if (byItself.get(video) === forget) byItself.delete(video)
  }
  byItself.set(video, forget)
  video.addEventListener('seeking', went)
  video.addEventListener('emptied', forget)
})
/** Whether the next seek of `video` is the player's own. */
export const isMovedByItself = (video: HTMLVideoElement) => byItself.has(video)
/** The player did not send `video` anywhere after all. */
export const staysPut = (video: HTMLVideoElement) => byItself.get(video)?.()

export type Heard = {
  /** Whether this browser ever counted some sound: only then a zero is
   * silence. */
  counts: boolean
}

/** What an element showed of the film until another took its place. */
type Shown = {
  /** When its picture last moved. */
  at: number
  sound: 'playing' | 'stopped' | 'none' | 'unknown' | undefined
  heardAt: number
}

function presented(video: HTMLVideoElement) {
  const count = video.getVideoPlaybackQuality?.()
  return count && count.totalVideoFrames - count.droppedVideoFrames
}

/** A ready decoder can advance the audio clock forever without showing a
 * second picture. Keep this independent of the optional startup measurements.
 * An old browser without frame evidence can only prove a stopped clock. */
export function watchFirstMotion(
  video: HTMLVideoElement,
  moving: () => void,
  failed: (position: number) => void,
  expected: () => boolean = () => Boolean(video.videoWidth),
) {
  const each = typeof video.requestVideoFrameCallback === 'function'
  let callback: number | undefined
  let last: number | undefined
  let shown = presented(video)
  let from = video.currentTime
  let clock = from
  let waited = 0
  let done = false
  const active = () =>
    !video.paused && !video.ended && !video.seeking && !video.error
  function ask() {
    if (each && !done && active() && callback === undefined)
      callback = video.requestVideoFrameCallback(frame)
  }
  function frame(_: number, { mediaTime }: VideoFrameCallbackMetadata) {
    callback = undefined
    if (done) return
    if (active() && last !== undefined && mediaTime > last) {
      done = true
      moving()
      return
    }
    last = active() ? mediaTime : undefined
    ask()
  }
  function reset() {
    last = undefined
    shown = presented(video)
    from = video.currentTime
    clock = from
    waited = 0
  }
  function cancelFrame() {
    if (callback !== undefined) video.cancelVideoFrameCallback(callback)
    callback = undefined
  }
  function restart() {
    cancelFrame()
    done = false
    reset()
  }
  function pause() {
    last = undefined
    waited = 0
  }
  const timer = window.setInterval(() => {
    if (done || !active() || !expected() || !isSeen(video)) return
    ask()
    if (video.videoWidth) {
      const advanced = video.currentTime > clock
      clock = video.currentTime
      const previous = shown
      shown = presented(video)
      if (
        advanced &&
        shown !== undefined &&
        previous !== undefined &&
        shown >= 2 &&
        shown > previous
      ) {
        done = true
        cancelFrame()
        moving()
        return
      }
      // Dimensions and a running clock alone prove neither motion nor a stall.
      if (advanced && shown === undefined && last === undefined) {
        waited = 0
        return
      }
    }
    // A dry transport has its own deadline, including torrent and seek grace.
    // Four seconds held ahead, as in Media3's PictureWatch, are enough
    // to expect a picture even if the browser never says canplay.
    if (
      video.readyState < 3 &&
      video.currentTime === from &&
      heldUntil(video.buffered, from) < from + 4
    )
      return
    waited += 500
    if (waited >= QUIET_MS) {
      done = true
      cancelFrame()
      failed(from)
    }
  }, 500)
  video.addEventListener('playing', ask)
  video.addEventListener('pause', pause)
  video.addEventListener('seeking', reset)
  video.addEventListener('emptied', restart)
  ask()
  return () => {
    done = true
    window.clearInterval(timer)
    video.removeEventListener('playing', ask)
    video.removeEventListener('pause', pause)
    video.removeEventListener('seeking', reset)
    video.removeEventListener('emptied', restart)
    cancelFrame()
  }
}

export function watchFilm(
  element: HTMLVideoElement,
  /** `earliest`: where only a look every `LOOK_MS` finds the film, when what
   * is told of it may have happened already. */
  tell: (event: StartEvent, earliest?: number) => void,
  heard: Heard,
  /** What hears of a throw in what the browser calls here. */
  broke: (error: unknown) => void,
  /** The film went on until now in the element whose place this one takes. */
  before?: Shown,
) {
  const video: Video = element
  const byFrame = typeof video.requestVideoFrameCallback === 'function'
  const picture = {
    moving: false,
    /** When it began to move. */
    since: 0,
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
    /** `unknown` is only that no sound was ever counted. */
    untold: false,
    /** What was decoded by then is not of what plays now. */
    before: 0,
  }
  /** The film's own clock: where it is, when it last moved, and since when it
   * runs. */
  const clock = {
    time: video.currentTime,
    at: 0,
    since: undefined as number | undefined,
    /** For how long it went on, added up. */
    ran: 0,
  }
  /** It has yet to show the film that `before` showed: until then, still
   * getting to the place is a picture that stands still too. */
  let taking = before !== undefined
  if (before) {
    picture.moving = true
    picture.since = picture.at = clock.at = before.at
    sound.state = before.sound
    sound.at = before.heardAt
  }
  let looked = startClock()
  let callback: number | undefined
  let over = false

  const runs = () => !video.paused && !video.ended && !video.seeking
  const decoded = () => video.webkitAudioDecodedByteCount

  /** Whether the film went on since the last look. */
  function advances(now: number, before: number) {
    const { currentTime } = video
    const went = ((currentTime - clock.time) * 1000) / (video.playbackRate || 1)
    clock.time = currentTime
    if (!runs() || !(went > 0)) return undefined
    clock.at = now
    clock.since ??= before
    clock.ran += now - before
    /** When it went on from, at the earliest. */
    return Math.max(before, now - went)
  }

  function hears(
    state: 'playing' | 'stopped' | 'none' | 'unknown',
    at: number,
    earliest?: number,
  ) {
    if (sound.state === state) return
    sound.state = state
    tell({ type: 'sound', state, at }, earliest)
  }
  /** This browser counts no sound: all it may know is that there is none. */
  function uncounted(now: number) {
    if (!picture.moving || sound.state) return
    const none =
      video.mozHasAudio === false ||
      (video.audioTracks?.length === 0 &&
        !video.audioTracks.unlisted &&
        video.mozHasAudio === undefined)
    hears(none ? 'none' : 'unknown', now)
  }
  /** A browser that counts sound, and counted none of any film so far: this
   * one may be silent, or the count may not work here. */
  function untold() {
    if (heard.counts || sound.state || !picture.moving) return
    if (clock.ran < UNTOLD_MS) return
    sound.untold = true
    hears('unknown', picture.since)
  }
  function listen(now: number, on: boolean, earliest?: number) {
    const bytes = decoded()
    if (bytes === undefined) return uncounted(now)
    if (bytes > 0) heard.counts = true
    const more = bytes > sound.bytes
    sound.bytes = bytes
    const starts = sound.state !== 'playing' && bytes > sound.before
    if (!on || !(more || starts)) return untold()
    sound.at = now
    hears('playing', now, earliest)
  }

  function moves(now: number, earliest?: number) {
    picture.at = now
    taking = false
    clock.since ??= now
    listen(now, true, earliest)
    if (picture.moving) return
    picture.moving = true
    picture.since = now
    tell({ type: 'picture', moving: true, at: now }, earliest)
    listen(now, true, earliest)
  }
  /** Only of a film that plays: asked of a paused one, Chromium opens and seeks
   * it in another order, and the player follows those events. */
  function asksFrame() {
    if (byFrame && !over && !video.paused && callback === undefined)
      callback = video.requestVideoFrameCallback(measuring(onFrame, broke))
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
  /** Keep a fresh baseline even while callbacks arrive. */
  function countFrames(now: number, from: number | undefined) {
    const shown = presented(video)
    if (shown === undefined) return
    const more = picture.shown !== undefined && shown > picture.shown
    picture.shown = shown
    // The first one stands still.
    if (picture.at > looked || !more || shown < 2 || from === undefined) return
    picture.any = true
    moves(now, from)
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
  // Resource Timing hides cross-origin responseStart without permission.
  // Metadata, progress and a decoded frame alone cannot date the first byte.
  const watching = performance.now()
  let received = false
  function takeFirstByte(): StartEvent | undefined {
    if (received || !video.currentSrc || !performance.getEntriesByName) return
    const entries = performance.getEntriesByName(video.currentSrc, 'resource')
    const now = performance.now()
    for (const entry of entries) {
      const { initiatorType, startTime, responseStart } =
        entry as PerformanceResourceTiming
      if (
        initiatorType === 'video' &&
        startTime >= watching &&
        responseStart > 0 &&
        responseStart >= startTime &&
        responseStart <= now
      ) {
        received = true
        return { type: 'firstByte', at: startClock() - (now - responseStart) }
      }
    }
  }
  function firstByte() {
    const event = takeFirstByte()
    if (event) tell(event)
  }
  let decodedFrame = false
  const events: Record<string, () => void> = {
    progress: firstByte,
    error: firstByte,
    loadedmetadata: firstByte,
    loadeddata() {
      firstByte()
      if (decodedFrame) return
      decodedFrame = true
      tell({ type: 'decoderReady', at: startClock() })
    },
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
      if (!isMovedByItself(video)) tell({ type: 'seek', at: startClock() })
    },
    // Another file, or the same one again: nothing seen is of it.
    emptied() {
      picture.last = picture.shown = undefined
      picture.any = false
      sound.before = sound.bytes = clock.time = clock.ran = 0
      clock.since = undefined
    },
  }

  const listeners = Object.keys(events).map(
    (name) => [name, measuring(events[name]!, broke)] as const,
  )
  const hidden = measuring(hides, broke)
  /** Each by itself: one that throws leaves none of the others behind. */
  function end() {
    if (over) return
    over = true
    for (const [name, hear] of listeners)
      measure(() => video.removeEventListener(name, hear), broke)
    measure(
      () => document.removeEventListener('visibilitychange', hidden),
      broke,
    )
    const asked = callback
    if (asked !== undefined)
      measure(() => video.cancelVideoFrameCallback(asked), broke)
  }
  try {
    for (const [name, hear] of listeners) video.addEventListener(name, hear)
    document.addEventListener('visibilitychange', hidden)
    asksFrame()
  } catch (error) {
    end()
    throw error
  }

  return {
    look() {
      const now = startClock()
      // The page was held up: what it was not told may still come.
      const late = now - looked > LOOK_MS * 3
      const from = advances(now, looked)
      countFrames(now, from)
      looked = now
      listen(now, from !== undefined, byFrame ? undefined : from)
      if (late || !(runs() || taking)) return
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
      const silent = picture.moving && (!sound.state || sound.untold)
      return silent && !heard.counts ? { of: 'sound', at } : undefined
    },
    /** For how long this file went on. */
    ran: () => clock.ran,
    /** When its picture last moved, while it does. */
    moving: () => (picture.moving ? picture.at : undefined),
    /** For the element that takes its place, while the picture moves. */
    shown: (): Shown | undefined =>
      picture.moving
        ? { at: picture.at, sound: sound.state, heardAt: sound.at }
        : undefined,
    takeFirstByte,
    end,
  }
}
