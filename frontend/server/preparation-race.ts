// The one rule by which an automatic play prepares its files (#6242): what is
// ready goes first, and nothing that is pending holds it. A file an account
// holds, or a peer of the device, is ready. A link that was not asked yet, a
// file the service would have to add, an addon and an account that did not
// answer are pending.
import { SILENCE_MS } from './debrid-client'
import type { PreparationSample, PreparationWidth } from './ranked-recovery'

/** How many reads of one service go side by side (#2499). */
const MOST_READS = 2
/** How long a lower file has before it gives its place: it opens between the high
 * ones, for when none of those does. */
const LOW_MS = 2500
/** How many go on at once, with those that gave their place and still open. */
const MOST_TOGETHER = 3
/** How long a file that gave its place goes on before another may end it. One that
 * takes longer than its share would never open if each new one ended it. */
const KEEPS_MS = 10_000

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
  /** The service may have to download it. */
  fetches?: boolean
  /** It said so. */
  downloads?: boolean
}

/** What did not answer yet, and whether it may bring a file that starts at once. */
export type Pending = { high: boolean; accounts: boolean; addons: boolean }

type Attempt<C, T> = {
  offer: Offer<C>
  since: number
  reads: boolean
  /** It gave its place, and still opens beside the others. */
  isBeside?: true
  stop: AbortController
  done: Promise<{ attempt: Attempt<C, T>; result: T | null }>
}

