// The one rule by which an automatic play prepares its files (#6242): what is
// ready goes first, and nothing that is pending holds it. A file an account
// holds, or a peer of the device, is ready. A link that was not asked yet, a
// file the service would have to add, an addon and an account that did not
// answer are pending.
import { SILENCE_MS } from './debrid-client'
import type { PreparationSample, PreparationWidth } from './ranked-recovery'

/** How many reads of one service go side by side (#2499). */
const MOST_READS = 2

/** One way to get a file, as things are now. */
export type Offer<C> = {
  /** Names the attempt: the file, and the account it goes through. */
  key: string
  /** Names the file: one attempt of it at a time, while it answers. */
  id: string
  file: C
  kind: 'ready' | 'link' | 'add'
  /** At the height a play starts at without waiting for a better file. */
  high: boolean
  /** The services it reads, or the origin of its link. */
  routes: readonly string[]
  /** The service has to download it. */
  fetches?: boolean
}

/** What did not answer yet, and whether it may bring a file that starts at once. */
export type Pending = { high: boolean; accounts: boolean; addons: boolean }

type Attempt<C, T> = {
  offer: Offer<C>
  since: number
  reads: boolean
  stop: AbortController
  done: Promise<{ attempt: Attempt<C, T>; result: T | null }>
}

export type Race<C, T> = {
  width: PreparationWidth
  /** Ends the race: who asked is gone, or the time is over. */
  signal: AbortSignal
  /** The time alone. What is in reserve plays then. */
  deadline: AbortSignal
  /** Every way to get a file, best first. It is asked again after each
   * answer: a late account or addon moves the files. */
  offers: () => readonly Offer<C>[]
  /** Null when the file did not open. `read` tells that its service is free
   * again, before the file opens. */
  prepare: (
    offer: Offer<C>,
    signal: AbortSignal,
    read: () => void,
  ) => Promise<T | null>
  pending: () => Pending
  /** The next answer of an addon or an account; none when all did. */
  news: () => Promise<unknown> | undefined
  /** Asks for more files once no high one is left. Whether it did. */
  widen: () => boolean
  observe?: (sample: PreparationSample) => void
}

class Preparations<C, T> {
  readonly #active = new Map<string, Attempt<C, T>>()
  readonly #done = new Set<string>()
  /** Had their time and gave their place: they come after what was not tried. */
  readonly #later = new Set<string>()
  readonly #stop = new AbortController()
  #reserve: { file: C; result: T } | undefined
  /** When the last high file answered, or the race began. */
  #quiet = Date.now()
  started = 0
  peak = 0

  constructor(private readonly race: Race<C, T>) {}

  #isStalled = ({ offer, since }: Attempt<C, T>) =>
    this.#later.has(offer.key) || Date.now() - since >= SILENCE_MS

