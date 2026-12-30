// After a source fails, the play prepares the next alternatives side by side
// (#2575, map #2567): up to three at once, best first, a failed one replaced by
// the next. The best ready source starts; a worse one ready in the same
// language waits at most GRACE_MS for a better one still preparing, and
// starts sooner if that one fails. What lost is cancelled, and a late answer
// changes nothing. The app replays these timelines in Kotlin (SourceRaceTest),
// where a source in the language the play wants does not wait (#3243).

import { EPISODE_IDLE_MS, SLOW_START_MS } from './playback-outcome.ts'

/** How long a ready source waits for a better one in its language. */
export const GRACE_MS = 5_000
/** Alternatives prepared at once (#2699). */
export const PREPARED_AT_ONCE = 3

export type Timers = {
  setTimeout: (run: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
}

export type SourceRace<C, T> = {
  /** Best first, as the resolver ranked them. */
  candidates: readonly C[]
  episode?: { elapsed: () => number; uhd: (candidate: C) => boolean }
  /** Transfer the episode's other open request to the decoder race. */
  retain?: (candidate: C, answer: Promise<T>, stop: AbortController) => void
  /** Gets a candidate ready to start: rejects when it will not open. */
  prepare: (candidate: C, signal: AbortSignal) => Promise<T>
  sameLanguage: (a: C, b: C) => boolean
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
  episode,
  retain,
  prepare,
  sameLanguage,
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
  function launch() {
    if (episode) {
      let active = states.filter((s) => 'stop' in s).length
      while (active < slots) {
        const uhd = states.findIndex(
          (s, i) => s.status === 'idle' && episode.uhd(candidates[i]),
        )
        const next =
          uhd >= 0 ? uhd : states.findIndex((s) => s.status === 'idle')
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
  function decide() {
    const ready = states.findIndex((s) => s.status === 'ready')
    if (ready < 0) {
      if (states.every((s) => s.status === 'failed'))
        finish(undefined, new Exhausted(lastError))
      return
    }
    if (episode) {
      const uhd = states.findIndex(
        (s, i) => s.status === 'ready' && episode.uhd(candidates[i]),
      )
      if (uhd >= 0) return finish(uhd)
      const left = SLOW_START_MS - episode.elapsed()
      if (
        left <= 0 ||
        !states.some(
          (s, i) => s.status !== 'failed' && episode.uhd(candidates[i]),
        )
      )
        return finish(ready)
      if (timer === undefined) {
        timer = timers.setTimeout(() => {
          timer = undefined
          if (!done) decide()
        }, Math.ceil(left))
        waiting?.(candidates[ready])
      }
      return
    }
    const better = states
      .slice(0, ready)
      .map((s, i) => (s.status === 'preparing' ? i : -1))
      .filter((i) => i >= 0)
    const held = better.some(
      (i) => !graceOver || !sameLanguage(candidates[i], candidates[ready]),
    )
    if (!held) return finish(ready)
    if (timer !== undefined) return
    timer = timers.setTimeout(() => {
      graceOver = true
      if (!done) decide()
    }, GRACE_MS)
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
