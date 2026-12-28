// The search for her language in the files whose listing names none, while the
// play tries the ones that say they have it (#5012). It belongs to the play and
// not to one request: a player asks again after each file that fails, and the
// search goes on meanwhile. The limits are the play's (`unstated-search.ts`). It
// keeps one file open, the best one proved to have the language, until the play
// takes it or needs it no more.
import { playMemory } from './play-counter'

/** Files looked at side by side, over all the keys of the Casa. Decision of the
 * Owner of 2026-12-28 (#5009); more was not measured. */
const AT_ONCE = 4
/** How long a first file that names her language has to open before the others
 * are looked at. */
const HEAD_START_MS = 800
/** How long a file proved to have the language waits for a better one that is
 * still being looked at. */
const GRACE_MS = 750
/** How long the file found stays open while the player tries another. */
const HOLD_MS = 60_000

/** What the tracks of a file that opened say of it for this play. */
export type Verdict = 'proven' | 'lacks' | 'unread' | 'unsupported'

/** Looks that go on together, and when their time ends. */
type Run = {
  stop: AbortController
  time: AbortSignal
  began: number
  /** What the play had spent before. */
  from: number
}

type Look = { verdict: Verdict; keep: () => void; drop: () => void }
export type Outcome =
  | { kind: Exclude<Verdict, 'proven'> }
  /** The time ended first. */
  | { kind: 'late' }
  | { kind: 'failed'; error: unknown }
  /** Nothing more to say here: the play opens it itself, if at all. */
  | { kind: 'left' }

/** The key failed, and not the file: the play finds that out by itself. */
export class CannotLook extends Error {}

/** What the search may still spend, and what it did. */
type Budget = {
  /** Files that may still be tried. */
  files: () => number
  ms: () => number
  spend: (from: number, ms: number) => void
  spent: () => number
  tried: (id: string) => void
  unread: (id: string) => void
}

/** How long a look that heeds the end of its time has to say how it ended. */
const HEEDS_MS = 100

const whenAborted = (signal: AbortSignal) => {
  const { promise, resolve } = Promise.withResolvers<undefined>()
  if (signal.aborted) resolve(undefined)
  else
    signal.addEventListener('abort', () => resolve(undefined), { once: true })
  return promise
}

/** Resolves when nobody waits for a look of the run any more. */
async function giveUp({ stop, time }: Run) {
  await Promise.race([whenAborted(stop.signal), whenAborted(time)])
  if (stop.signal.aborted) return undefined
  const { promise, resolve } = Promise.withResolvers<undefined>()
  setTimeout(() => resolve(undefined), HEEDS_MS)
  return promise
}

export class SideSearch<L extends Look = Look> {
  /** The ids of the files to look at, best first. */
  #files: readonly string[] = []
  /** The place of each file of the title in the order of the play. */
  #places = new Map<string, number>()
  #open: (id: string, signal: AbortSignal) => Promise<L> = () =>
    Promise.reject(new CannotLook())
  readonly #outcomes = new Map<string, Outcome>()
  readonly #running = new Set<string>()
  #proofs: { id: string; look: L }[] = []
  #found: { id: string; look: L } | undefined
  #run: Run | undefined
  #headStart: ReturnType<typeof setTimeout> | undefined
  #grace: ReturnType<typeof setTimeout> | undefined
  #hold: ReturnType<typeof setTimeout> | undefined
  #changed = Promise.withResolvers<void>()
  /** The file the play was last answered with. */
  #answered: string | undefined

  constructor(private readonly budget: Budget) {}

