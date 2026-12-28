// A film that stops to load and goes on, and a picture that does not follow a film that plays (#4057): the player
// never acts on either, so nothing else says they happened. The app's is StutterWatch.kt.

import type { Stutter } from './failure-report'
import { heldUntil } from './playback-recovery.ts'

export type StutterCode = 'media_paused' | 'picture_stutter'

/** What one look at the player sees. */
type Look = {
  /** Where the film is, in milliseconds. */
  at: number
  /** She wants it to play and it has nothing to play. */
  waiting: boolean
  playing: boolean
  /** Frames on the screen and too late for it since the file began; none when
   * the player does not count them, or they are not to be judged: out of
   * sight, or faster than the film's own speed. */
  frames?: { shown: number; dropped: number }
}

/** Together, what is told: less is a hiccup she may not notice. */
const PAUSED_MS = 1000
const STUTTERED_MS = 2000
/** Told this long after it began to be worth telling, if she has not left. */
const TOLD_AFTER_MS = 300_000
/** More than a film moves between two looks: she jumped. */
const JUMP_MS = 2000
/** The most a look counts for, after the page was held up. */
const LOOK_MS = 1000
/** Half of a film's 24 frames a second. */
const FEWEST_A_SECOND = 12

function tally() {
  let run = 0
  let longestBefore = 0
  const sum = { times: 0, total: 0, longest: 0 }
  return {
    sum,
    add(ms: number) {
      if (ms === 0) {
        run = 0
        return
      }
      if (run === 0) {
        sum.times++
        longestBefore = sum.longest
      }
      run += ms
      sum.total += ms
      sum.longest = Math.max(sum.longest, run)
    },
    /** The one under way counts elsewhere. */
    drop() {
      if (run === 0) return
      sum.times--
      sum.total -= run
      sum.longest = longestBefore
      run = 0
    },
  }
}

/** Whether the picture kept up: a quarter of its frames lost, or under half of
 * a film's, is a picture that does not. */
const isBroken = (shown: number, dropped: number, ms: number) =>
  shown * 1000 < FEWEST_A_SECOND * ms || dropped * 3 >= shown

/** Adds up the looks at one file. `trouble` is asked, once for each code, for
 * how to tell it, at the moment it is worth telling. */
export function stutterWatch(
  trouble: (code: StutterCode) => (stutter: Stutter) => void,
) {
  const paused = tally()
  const picture = tally()
  let last: (Look & { now: number }) | undefined
  /** The wait for the film to begin, or after a jump, is not a stop. */
  let jumped = true
  let played = 0
  let shown = 0
  let dropped = 0
  const open = new Map<
    StutterCode,
    { since: number; tell: (stutter: Stutter) => void }
  >()
  const told = new Set<StutterCode>()

  function tell(code: StutterCode) {
    const kept = open.get(code)
    if (!kept) return
    open.delete(code)
    told.add(code)
    const { sum } = code === 'media_paused' ? paused : picture
    const frames = shown + dropped > 0 && { shown, dropped }
    const all = { ...sum, played, ...frames }
    kept.tell(
      Object.fromEntries(
        Object.entries(all).map(([name, n]) => [name, Math.round(n)]),
      ) as Stutter,
    )
  }
  function check(code: StutterCode, enough: boolean, now: number) {
    if (enough && !told.has(code) && !open.has(code))
      open.set(code, { since: now, tell: trouble(code) })
    const kept = open.get(code)
    if (kept && now - kept.since >= TOLD_AFTER_MS) tell(code)
  }
  /** Of a look and the one before it, both with the film playing. */
  function follow(look: Look, before: Look, ms: number) {
    played += Math.min(ms, LOOK_MS)
    if (!look.frames || !before.frames) return picture.add(0)
    const drew = look.frames.shown - before.frames.shown
    const lost = look.frames.dropped - before.frames.dropped
    // Another decoder counts from zero.
    if (drew < 0 || lost < 0 || ms === 0) return
    shown += drew
    dropped += lost
    picture.add(isBroken(drew, lost, ms) ? Math.min(ms, LOOK_MS) : 0)
  }
  return {
    look(now: number, look: Look) {
      const before = last
      last = { ...look, now }
      if (!before) return
      const ms = now - before.now
      const moved = look.at - before.at
      const jump = moved < 0 || moved > Math.max(JUMP_MS, ms * 2)
      jumped = jump || (jumped && !look.playing)
      paused.add(look.waiting && !jumped ? Math.min(ms, LOOK_MS) : 0)
      if (look.playing && before.playing && !jump) follow(look, before, ms)
      else picture.add(0)
      check('media_paused', paused.sum.total >= PAUSED_MS, now)
      check('picture_stutter', picture.sum.total >= STUTTERED_MS, now)
    },
    /** The film stood still for so long that the player acts, which is told as
     * `media_stalled`: it opens again. */
    stalled: () => {
      paused.drop()
      jumped = true
      if (paused.sum.total < PAUSED_MS) open.delete('media_paused')
    },
    /** She left the file, or the page. */
    end: () => {
      tell('media_paused')
      tell('picture_stutter')
    },
  }
}

type Remote = { remote?: { state?: string } } & {
  webkitCurrentPlaybackTargetIsWireless?: boolean
}

/** Whether `video` plays in a hidden page or on another screen. */
export function isElsewhere(video: HTMLVideoElement) {
  const { remote, webkitCurrentPlaybackTargetIsWireless: wireless } =
    video as HTMLVideoElement & Remote
  return document.hidden || wireless === true || remote?.state === 'connected'
}

/** Whether what `video` draws can be seen here: not of a hidden page, nor
 * scrolled away, nor on another screen. */
export function isSeen(video: HTMLVideoElement) {
  if (isElsewhere(video)) return false
  const { top, bottom } = video.getBoundingClientRect()
  return (
    document.pictureInPictureElement === video ||
    (bottom >= 0 && top <= window.innerHeight)
  )
}

function framesOf(video: HTMLVideoElement) {
  const count = video.getVideoPlaybackQuality?.()
  if (!count || !video.videoWidth || video.playbackRate > 1 || !isSeen(video))
    return undefined
  const { totalVideoFrames: total, droppedVideoFrames: dropped } = count
  return { shown: total - dropped, dropped }
}

/** Looks at `video` twice a second while it shows one file. `end` stops it, and
 * tells what is left to tell. */
export function watchStutter(
  video: HTMLVideoElement,
  trouble: Parameters<typeof stutterWatch>[0],
) {
  const watch = stutterWatch(trouble)
  const timer = window.setInterval(() => {
    const going = !video.paused && !video.ended && !video.error
    const starved = video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA
    const frames = framesOf(video)
    watch.look(performance.now(), {
      at: video.currentTime * 1000,
      waiting:
        going &&
        starved &&
        !video.seeking &&
        heldUntil(video.buffered, video.currentTime) < video.duration - 1,
      playing: going && !starved && !video.seeking,
      ...(frames && { frames }),
    })
  }, 500)
  const leave = () => watch.end()
  window.addEventListener('pagehide', leave)
  return {
    stalled: watch.stalled,
    end: () => {
      window.clearInterval(timer)
      window.removeEventListener('pagehide', leave)
      leave()
    },
  }
}
