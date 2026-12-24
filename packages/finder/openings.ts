import type { PageFailure } from './failure-report.ts'

// How long each screen takes to open (#3167): one that is not ready 3 s after it was asked for is a Falha of its own,
// said once it opens or is given up, so that it carries the real time. Nothing runs on a timer: the time is counted as
// each opening ends. Only a screen or a list is given to it, never a play, a Download, an import or a change she saves.

/** From here on, a screen was slow. */
const SLOW_MS = 3000
/** A list that begins this soon after its page opened is part of the opening:
 * the page drew it and it asked for its own data. */
const SAME_MS = 100

/** Where the opening is, asked as it ends: an app only knows the page once it
 * came. */
export type OpeningPlace = () => Pick<PageFailure, 'route' | 'film'>

export function watchOpenings({
  now,
  counts,
  tell,
}: {
  /** In milliseconds. */
  now: () => number
  /** Whether time counts: she sees the page and there is a connection. Call
   * `moved` as it changes. */
  counts: () => boolean
  tell: (failure: PageFailure) => void
}) {
  /** What the opening still waits for. */
  const waiting = new Set<unknown>()
  let place: OpeningPlace = () => ({})
  let spent = 0
  /** When the time began to count; undefined while it does not. */
  let since: number | undefined
  let told = false
  /** When a page last opened; what comes next may be its lists. */
  let opened = -Infinity
  let paged = false

  function moved() {
    const time = now()
    if (since !== undefined) spent += time - since
    since = waiting.size > 0 && counts() ? time : undefined
  }
  function leave() {
    if (waiting.size === 0) return
    waiting.clear()
    moved()
    if (paged) opened = now()
    paged = false
    if (told || spent < SLOW_MS) return
    told = true
    tell({
      operation: 'page',
      code: 'slow',
      took: Math.round(spent),
      ...place(),
    })
  }
  function begin(key: unknown, at: OpeningPlace, already = 0) {
    waiting.add(key)
    place = at
    spent = already
    told = false
    moved()
  }
  return {
    /** She asked for a page, `already` so many ms ago: the one still on its
     * way was given up. */
    page(this: void, key: unknown, at: OpeningPlace, already?: number) {
      leave()
      begin(key, at, already)
      paged = true
    },
    /** A list on the page waits for its data. */
    list(this: void, key: unknown, at: OpeningPlace) {
      if (waiting.size === 0 && now() - opened > SAME_MS) begin(key, at)
      else {
        waiting.add(key)
        moved()
      }
    },
    /** What `key` waited for came, or failed. */
    done(this: void, key: unknown) {
      if (waiting.size > 1) waiting.delete(key)
      else if (waiting.has(key)) leave()
    },
    /** She left before it opened. */
    leave,
    /** The page was hidden or seen, or the connection came or went. */
    moved,
    /** There was no connection all along: the time so far does not count. */
    lost(this: void) {
      moved()
      spent = 0
    },
  }
}

export type Openings = ReturnType<typeof watchOpenings>