  /** What may begin, in its order: high before low, ready before pending, and
   * one that had its time at the end. High files of an idle route go before
   * the others of their kind: one origin that hangs must not take every place. */
  #waiting() {
    const answering = new Set(
      [...this.#active.values()]
        .filter((attempt) => !this.#isStalled(attempt))
        .map(({ offer }) => offer.id),
    )
    const busy = new Set(
      [...this.#active.values()].flatMap(({ offer }) => offer.routes),
    )
    const rank = ({ key, kind, high, routes }: Offer<C>) =>
      (this.#later.has(key) ? 16 : 0) +
      (high ? 0 : 8) +
      ['ready', 'link', 'add'].indexOf(kind) * 2 +
      (high && routes.some((route) => busy.has(route)) ? 1 : 0)
    return this.race
      .offers()
      .filter(
        ({ key, id }) =>
          !this.#done.has(key) && !this.#active.has(key) && !answering.has(id),
      )
      .sort((a, b) => rank(a) - rank(b))
  }

  #reads(route: string) {
    return [...this.#active.values()].filter(
      ({ offer, reads }) => reads && offer.routes.includes(route),
    )
  }

  /** Whether its service takes one more read. */
  #hasRoute = ({ kind, routes }: Offer<C>) =>
    kind !== 'ready' ||
    routes.every((route) => this.#reads(route).length < MOST_READS)

  /** The attempt that gives its place to `offer`. One that is ready takes it
   * from any that is pending, and everything from one that had its time. */
  #givesWay(offer: Offer<C>) {
    const room = this.#hasRoute(offer)
    return [...this.#active.values()].reverse().find((attempt) => {
      const { offer: other, reads } = attempt
      if (
        !room &&
        !(reads && offer.routes.some((r) => other.routes.includes(r)))
      )
        return false
      if (this.#isStalled(attempt)) return !this.#later.has(offer.key)
      if (this.#later.has(offer.key)) return false
      if (offer.high !== other.high) return offer.high
      return offer.kind === 'ready' && other.kind !== 'ready'
    })
  }

  #leave(attempt: Attempt<C, T>) {
    const { key } = attempt.offer
    this.#active.delete(key)
    if (this.#isStalled(attempt)) this.#later.add(key)
    attempt.stop.abort(new DOMException('Gave its place', 'AbortError'))
  }

  #begin(offer: Offer<C>) {
    const stop = new AbortController()
    const signal = AbortSignal.any([
      this.race.signal,
      this.#stop.signal,
      stop.signal,
    ])
    const attempt = {
      offer,
      since: Date.now(),
      reads: true,
      stop,
    } as Attempt<C, T>
    this.#active.set(offer.key, attempt)
    attempt.done = this.race
      .prepare(offer, signal, () => (attempt.reads = false))
      .then((result) => ({ attempt, result }))
    // One that gave its place has nobody left to hear how it ended.
    attempt.done.catch(() => undefined)
    this.started++
    this.peak = Math.max(this.peak, this.#active.size)
  }

  /** Whether a high file is being prepared, or may begin. */
  #high(waiting: readonly Offer<C>[]) {
    const asked = (offer: Offer<C>) => offer.high && offer.kind !== 'add'
    return (
      waiting.some((one) => asked(one) && !this.#later.has(one.key)) ||
      [...this.#active.values()].some(
        (attempt) => asked(attempt.offer) && !this.#isStalled(attempt),
      )
    )
  }

  /** Whether the next of them may begin now. */
  #mayBegin(offer: Offer<C>, waiting: readonly Offer<C>[]) {
    const { high, accounts, addons } = this.race.pending()
    const isQuiet = Date.now() - this.#quiet >= SILENCE_MS
    if (offer.kind === 'add') {
      const busy = [...this.#active.values()].some(
        (one) => !this.#isStalled(one),
      )
      const first = waiting.some(
        ({ kind, key }) => kind !== 'add' && !this.#later.has(key),
      )
      // An account may hold it, and an addon may bring what needs no download.
      const waits = accounts || (addons && offer.fetches === true)
      return !this.#reserve && !busy && !first && (!waits || isQuiet)
    }
    if (offer.high) return true
    // A lower file is only read once no high one is tried. While one may
    // still come, it waits a moment: most of them answer within it.
    return !this.#reserve && !this.#high(waiting) && (!high || isQuiet)
  }

  fill() {
    for (;;) {
      const waiting = this.#waiting()
      const next = waiting.find((offer) => {
        if (!this.#mayBegin(offer, waiting)) return false
        if (this.#active.size < this.race.width && this.#hasRoute(offer))
          return true
        const other = this.#givesWay(offer)
        if (other) this.#leave(other)
        return other !== undefined
      })
      if (!next) return waiting
      this.#begin(next)
    }
  }

  /** The reserve, once nothing better may come. */
  released(waiting: readonly Offer<C>[]) {
    if (!this.#reserve || this.#high(waiting) || this.race.pending().high)
      return undefined
    return this.#reserve
  }

  get reserve() {
    return this.#reserve
  }

  get isOver() {
    return !this.#active.size
  }

  wantsMore(waiting: readonly Offer<C>[]) {
    return (
      !this.#high(waiting) &&
      (this.#reserve !== undefined ||
        waiting.some(({ kind, high }) => kind !== 'add' && !high))
    )
  }

  /** When something changes with no answer: an attempt had its time, or the
   * moment for a better file did. */
  #wakes() {
    const ends = [this.#quiet].concat(
      [...this.#active.values()].map(({ since }) => since),
    )
    const now = Date.now()
    const next = ends.map((at) => at + SILENCE_MS - now).filter((ms) => ms > 0)
    return next.length ? Math.min(...next) : undefined
  }

  /** The next thing that happens. A file that opened, if one did. */
  async answer(cancelled: Promise<never>) {
    const ms = this.#wakes()
    let timer: ReturnType<typeof setTimeout> | undefined
    const wake =
      ms === undefined
        ? undefined
        : new Promise<undefined>((resolve) => {
            timer = setTimeout(() => resolve(undefined), ms)
          })
    const news = this.race.news()?.then(() => undefined)
    try {
      const answer = await Promise.race([
        ...[...this.#active.values()].map(({ done }) => done),
        ...(news ? [news] : []),
        ...(wake ? [wake] : []),
        cancelled,
      ])
      if (!answer) return undefined
      const { attempt, result } = answer
      const { key, high, file } = attempt.offer
      this.#active.delete(key)
      this.#done.add(key)
      if (high) this.#quiet = Date.now()
      if (result === null) return undefined
      if (high) return { file, result }
      this.#reserve ??= { file, result }
      return undefined
    } finally {
      clearTimeout(timer)
    }
  }

  end() {
    this.#stop.abort()
  }
}

/** The first file that is ready to play, by `Race`. None when no way is left,
 * or when the time ended with nothing in reserve. */
export async function raceOffers<C, T>(
  race: Race<C, T>,
): Promise<{ file: C; result: T } | undefined> {
  const { signal, deadline } = race
  signal.throwIfAborted()
  const began = performance.now()
  const cancelled = Promise.withResolvers<never>()
  cancelled.promise.catch(() => undefined)
  const cancel = () => cancelled.reject(signal.reason)
  signal.addEventListener('abort', cancel, { once: true })
  const files = new Preparations(race)
  let won: { file: C; result: T } | undefined
  let outcome: PreparationSample['outcome'] = 'failed'
  try {
    for (;;) {
      const waiting = files.fill()
      if (files.wantsMore(waiting) && race.widen()) continue
      won = files.released(waiting)
      if (won || (files.isOver && !race.news())) break
      won = await files.answer(cancelled.promise)
      if (won) break
    }
    outcome = won ? 'ready' : 'exhausted'
  } catch (error) {
    // What the deadline cut short fails each in its own way.
    if (!deadline.aborted) throw error
    won = files.reserve
    outcome = won ? 'ready' : 'exhausted'
  } finally {
    files.end()
    signal.removeEventListener('abort', cancel)
    race.observe?.({
      width: race.width,
      peak: files.peak,
      started: files.started,
      elapsedMs: performance.now() - began,
      outcome: signal.aborted && !won ? 'cancelled' : outcome,
    })
  }
  return won
}

/** The answers that a play still waits for, by where they come from. Each is
 * heard once. */
export class Latecomers<Kind extends string> {
  readonly #reads = new Map<Promise<void>, Kind>()
  #next: Promise<unknown> | undefined

  /** `work` keeps what it brings before it ends, and never rejects. */
  add(kind: Kind, work: Promise<unknown>) {
    const read: Promise<void> = work.then(() => {
      this.#reads.delete(read)
      this.#next = undefined
    })
    this.#reads.set(read, kind)
    this.#next = undefined
  }

  awaits(...kinds: Kind[]) {
    return [...this.#reads.values()].some((kind) => kinds.includes(kind))
  }

  next() {
    if (!this.#reads.size) return undefined
    return (this.#next ??= Promise.race(this.#reads.keys()))
  }
}
