import { EPISODE_IDLE_MS, SLOW_START_MS } from './playback-outcome.ts'
import { CONVERSION_MS } from './playback-recovery.ts'
import { startsNow } from './start-rule.ts'

export const PROBE_LIMIT = 3
/** How long a file that opened has to move while another is ready beside it. */
const MOTION_MS = 1_000

/** One foreground file and at most one paused challenger. The web can
 * offer a growing list. A receiver borrows one resolution at a time and
 * returns null when it must keep that file for normal recovery. */
type Attempt<C, T, F> = {
  episode?: {
    elapsed: () => number
    /** The height of the file in the foreground. */
    foreground: number | undefined
    height: (file: C) => number | undefined
    /** Whether it speaks the language of the play: those go first. */
    hers?: (file: C) => boolean
    /** The height that is enough for the play (`neededHeight`). */
    needed: number
  }
  next: (
    stop: AbortController,
  ) => readonly C[] | undefined | Promise<readonly C[] | null | undefined>
  /** What opens beside a film that needs no conversion and says nothing, as
   * `next`. None where no other file may open there. */
  silent?: Attempt<C, T, F>['next']
  key: (file: C) => string | number
  prepare: (file: C, signal: AbortSignal) => Promise<T | undefined>
  rejected: (file: C, error: unknown) => boolean
  /** A paused candidate can learn its final duration while it waits. */
  refusal?: (value: T) => Error | undefined
  discard?: (value: T) => void
  idle?: () => void
  won: (value: T, failure?: F) => void
  playing: () => void
}

/** Whether `height` is enough for a play, and no 4K that it did not need. */
export const isEnough = (height: number | undefined, needed: number) =>
  !!height && height >= needed && (height < 2160 || needed >= 2160)

/** The seconds of film that the browser holds, for `progress`. None while it
 * shows no range. The sum, since the index of some files is at their end: the
 * last range then stands still while the film arrives before it. */
export function secondsHeld({ buffered }: Pick<HTMLMediaElement, 'buffered'>) {
  let seconds = 0
  for (let at = 0; at < buffered.length; at++)
    seconds += buffered.end(at) - buffered.start(at)
  return buffered.length ? seconds : undefined
}

/** Whether the browser loads nothing until she acts, as on an iPhone: it rests by
 * itself, with no picture, and nobody asked it to play. */
const restsForHer = (video: HTMLMediaElement) =>
  video.paused &&
  video.readyState < 2 &&
  // NETWORK_IDLE: a file that says nothing is still NETWORK_LOADING.
  video.networkState === 1

/** How long the browser may rest by itself before that counts as silence. A rest
 * is read from the state of the element, and can be a mistake: with no limit
 * nothing would ever open beside such a file. Ten seconds is a choice, not a
 * measurement. */
export const REST_MS = 10_000

/** Why the page waits for her gesture: the browser `rests` by itself, or it
 * `refused` to play, which is no guess and has no limit. */
export type Hold = 'rests' | 'refused' | false

/** Tells `waits` whether the file waits for her gesture, as that changes, and
 * gives what stops it. */
export function hearsGesture(
  video: HTMLMediaElement,
  waits: (why: Hold) => void,
) {
  const look = () => waits(restsForHer(video) && 'rests')
  const events = ['suspend', 'loadstart', 'progress', 'play']
  for (const event of events) video.addEventListener(event, look)
  look()
  return () => {
    for (const event of events) video.removeEventListener(event, look)
  }
}

