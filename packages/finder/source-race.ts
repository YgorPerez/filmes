// After a source fails, the play prepares the next alternatives side by side
// (#2575, map #2567): up to three at once, best first, a failed one replaced by
// the next. A ready source as high as the play needs starts at once, by
// `start-rule.ts`. A lower one waits at most GRACE_MS for one that high, and
// starts sooner if that one fails. What lost is cancelled, and a late answer
// changes nothing. The app replays these timelines in Kotlin (SourceRaceTest),
// where a source in the language the play wants does not wait (#3243).

import { EPISODE_IDLE_MS, SLOW_START_MS } from './playback-outcome.ts'
import { ENOUGH_HEIGHT, startsNow, type StartFile } from './start-rule.ts'

/** How long a ready source below the height the play needs waits for one that
 * has it. */
export const GRACE_MS = 5_000
/** Alternatives prepared at once (#2699). */
export const PREPARED_AT_ONCE = 3
const UHD = 2160

export type Timers = {
  setTimeout: (run: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
}

export type SourceRace<C, T> = {
  /** Best first, as the resolver ranked them. */
  candidates: readonly C[]
  height: (candidate: C) => number | undefined
  /** The height that is enough for the play (`neededHeight`). */
  needed?: number
  /** Whether it speaks the language the play looks for. */
  hers: (candidate: C) => boolean
  /** An episode prepares one source, and a second one later. */
  episode?: { elapsed: () => number }
  /** Transfer the episode's other open request to the decoder race. */
  retain?: (candidate: C, answer: Promise<T>, stop: AbortController) => void
  /** Gets a candidate ready to start: rejects when it will not open. */
  prepare: (candidate: C, signal: AbortSignal) => Promise<T>
  /** A failure of the provider or the account as a whole, not of a file:
   * the race stops and throws it. */
  fatal?: (error: unknown) => boolean
  /** Told of each candidate that failed, as it fails. */
  failed?: (candidate: C, error: unknown) => void
  /** Told once a ready candidate starts waiting for a better one. */
  waiting?: (ready: C) => void
  signal?: AbortSignal
  timers?: Timers
  /** How many prepare at once. */
  atOnce?: number
  /** It was getting ready before the race began: it goes on beside the others,
   * whatever its place. */
  underWay?: (candidate: C) => boolean
  /** Given a way to add candidates that turned up while it runs (#3359): they
   * go after the others, and what is preparing goes on. Too late, nothing. */
  joinable?: (join: (late: readonly C[]) => void) => void
}

/** No candidate opened: the last failure is its cause. */
export class Exhausted extends Error {
  constructor(cause: unknown) {
    super('exhausted', { cause })
  }
}

type State<T> =
  | { status: 'idle' | 'failed' }
  | { status: 'preparing'; stop: AbortController; answer: Promise<T> }
  | { status: 'ready'; stop: AbortController; value: T }

export const browserTimers: Timers = {
  setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
  clearTimeout: (handle) =>
    globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
}

export function raceSources<C, T>({
  candidates: first,
  height,
  needed = ENOUGH_HEIGHT,
  hers,
  episode,
  retain,
  prepare,
  fatal = () => false,
  failed,
  waiting,
  signal,
  timers = browserTimers,
  atOnce = PREPARED_AT_ONCE,
  underWay = () => false,
  joinable,
}: SourceRace<C, T>): Promise<{ candidate: C; value: T }> {
  const candidates = [...first]
  const states: State<T>[] = candidates.map(() => ({ status: 'idle' }))
  type Won = { candidate: C; value: T }
  let resolve!: (won: Won) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<Won>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  let done = false
  let lastError: unknown
  let graceOver = false
  let timer: unknown
  let challenger: unknown
  let slots = 1

  function finish(winner?: number, error?: unknown) {
    done = true
    if (challenger !== undefined) timers.clearTimeout(challenger)
    if (timer !== undefined) timers.clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
    states.forEach((state, i) => {
      if (i === winner || !('stop' in state)) return
      if (episode && winner !== undefined && retain) {
        const answer =
          state.status === 'ready' ? Promise.resolve(state.value) : state.answer
        retain(candidates[i], answer, state.stop)
      } else state.stop.abort()
    })
    const won = winner === undefined ? undefined : states[winner]
    if (won?.status === 'ready')
      resolve({ candidate: candidates[winner!], value: won.value })
    else reject(error)
  }
  function cancel() {
    if (!done) finish(undefined, signal?.reason)
  }
  function start(i: number) {
    const stop = new AbortController()
    const answer = prepare(candidates[i], stop.signal)
    states[i] = { status: 'preparing', stop, answer }
    answer.then(
      (value) => {
        if (done) return
        states[i] = { status: 'ready', stop, value }
        decide()
      },
      (error: unknown) => {
        if (done) return
        states[i] = { status: 'failed' }
        if (fatal(error)) return finish(undefined, error)
        lastError = error
        failed?.(candidates[i], error)
        decide()
        if (!done) launch()
      },
    )
  }
  /** Those under way that would not have begun by now take no place. */
  const beside = new Set(
    candidates.flatMap((c, i) => (i >= atOnce && underWay(c) ? [i] : [])),
  )
  /** The next one of an episode. A 1080p has a place beside a 4K at once: it
   * would wait behind one that says nothing. */
  function nextOfEpisode(isFull: boolean) {
    const idle = (is: (height: number) => boolean) =>
      states.findIndex(
        (s, i) => s.status === 'idle' && is(height(candidates[i]) ?? 0),
      )
    const isSharp = (height: number) => height >= UHD && height > needed
    const active = candidates.filter((_, i) => 'stop' in states[i])
    if (active.length && active.every((c) => isSharp(height(c) ?? 0))) {
      const beside = idle((height) => height >= needed && !isSharp(height))
      if (beside >= 0) return beside
    }
    if (isFull) return -1
    const high = idle((height) => height >= needed)
    return high >= 0 ? high : idle(() => true)
  }
  function launch() {
    if (episode) {
      let active = states.filter((s) => 'stop' in s).length
      while (active < 2) {
        const next = nextOfEpisode(active >= slots)
        if (next < 0) break
        start(next)
        active++
      }
      return
    }
    for (const i of beside) if (states[i].status === 'idle') start(i)
    let active = states.filter((s, i) => 'stop' in s && !beside.has(i)).length
    for (let i = 0; i < states.length && active < atOnce; i++)
      if (states[i].status === 'idle') {
        start(i)
        active++
      }
  }
  const left = () => {
    if (episode) return Math.max(0, SLOW_START_MS - episode.elapsed())
    return graceOver ? 0 : GRACE_MS
  }
  /** The one that starts now, by the rule of every player (`start-rule.ts`). */
  function starting() {
    const ready = states.findIndex(({ status }) => status === 'ready')
    const stateOf = ({ status }: (typeof states)[number], i: number) => {
      if (status === 'ready' || status === 'failed') return status
      // A film waits only for one ranked above the one that is ready.
      return episode || i < ready ? 'waiting' : 'failed'
    }
    const files = states.map((state, i): StartFile => ({
      state: stateOf(state, i),
      height: height(candidates[i]) ?? 0,
      hers: hers(candidates[i]),
    }))
    const own = startsNow(files, needed, left())
    if (own !== undefined) return own
    if (files.some((file) => file.hers && file.state === 'ready')) return
    // Only another language is ready. A better one in hers that is on its way
    // has as long as it takes, or what is left of an episode's start.
    const isHeld = states
      .slice(0, ready)
      .some(({ status }, i) => status === 'preparing' && files[i].hers)
    if (isHeld && (!episode || left() > 0)) return
    return startsNow(
      files.map((file) => ({ ...file, hers: true })),
      needed,
      left(),
    )
  }
  function decide() {
    const ready = states.findIndex((s) => s.status === 'ready')
    if (ready < 0) {
      if (states.every((s) => s.status === 'failed'))
        finish(undefined, new Exhausted(lastError))
      return
    }
    const winner = starting()
    if (winner !== undefined) return finish(winner)
    if (timer !== undefined || left() <= 0) return
    timer = timers.setTimeout(() => {
      timer = undefined
      graceOver = true
      if (!done) decide()
    }, Math.ceil(left()))
    waiting?.(candidates[ready])
  }

  if (signal?.aborted) {
    finish(undefined, signal.reason)
    return promise
  }
  signal?.addEventListener('abort', cancel, { once: true })
  if (!candidates.length) finish(undefined, new Exhausted(undefined))
  else {
    if (episode)
      challenger = timers.setTimeout(
        () => {
          slots = 2
          if (!done) launch()
        },
        Math.max(0, EPISODE_IDLE_MS - episode.elapsed()),
      )
    launch()
  }
  joinable?.((late) => {
    if (done) return
    candidates.push(...late)
    states.push(...late.map(() => ({ status: 'idle' as const })))
    launch()
  })
  return promise
}