  /** A request of the play came, with `all` it may play as it ranks them now,
   * and the `files` among them to look at. */
  attend(
    all: readonly string[],
    files: readonly string[],
    open: (id: string, signal: AbortSignal) => Promise<L>,
    failed: ReadonlySet<string> = new Set(),
  ) {
    this.#files = files
    this.#open = open
    for (const [place, id] of all.entries()) this.#places.set(id, place)
    if (this.#found && !all.includes(this.#found.id)) this.#release()
    const failedSince =
      this.#answered !== undefined && failed.has(this.#answered)
    if (failedSince || this.#run) this.start()
    else {
      clearTimeout(this.#headStart)
      this.#headStart = setTimeout(() => this.start(), HEAD_START_MS)
    }
  }

  /** The request answered `file`, or that one did not open. */
  answered(file: string | undefined) {
    this.unanswered()
    this.#answered = file
    if (file === undefined) this.start()
  }

  /** The request ended with nothing to go on from. */
  unanswered() {
    clearTimeout(this.#headStart)
  }

  #next() {
    return this.#files.find(
      (id) => !this.#outcomes.has(id) && !this.#running.has(id),
    )
  }

  /** The next file that the limits still let it look at. */
  #room() {
    if (this.#found || this.#proofs.length || this.budget.ms() <= 0)
      return undefined
    if (this.#run?.time.aborted) return undefined
    return this.budget.files() > this.#running.size ? this.#next() : undefined
  }

  /** Looks at files, if it does not yet and any is left. */
  start() {
    clearTimeout(this.#headStart)
    if (this.#room() === undefined) return
    this.#run ??= {
      stop: new AbortController(),
      time: AbortSignal.timeout(this.budget.ms()),
      began: Date.now(),
      from: this.budget.spent(),
    }
    for (;;) {
      const id = this.#running.size < AT_ONCE ? this.#room() : undefined
      if (id === undefined) return
      this.#running.add(id)
      void this.#look(id, this.#run)
    }
  }

  async #look(id: string, run: Run) {
    const signal = AbortSignal.any([run.stop.signal, run.time])
    let given = false
    const opening = this.#open(id, signal)
    // It may still come, when nobody waits for it: its request was sent.
    opening.then(
      (look) => given && look.drop(),
      () => {
        // The race below has the reason, and one that comes later is the end
        // of a look that was given up.
      },
    )
    try {
      const look = await Promise.race([opening, giveUp(run)])
      given = look === undefined
      if (run.stop.signal.aborted) look?.drop()
      else if (look) this.#judge(id, look)
      else this.#settle(id, { kind: 'late' })
    } catch (error) {
      if (run.stop.signal.aborted) return
      if (error instanceof CannotLook) this.#outcomes.set(id, { kind: 'left' })
      else if (run.time.aborted && error === run.time.reason)
        this.#settle(id, { kind: 'late' })
      else this.#settle(id, { kind: 'failed', error })
    } finally {
      // Once stopped, what runs is another run's.
      if (this.#run === run) {
        this.#running.delete(id)
        this.#goOn()
      }
    }
  }

  #settle(id: string, outcome: Outcome) {
    this.#outcomes.set(id, outcome)
    this.budget.tried(id)
  }

  #judge(id: string, look: L) {
    if (look.verdict === 'proven') {
      this.budget.tried(id)
      this.#proofs.push({ id, look })
      return
    }
    look.drop()
    if (look.verdict === 'unread') this.budget.unread(id)
    this.#settle(id, { kind: look.verdict })
  }

  #goOn() {
    if (this.#proofs.length) this.#choose()
    else this.start()
    if (!this.#running.size) this.#end()
    this.#tell()
  }

  #tell() {
    this.#changed.resolve()
    this.#changed = Promise.withResolvers()
  }

  readonly #rank = (id: string) => this.#places.get(id) ?? Infinity

  /** Takes the best file proved, once no better one is being looked at or that
   * one had its time. */
  #choose(now = false) {
    const [best, ...others] = this.#proofs.toSorted(
      (a, b) => this.#rank(a.id) - this.#rank(b.id),
    )
    if (!best) return
    const better = [...this.#running].some(
      (id) => this.#rank(id) < this.#rank(best.id),
    )
    if (better && !now) {
      this.#grace ??= setTimeout(() => this.#choose(true), GRACE_MS)
      return
    }
    this.#proofs = []
    for (const { id, look } of others) this.#leave(id, look)
    this.#found = best
    this.#hold = setTimeout(() => this.#release(), HOLD_MS)
    this.#hold.unref()
    this.#end()
    this.#tell()
  }

  #leave(id: string, look: L) {
    look.drop()
    this.#outcomes.set(id, { kind: 'left' })
  }

  /** Nothing is looked at any more, for now. */
  #end() {
    clearTimeout(this.#grace)
    this.#grace = undefined
    const run = this.#run
    if (!run) return
    this.#run = undefined
    this.#running.clear()
    this.budget.spend(
      run.from,
      run.time.aborted ? Infinity : Date.now() - run.began,
    )
    run.stop.abort()
  }

  #release() {
    clearTimeout(this.#hold)
    const found = this.#found
    this.#found = undefined
    if (found) this.#leave(found.id, found.look)
  }

  /** The play needs it no more: it ended, plays, or gave way to another. */
  stop() {
    clearTimeout(this.#headStart)
    this.#end()
    for (const { id, look } of this.#proofs.splice(0)) this.#leave(id, look)
    this.#release()
    this.#tell()
  }

  /** The file proved to have the language that is open now. */
  get found() {
    return this.#found?.id
  }

  /** Whether the search has a say in the file, or will. */
  covers(id: string) {
    if (this.found === id || this.#running.has(id)) return true
    const outcome = this.#outcomes.get(id)
    if (outcome) return outcome.kind !== 'left'
    return (
      this.#files.includes(id) &&
      (this.#run !== undefined || this.#room() !== undefined)
    )
  }

  outcomeOf(id: string) {
    return this.#outcomes.get(id)
  }

  /** Gives the open file to the play. */
  take(id: string) {
    if (this.#found?.id !== id) return undefined
    clearTimeout(this.#hold)
    const { look } = this.#found
    this.#found = undefined
    this.#outcomes.set(id, { kind: 'left' })
    look.keep()
    return look
  }

  /** Resolves once a file was found or there is nothing more to look at. */
  async over(signal: AbortSignal) {
    this.start()
    while (!this.#found && this.#run) {
      await Promise.race([this.#changed.promise, whenAborted(signal)])
      signal.throwIfAborted()
    }
  }
}

/** What each player plays, and the searches of that play. */
const playing = playMemory(() => ({
  title: undefined as string | undefined,
  searches: new Set<SideSearch>(),
}))

/** The search is part of what the player plays now: those of what it played
 * before end. */
export function searchesFor(
  { player, title }: { player: string; title: string | undefined },
  search: SideSearch,
) {
  const now = playing.of(player)!
  if (now.title !== title) stopSearches(player)
  now.title = title
  now.searches.add(search)
}

/** The player has a picture, or left. */
export function stopSearches(player: string) {
  const now = playing.of(player)!
  for (const search of now.searches) search.stop()
  now.searches.clear()
}
