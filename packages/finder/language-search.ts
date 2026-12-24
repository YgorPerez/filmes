// After a play falls back to another language, the wanted one is looked for
// while the video plays (#2704, map #2701). On Wi-Fi or a cable it runs by
// itself: three rounds in fifteen minutes. On mobile data, or when the device
// does not say how it is connected, it asks first and runs one round. A file
// that opened is offered, never switched to on its own. The Android player
// follows the same steps (LanguageSearch.kt).
import type { Timers } from './source-race.ts'

/** When each round starts, from the moment the other language plays. */
export const ROUNDS_MS = [60_000, 8 * 60_000, 15 * 60_000]
/** How long "Tentar em alemão", or that nothing was found, stays up. */
export const ASK_MS = 20_000
/** Files checked at once while the video plays. */
export const CHECKED_BESIDE = 4

export type LanguageOffer<T> =
  | { status: 'ask' | 'searching' | 'none' }
  | { status: 'ready'; found: T }

export type LanguageSearch<T> = {
  /** "Tentar em alemão": one round, now. */
  ask: () => void
  /** What is on offer, taken: the search ends and closes nothing. */
  take: () => T | undefined
  /** She declined, left, or the connection changed. */
  stop: () => void
}

export function searchLanguage<T>({
  automatic,
  round,
  show,
  close,
  timers,
}: {
  /** The device is on Wi-Fi or a cable. */
  automatic: boolean
  /** One round: the file that opened, or undefined. */
  round: (signal: AbortSignal) => Promise<T | undefined>
  show: (offer: LanguageOffer<T> | undefined) => void
  /** Lets go of a file nobody took. */
  close: (found: T) => void
  timers: Timers
}): LanguageSearch<T> {
  const work = new AbortController()
  let timer: unknown
  let found: T | undefined
  let searching = false
  function later(run: () => void, ms: number) {
    timer = timers.setTimeout(run, ms)
  }
  async function search(asked: boolean, next: () => void) {
    if (searching) return
    searching = true
    if (asked) show({ status: 'searching' })
    const opened = await round(work.signal).catch(() => undefined)
    searching = false
    if (work.signal.aborted) {
      if (opened !== undefined) close(opened)
      return
    }
    if (opened === undefined) return next()
    found = opened
    show({ status: 'ready', found: opened })
  }
  function rounds(i: number) {
    if (i === ROUNDS_MS.length) return
    later(
      () => void search(false, () => rounds(i + 1)),
      ROUNDS_MS[i] - (ROUNDS_MS[i - 1] ?? 0),
    )
  }
  function hideLater() {
    later(() => show(undefined), ASK_MS)
  }
  function end() {
    work.abort()
    timers.clearTimeout(timer)
    show(undefined)
  }
  if (automatic) rounds(0)
  else {
    show({ status: 'ask' })
    hideLater()
  }
  return {
    ask() {
      if (searching || work.signal.aborted) return
      timers.clearTimeout(timer)
      void search(true, () => {
        show({ status: 'none' })
        hideLater()
      })
    },
    take() {
      const taken = found
      found = undefined
      end()
      return taken
    },
    stop() {
      const left = found
      found = undefined
      end()
      if (left !== undefined) close(left)
    },
  }
}
