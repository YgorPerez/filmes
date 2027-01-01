// A film that stops to load and goes on, and a picture that does not follow a film that plays (#4057): including
// a frozen native picture beside the Motor (#6218). The app's is StutterWatch.kt.

import type { Stutter } from './failure-report'
import { heldUntil, QUIET_MS } from './playback-recovery.ts'

export type StutterCode = 'media_paused' | 'picture_stutter'

/** What the first stop of a file followed: its beginning, a jump, or another
 * file or address that took its place. The app has one more (`subtitle`). */
type After = 'start' | 'jump' | 'change'

/** Whether the film goes. */
type Turn = {
  /** Where the film is, in milliseconds. */
  at: number
  /** How much of it is held ahead of there, in milliseconds. */
  held: number
  /** She wants it to play and it has nothing to play. */
  waiting: boolean
  playing: boolean
}

/** What one look at the player sees. */
type Look = Turn & {
  /** Frames on the screen and too late for it since the file began; none when
   * the player does not count them, or they are not to be judged: out of
   * sight, or faster than the film's own speed. */
  frames?: { shown: number; dropped: number }
  /** The player itself is sending the film to its place. */
  itself?: boolean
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
const SAMPLE_MS = 500
/** How fast a file comes is of this long before the stop, and nobody knows it
 * from less than the least. */
const PACE_MS = 10_000
const LEAST_PACE_MS = 500
/** Half of a film's 24 frames a second. */
const FEWEST_A_SECOND = 12

function tally() {
  let run = 0
  let longestBefore = 0
  const sum = { times: 0, total: 0, longest: 0 }
  return {
    sum,
    add(ms: number) {
      if (ms === 0) return
      if (run === 0) {
        sum.times++
        longestBefore = sum.longest
      }
      run += ms
      sum.total += ms
      sum.longest = Math.max(sum.longest, run)
    },
    /** The one under way is over. */
    rest() {
      run = 0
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

/** How much film came in the time it took, by where what is held of it ends:
 * 100 is as fast as it plays. */
function filmPace() {
  let ends: { now: number; end: number }[] = []
  return {
    add(now: number, end: number) {
      ends.push({ now, end })
      while (ends.length > 2 && ends[1]!.now <= now - PACE_MS) ends.shift()
    },
    clear() {
      ends = []
    },
    percent() {
      const [from, to] = [ends[0], ends.at(-1)]
      if (!from || !to || to.now - from.now < LEAST_PACE_MS) return undefined
      return Math.max(0, ((to.end - from.end) * 100) / (to.now - from.now))
    },
  }
}

/** The first stop of a file since it began to play (#5290), as it stopped. */
function firstStop(changed: boolean) {
  const pace = filmPace()
  let began: { now: number; held: number } | undefined
  let after: After = changed ? 'change' : 'start'
  let first:
    | Pick<Stutter, 'first' | 'after' | 'heldStart' | 'heldStop' | 'pace'>
    | undefined
  return {
    said: () => first,
    began: () => began !== undefined,
    follow(now: number, { at, held, playing }: Turn) {
      if (playing) began ??= { now, held }
      if (began && !first) pace.add(now, at + held)
    },
    stops(now: number, held: number) {
      if (!began || first) return
      const came = pace.percent()
      first = {
        first: now - began.now,
        after,
        heldStart: began.held,
        heldStop: held,
        ...(came !== undefined && { pace: came }),
      }
    },
    /** What came before is of another place. Before it began, nobody jumped. */
    moves(why?: 'jump' | 'change') {
      if (began && why) after = why
      pace.clear()
    },
    forget() {
      first = undefined
    },
  }
}

/** Adds up what happens to one file: `turn` as it stops and goes on, so that
 * each stop has its own length, and `look` twice a second. `trouble` is asked,
 * once for each code, for how to tell it, at the moment it is worth telling.
 * `changed`: the file came in the place of another that played. */
export function stutterWatch(
  trouble: (code: StutterCode) => (stutter: Stutter) => void,
  changed = false,
) {
  const paused = tally()
  const picture = tally()
  const start = firstStop(changed)
  let last: (Look & { now: number }) | undefined
  /** Until when the pauses are added up, and whether it stands since. */
  let settled = 0
  let stands = false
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
    const all = {
      ...sum,
      played,
      ...frames,
      ...(code === 'media_paused' && start.said()),
    }
    kept.tell(
      Object.fromEntries(
        Object.entries(all).map(([name, n]) => [
          name,
          typeof n === 'number' ? Math.round(n) : n,
        ]),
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
    if (!look.frames || !before.frames) return picture.rest()
    const drew = look.frames.shown - before.frames.shown
    const lost = look.frames.dropped - before.frames.dropped
    // Another decoder counts from zero.
    if (drew < 0 || lost < 0 || ms === 0) return
    shown += drew
    dropped += lost
    if (isBroken(drew, lost, ms)) picture.add(Math.min(ms, LOOK_MS))
    else picture.rest()
  }
  function settle(now: number) {
    if (stands) paused.add(Math.min(now - settled, LOOK_MS))
    settled = now
  }
  /** The wait after it is not a stop. `itself`: the player sent it, which on a
   * file that has not played since it opened again is still part of that. */
  function leaves(why: 'jump' | 'change', itself = false) {
    const opens = itself && jumped
    jumped = true
    stands = false
    paused.rest()
    start.moves(opens ? undefined : why)
  }
  function turn(now: number, film: Turn) {
    settle(now)
    if (film.playing) jumped = false
    start.follow(now, film)
    const stops = film.waiting && !jumped
    if (stops && !stands) start.stops(now, film.held)
    if (!stops) paused.rest()
    stands = stops
    check('media_paused', paused.sum.total >= PAUSED_MS, now)
  }
  return {
    began: start.began,
    /** It stopped, or went on, now. */
    turn,
    /** It was sent to `at`, or its file was read again from there. */
    jumped(
      now: number,
      at: number,
      why: 'jump' | 'change' = 'jump',
      itself = false,
    ) {
      settle(now)
      if (last) last.at = at
      leaves(why, itself)
    },
    look(now: number, look: Look) {
      const before = last
      last = { ...look, now }
      if (!before) return turn(now, look)
      const ms = now - before.now
      const moved = look.at - before.at
      const jump = moved < 0 || moved > Math.max(JUMP_MS, ms * 2)
      if (jump) leaves('jump', look.itself)
      turn(now, look)
      if (look.playing && before.playing && !jump) follow(look, before, ms)
      else picture.rest()
      check('picture_stutter', picture.sum.total >= STUTTERED_MS, now)
    },
    /** The film stood still for so long that the player acts, which is told as
     * `media_stalled`: it opens again. */
    stalled: () => {
      paused.drop()
      jumped = true
      stands = false
      if (paused.sum.times === 0) start.forget()
      if (paused.sum.total < PAUSED_MS) open.delete('media_paused')
    },
    /** She left the file, or the page. */
    end: (now: number) => {
      settle(now)
      stands = false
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

/** Only consecutive looks with a running clock and the same measured picture
 * count. The audio clock cannot tell us it recovered while the Motor answered. */
function frozenPicture(
  video: HTMLVideoElement,
  frozen: (still: () => boolean) => void,
) {
  let last: { shown: number; at: number; waited: number } | undefined
  const reset = () => {
    last = undefined
  }
  function look({ playing, at, frames }: Look) {
    const shown = frames?.shown
    if (!playing || shown === undefined || !Number.isFinite(shown) || shown < 2)
      return reset()
    if (
      !last ||
      shown !== last.shown ||
      at <= last.at ||
      at - last.at > JUMP_MS
    ) {
      last = { shown, at, waited: 0 }
      return
    }
    last.at = at
    last.waited += SAMPLE_MS
    if (last.waited === QUIET_MS) {
      const run = last
      frozen(
        () =>
          last === run &&
          !video.paused &&
          !video.ended &&
          !video.seeking &&
          !video.error &&
          video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA &&
          framesOf(video)?.shown === shown,
      )
    }
  }
  return { look, reset }
}

/** What says that the film may have stopped, or gone on. */
const TURNS = ['waiting', 'playing', 'canplay', 'play', 'pause'] as const

/** Looks at `video` twice a second while it shows one file, and as it stops and
 * goes on. `end` stops it, and tells what is left to tell. */
export function watchStutter(
  video: HTMLVideoElement,
  trouble: Parameters<typeof stutterWatch>[0],
  changed?: boolean,
  /** Whether the player, and not her, sends `video` to where it goes next. */
  isMovedByItself: (video: HTMLVideoElement) => boolean = () => false,
  frozen?: (still: () => boolean) => void,
) {
  const watch = stutterWatch(trouble, changed)
  const picture = frozen && frozenPicture(video, frozen)
  function film(): Turn {
    const { currentTime, seeking } = video
    const going = !video.paused && !video.ended && !video.error && !seeking
    const starved = video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA
    const until = heldUntil(video.buffered, currentTime)
    return {
      at: currentTime * 1000,
      held: Math.max(0, until - currentTime) * 1000,
      waiting: going && starved && until < video.duration - 1,
      playing: going && !starved,
    }
  }
  const timer = window.setInterval(() => {
    const frames = framesOf(video)
    const look = {
      ...film(),
      itself: isMovedByItself(video),
      ...(frames && { frames }),
    }
    watch.look(performance.now(), look)
    picture?.look(look)
  }, SAMPLE_MS)
  const turned = ({ type }: Event) => {
    if (type === 'pause' || type === 'waiting') picture?.reset()
    watch.turn(performance.now(), film())
  }
  const sent = ({ type }: Event) => {
    picture?.reset()
    watch.jumped(
      performance.now(),
      video.currentTime * 1000,
      type === 'emptied' ? 'change' : 'jump',
      type === 'seeking' && isMovedByItself(video),
    )
  }
  for (const name of TURNS) video.addEventListener(name, turned)
  video.addEventListener('seeking', sent)
  video.addEventListener('emptied', sent)
  if (picture) document.addEventListener('visibilitychange', picture.reset)
  const leave = () => watch.end(performance.now())
  window.addEventListener('pagehide', leave)
  return {
    /** Whether the film of this file ever played. */
    began: watch.began,
    stalled: watch.stalled,
    end: () => {
      window.clearInterval(timer)
      if (picture) {
        picture.reset()
        document.removeEventListener('visibilitychange', picture.reset)
      }
      for (const name of TURNS) video.removeEventListener(name, turned)
      video.removeEventListener('seeking', sent)
      video.removeEventListener('emptied', sent)
      window.removeEventListener('pagehide', leave)
      leave()
    },
  }
}