export function playbackAttempt<C, T, F>(adapter: Attempt<C, T, F>) {
  const stop = new AbortController()
  const seen = new Set<string | number>()
  const queue: C[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let phase: 'opening' | 'waiting' | 'probing' | 'playing' | 'done' = 'opening'
  let failure: { reason: F; recover: () => void | Promise<void> } | undefined
  // Episodes exhaust the distinct routes, still one challenger at a time.
  // Conversion and post-start recovery keep their own three-probe budget.
  const { episode } = adapter
  let remaining = episode ? Infinity : PROBE_LIMIT
  let held: { file: C; value: T } | undefined
  let openedAt = -Infinity
  let converts = false
  /** The film was given up as silent, and only `silent` opens beside it. */
  let quiet = false
  /** The page waits for her gesture: the silence is not the file's. */
  let holding: Hold = false
  /** Runs from the first rest of the file, and no other one renews it. */
  let resting: ReturnType<typeof setTimeout> | undefined
  /** The file rested again after data came, with `resting` under way. */
  let again = false
  /** `REST_MS` passed: a rest of this file is no wait for her any more. */
  let doubted = false

  function promote(value: T) {
    clearTimeout(timer)
    const waiting = held
    held = undefined
    if (waiting) {
      const error = adapter.refusal?.(value)
      if (error) {
        adapter.discard?.(value)
        if (!adapter.rejected(waiting.file, error)) return exhausted()
        phase = 'waiting'
        void available()
        return
      }
    }
    phase = 'done'
    adapter.won(value, failure?.reason)
  }

  /** How long the ready file leaves to the one in the foreground, by the rule
   * of every player (`start-rule.ts`). One that opened is ready as well, and
   * goes first for the moment its picture takes to move. */
  function leaves(file: C) {
    if (!episode || failure) return 0
    const now = episode.elapsed()
    const moves = Math.min(openedAt + MOTION_MS, SLOW_START_MS)
    const starts = startsNow(
      [
        {
          state: now < moves ? 'ready' : 'waiting',
          height: episode.foreground ?? 0,
          hers: true,
        },
        { state: 'ready', height: episode.height(file) ?? 0, hers: true },
      ],
      episode.needed,
      SLOW_START_MS - now,
    )
    return starts === 1 ? 0 : (now < moves ? moves : SLOW_START_MS) - now
  }

  function prepared(file: C, value: T) {
    if (stop.signal.aborted) return adapter.discard?.(value)
    const left = leaves(file)
    if (left <= 0) return promote(value)
    held = { file, value }
    timer = setTimeout(() => prepared(file, value), left)
  }

  function cancel() {
    clearTimeout(timer)
    clearTimeout(resting)
    phase = 'done'
    stop.abort()
    if (held) adapter.discard?.(held.value)
    held = undefined
  }

  function exhausted() {
    phase = 'waiting'
    adapter.idle?.()
    if (failure !== undefined) {
      cancel()
      void failure.recover()
    }
  }

  async function next() {
    if (queue.length) return queue.shift()
    const batch = await (quiet ? adapter.silent! : adapter.next)(stop)
    if (!batch) return batch
    for (const file of batch) {
      const key = adapter.key(file)
      if (seen.has(key)) continue
      seen.add(key)
      queue.push(file)
      if (queue.length === remaining) break
    }
    // One at a time: a 4K would hold up a 1080p that starts sooner.
    if (episode && episode.elapsed() < SLOW_START_MS) {
      const placeOf = (file: C) => {
        const isFirst = isEnough(episode.height(file), episode.needed)
        return 2 * Number(episode.hers?.(file) ?? true) + Number(isFirst)
      }
      queue.sort((a, b) => placeOf(b) - placeOf(a))
    }
    return queue.shift()
  }

  async function available() {
    if (phase !== 'waiting') return
    phase = 'probing'
    const { signal } = stop
    while (!signal.aborted && remaining > 0) {
      if (quiet && holding) return exhausted()
      const wasQuiet = quiet
      const file = await next()
      if (signal.aborted) return
      if (file === undefined) {
        // The wait of the conversion ended meanwhile, and it has its own list.
        if (wasQuiet && !quiet) continue
        return exhausted()
      }
      remaining--
      if (file === null) continue
      let value: T | undefined
      try {
        value = await adapter.prepare(file, signal)
      } catch (error) {
        // Cancelling a superseded probe can reject its pending media read.
        if (signal.aborted) return
        if (!adapter.rejected(file, error)) return exhausted()
        continue
      }
      if (value === undefined) continue
      return prepared(file, value)
    }
    if (!signal.aborted) exhausted()
  }

  /** The conversion said nothing for its time. What opened beside the silence
   * before it keeps its turn, and the files that it refused have theirs. */
  function leaveConversion() {
    if (quiet) remaining = PROBE_LIMIT
    quiet = false
    if (phase === 'probing') return
    phase = 'waiting'
    void available()
  }

  function rests() {
    again = resting !== undefined
    resting ??= setTimeout(() => {
      doubted = true
      // A rest that began later still has the whole wait of a silence.
      if (holding === 'rests') changeHold(false, again ? EPISODE_IDLE_MS : 0)
    }, REST_MS)
  }

  function changeHold(why: Hold, delay = EPISODE_IDLE_MS) {
    holding = why
    if (converts || !(episode || adapter.silent)) return
    if (phase === 'waiting' && quiet) phase = 'opening'
    if (phase === 'opening') arm(delay)
  }

  function arm(delay: number) {
    clearTimeout(timer)
    if (holding) return
    timer = setTimeout(
      () => {
        phase = 'waiting'
        quiet = Boolean(adapter.silent)
        void available()
      },
      Math.max(0, delay),
    )
  }

  if (episode) arm(EPISODE_IDLE_MS - episode.elapsed())
  else if (adapter.silent) arm(EPISODE_IDLE_MS)
  let buffered = 0
  return {
    /** The browser said that data came, and holds `seconds` of film. With
     * ranges, only more of them counts. With none, the event alone does in a
     * film: browsers send it as bytes arrive, and an index fills no range. They
     * drop ranges too, as after a seek: what comes next counts from there. */
    progress(seconds: number | undefined) {
      if (converts || phase !== 'opening') return
      if (!(episode || adapter.silent)) return
      const isMore = seconds === undefined ? !episode : seconds > buffered
      buffered = seconds ?? buffered
      if (isMore) arm(EPISODE_IDLE_MS)
    },
    /** While the page waits for her gesture nothing counts as silence, and the
     * whole wait starts after it. A rest holds it for `REST_MS` at most. */
    hold(why: Hold) {
      if (phase === 'done' || phase === 'playing') return
      const now = why === 'rests' && doubted ? false : why
      if (now === holding) return
      if (now === 'rests') rests()
      changeHold(now)
    },
    probe() {
      if (phase !== 'opening') return
      clearTimeout(timer)
      phase = 'waiting'
      return available()
    },
    converting(on: boolean) {
      if (episode || phase === 'playing' || phase === 'done') return
      if (phase !== 'opening' && !quiet) return
      if (!on) {
        if (!converts) return
        clearTimeout(timer)
        timer = undefined
      } else {
        if (!converts) {
          clearTimeout(timer)
          timer = undefined
        }
        converts = true
        timer ??= setTimeout(leaveConversion, CONVERSION_MS)
      }
    },
    available,
    cancel,
    ready(confirmed = true) {
      if (episode && !confirmed) {
        if (openedAt < 0) openedAt = episode.elapsed()
        return
      }
      if (phase === 'done' || phase === 'playing' || failure) return
      cancel()
      phase = 'playing'
      adapter.playing()
    },
    // Keep the pending resolution when the foreground fails. Starting
    // normal recovery now would ask for the same file twice.
    // A file beside a film's silence is no such wait: it may be silent too, and
    // recovery starts at once, as with nothing beside it.
    failed(reason: F, recover: () => void | Promise<void>) {
      if (phase === 'probing' && quiet) {
        cancel()
        adapter.idle?.()
        return recover()
      }
      if (phase === 'probing') {
        failure ??= { reason, recover }
        if (held) promote(held.value)
      } else if (phase !== 'done') {
        cancel()
        return recover()
      }
    },
  }
}
