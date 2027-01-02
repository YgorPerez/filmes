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

/** The slowest read of an opening: what the server's answer to it took, and,
 * when the answer says it, how much of that was the server's own work and how
 * much its wait before that work began (#5288). */
export type OpeningRead = {
  answer: number
  server?: number | undefined
  serverWait?: number | undefined
}

/** A read on its way to the server. */
export type ReadOnItsWay = {
  /** The answer came; what it gives takes the server's own time and the wait
   * before it, which may be inside the answer. */
  came: () => (server?: number, serverWait?: number) => void
  /** No answer came. */
  gone: () => void
}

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
  /** The time that counted since the first read, with an opening or not: a
   * read may leave before the opening that waits for it begins. */
  let clock = 0
  let ticking: number | undefined
  /** The reads with no answer yet, by when they left on `clock`. */
  const reads = new Map<unknown, number>()
  /** The opening's slowest read so far. `at`: what the opening had taken as
   * the answer came; none for a read without one. */
  let slowest: (OpeningRead & { at?: number }) | undefined
  /** What the opening had taken before its page was asked for. */
  let redirect = 0

  function moved() {
    const time = now()
    const counting = counts()
    if (since !== undefined) spent += time - since
    since = waiting.size > 0 && counting ? time : undefined
    if (ticking !== undefined) clock += time - ticking
    ticking = counting ? time : undefined
  }
  function slower(read: NonNullable<typeof slowest>) {
    if (waiting.size > 0 && !(slowest && read.answer <= slowest.answer))
      slowest = read
  }
  /** Where the time went, by the slowest read. What nobody knows is left out:
   * no read, one with no answer, or a server's time that is of another answer
   * (a copy the browser kept) or passed with the page hidden. */
  function split() {
    const before = redirect >= 0.5 && { redirect: Math.round(redirect) }
    if (slowest?.at === undefined) return { ...before }
    const { answer, server, serverWait, at } = slowest
    const worked = server !== undefined && server <= answer
    return {
      ...before,
      answer: Math.round(answer),
      ...(worked &&
        serverWait !== undefined &&
        serverWait + server <= answer && {
          serverWait: Math.round(serverWait),
        }),
      ...(worked && { server: Math.round(server) }),
      after: Math.round(spent - at),
    }
  }
  function close(came: boolean) {
    if (waiting.size === 0) return
    moved()
    // One she gave up on may still wait for its slowest.
    if (!came)
      for (const left of reads.values()) slower({ answer: clock - left })
    waiting.clear()
    since = undefined
    if (paged) opened = now()
    paged = false
    if (told || spent < SLOW_MS) return
    told = true
    tell({
      operation: 'page',
      code: 'slow',
      took: Math.round(spent),
      ...split(),
      ...place(),
    })
  }
  const leave = () => close(false)
  function begin(
    key: unknown,
    at: OpeningPlace,
    already = 0,
    read?: OpeningRead & { redirect?: number },
  ) {
    waiting.add(key)
    redirect = read?.redirect ?? 0
    slowest = read && { ...read, at: redirect + read.answer }
    place = at
    spent = already
    told = false
    moved()
  }
  return {
    /** She asked for a page, `already` so many ms ago, and `read` is what the
     * server's answer took of them, after the `redirect` ms of whatever came
     * before the page itself: the one still on its way was given up. */
    page(
      this: void,
      key: unknown,
      at: OpeningPlace,
      already?: number,
      read?: OpeningRead & { redirect?: number },
    ) {
      leave()
      // Navigation starts a new page. A list, in contrast, may register
      // just after its own read has started.
      reads.clear()
      begin(key, at, already, read)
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
    /** Something of a page asks the server; the opening it is of may begin
     * right after. */
    read(this: void): ReadOnItsWay {
      moved()
      const read = {}
      reads.set(read, clock)
      const over = () => {
        moved()
        const left = reads.get(read)
        if (left === undefined) return undefined
        reads.delete(read)
        return clock - left
      }
      return {
        came() {
          const answer = over()
          if (answer === undefined) return () => {}
          const known: NonNullable<typeof slowest> = {
            answer,
            at: spent,
          }
          slower(known)
          return (server, serverWait) =>
            void Object.assign(known, { server, serverWait })
        },
        gone() {
          const answer = over()
          if (answer !== undefined) slower({ answer })
        },
      }
    },
    /** What `key` waited for came, or failed (`came` false). */
    done(this: void, key: unknown, came = true) {
      if (waiting.size > 1) waiting.delete(key)
      else if (waiting.has(key)) close(came)
    },
    /** She left before it opened. */
    leave,
    /** The page was hidden or seen, or the connection came or went. */
    moved,
    /** There was no connection all along: the time so far does not count. */
    lost(this: void) {
      moved()
      spent = 0
      redirect = 0
      slowest = undefined
    },
  }
}

export type Openings = ReturnType<typeof watchOpenings>