export type Race<C, T> = {
  width: PreparationWidth
  /** Ends the race: who asked is gone, or the time is over. */
  signal: AbortSignal
  /** The time alone. What is in reserve plays then. */
  deadline: AbortSignal
  /** When an addon that says nothing keeps no download from beginning. */
  lastCall?: number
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

/** How long an offer has before it gives its place. */
const shareOf = ({ high }: { high: boolean }) => (high ? SILENCE_MS : LOW_MS)

class Preparations<C, T> {
  readonly #active = new Map<string, Attempt<C, T>>()
  readonly #done = new Set<string>()
  /** Had their time and gave their place: they come after what was not tried. */
  readonly #later = new Set<string>()
  /** The files of those, whichever account they went through. */
  readonly #silent = new Set<string>()
  readonly #stop = new AbortController()
  #reserve: { file: C; result: T } | undefined
  /** When the last high file answered, or the race began. */
  #quiet = Date.now()
  started = 0
  peak = 0

  constructor(private readonly race: Race<C, T>) {}

  #isStalled = ({ offer, since }: Attempt<C, T>) =>
    this.#later.has(offer.key) || Date.now() - since >= shareOf(offer)

  /** No high file answered in the time that says a service is down. */
  get #isQuiet() {
    return Date.now() - this.#quiet >= SILENCE_MS
  }

  /** What may begin, in its order: high before low, ready before pending, a file
   * that said nothing through another account after those, and one that had its
   * time at the end. Once the high ones are quiet, one that is ready in a lower
   * height has its turn. High files of an idle route go before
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
    const silent = new Set(
      [...this.#active.values()]
        .filter(this.#isStalled)
        .map(({ offer }) => offer.id)
        .concat([...this.#silent]),
    )
    const isQuiet = this.#isQuiet
    const isLow = ({ kind, high }: Offer<C>) =>
      !high && !(isQuiet && kind !== 'add')
    const rank = (offer: Offer<C>) =>
      (this.#later.has(offer.key) ? 32 : 0) +
      (isLow(offer) ? 16 : 0) +
      (silent.has(offer.id) ? 8 : 0) +
      (offer.high || isLow(offer) ? rankOf(offer) : rankOf(offer) / 4 - 1)
    const rankOf = ({ kind, high, routes }: Offer<C>) =>
      (kind === 'link' && this.#silent.size
        ? 0
        : ['ready', 'link', 'add'].indexOf(kind) * 2) +
      (high && routes.some((route) => busy.has(route)) ? 1 : 0)
    return this.race
      .offers()
      .filter(
        ({ key, id }) =>
          !this.#done.has(key) && !this.#active.has(key) && !answering.has(id),
      )
      .sort((a, b) => rank(a) - rank(b))
  }

  /** Whether a read of `attempt` holds the service that `offer` asks. */
  #holds = ({ offer, reads }: Attempt<C, T>, { routes }: Offer<C>) =>
    reads && routes.some((route) => offer.routes.includes(route))

  /** The attempt that gives its place to `offer`. One that is ready takes it
   * from any that is pending, and everything from one that had its time. */
  #givesWay(offer: Offer<C>) {
    const isFree = this.#places < this.race.width
    return [...this.#active.values()].reverse().find((attempt) => {
      const { offer: other, isBeside } = attempt
      // It has no place to give.
      if (isBeside || isFree || !this.#fits(offer, attempt)) return false
      if (this.#isStalled(attempt)) return !this.#later.has(offer.key)
      if (this.#later.has(offer.key)) return false
      if (offer.high !== other.high) return offer.high && !this.#isQuiet
      // Once one that is ready said nothing, a link keeps the turn it got.
      if (this.#silent.size) return false
      return offer.kind === 'ready' && other.kind !== 'ready'
    })
  }

  /** Gives the place of `attempt` to `offer`. What it read so far is not lost while
   * there is room for it beside the others. */
  #leave(attempt: Attempt<C, T>, offer: Offer<C>) {
    const { id, high } = attempt.offer
    const isStalled = this.#isStalled(attempt)
    if (isStalled) {
      this.#silent.add(id)
      // The high ones have their time again.
      if (!high) this.#quiet = Date.now()
    }
    if (isStalled || !high) attempt.isBeside = true
    else this.#drop(attempt)
    this.#makeRoom(offer)
  }

  /** What ends for `offer` to begin, once `gives` left its place to it; undefined
   * when it has to wait for one of those that go on. */
  #endsFor(offer: Offer<C>, gives?: Attempt<C, T>) {
    const ends: Attempt<C, T>[] = []
    const goesOn = (one: Attempt<C, T>) =>
      one !== gives || this.#isStalled(one) || !one.offer.high
    for (;;) {
      const active = [...this.#active.values()].filter(
        (one) => goesOn(one) && !ends.includes(one),
      )
      const reading = active.filter((one) => this.#holds(one, offer))
      const isBusy = offer.kind === 'ready' && reading.length >= MOST_READS
      if (!isBusy && active.length < MOST_TOGETHER) return ends
      const beside = (isBusy ? reading : active).filter(
        (one) => one.isBeside || one === gives,
      )
      const lows = active.filter((one) => !one.offer.high)
      const ended =
        beside.find(({ since }) => Date.now() - since >= KEEPS_MS) ??
        // A high one ends a lower one, but never the last of them.
        (offer.high && lows.length > 1
          ? beside.findLast((one) => !one.offer.high)
          : undefined)
      if (!ended) return undefined
      ends.push(ended)
    }
  }

  #fits = (offer: Offer<C>, gives?: Attempt<C, T>) =>
    this.#endsFor(offer, gives) !== undefined

  #makeRoom(offer: Offer<C>) {
    for (const one of this.#endsFor(offer) ?? []) this.#drop(one)
  }

  #drop(attempt: Attempt<C, T>) {
    const { key } = attempt.offer
    if (this.#isStalled(attempt)) this.#later.add(key)
    this.#active.delete(key)
    attempt.stop.abort(new DOMException('Gave its place', 'AbortError'))
  }

  /** How many have a place. */
  get #places() {
    return [...this.#active.values()].filter((one) => !one.isBeside).length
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
    this.peak = Math.max(this.peak, this.#places)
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
    const isQuiet = this.#isQuiet
    if (offer.kind === 'add') {
      const { lastCall = 0 } = this.race
      const isLast = Date.now() >= lastCall
      // What is slow to open may still play: no download begins beside it.
      const busy = [...this.#active.values()].some(
        (one) => !this.#isStalled(one) || (offer.downloads && !isLast),
      )
      const first = waiting.some(
        ({ kind, key }) => kind !== 'add' && !this.#later.has(key),
      )
      // An account may hold it, and an addon may bring what needs no download.
      const waits = offer.downloads
        ? (addons && !isLast) || (accounts && !isQuiet)
        : (accounts || (addons && offer.fetches === true)) && !isQuiet
      return !this.#reserve && !busy && !first && !waits
    }
    if (offer.high) return true
    if (this.#reserve) return false
    // A lower file is only read once no high one is tried, or may still come.
    // Most of them answer within a moment: after it, it has its turn, and sooner
    // when the place is idle.
    const isIdle = Date.now() - this.#quiet >= LOW_MS
    return isQuiet || (!this.#high(waiting) && (!high || isIdle))
  }

  fill() {
    for (;;) {
      const waiting = this.#waiting()
      const next = waiting.find((offer) => {
        if (!this.#mayBegin(offer, waiting)) return false
        // The last of the places is for a better one that had no turn yet.
        if (
          !offer.high &&
          this.#active.size === MOST_TOGETHER - 1 &&
          waiting.some(
            ({ high, kind, key }) =>
              high && kind !== 'add' && !this.#later.has(key),
          )
        )
          return false
        const isFree = this.#places < this.race.width
        if (isFree && this.#fits(offer)) {
          this.#makeRoom(offer)
          return true
        }
        const other = this.#givesWay(offer)
        if (other) this.#leave(other, offer)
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
        // Nothing else opens, and what is left needs an add.
        [...this.#active.values()].every(this.#isStalled) ||
        waiting.some(({ kind, high }) => kind !== 'add' && !high))
    )
  }

  /** When something changes with no answer: an attempt had its time, or the
   * moment for a better file did. */
  #wakes() {
    const ends = [
      this.#quiet + LOW_MS,
      this.#quiet + SILENCE_MS,
      this.race.lastCall ?? 0,
    ].concat(
      [...this.#active.values()].flatMap(({ offer, since }) => [
        since + shareOf(offer),
        since + KEEPS_MS,
      ]),
    )
    const now = Date.now()
    const next = ends.map((at) => at - now).filter((ms) => ms > 0)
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
