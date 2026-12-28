// The search for her language in the files whose listing names none, while the
// play tries the ones that say they have it (#5012). It belongs to the play and
// not to one request: a player asks again after each file that fails, and the
// search goes on meanwhile. The limits are the play's (`unstated-search.ts`). It
// keeps one file open, the best one proved to have the language, until the play
// takes it or needs it no more. With "Só estes" one play asks for each of her
// languages in turn, so what is kept of a file is what was read of it, and each
// request says what that means for the language it asks for (#5009).
import type { LookedAt, Read } from './debrid-files'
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
export type LookVerdict =
  | 'proven'
  | 'lacks'
  | 'unread'
  | 'unshown'
  | 'unsupported'

/** Looks that go on together, and when their time ends. */
type Run = {
  stop: AbortController
  time: AbortSignal
  began: number
  /** What the play had spent before. */
  from: number
}

type Outcome =
  /** It opened, and is not open any more. */
  | { kind: 'read'; read: Read }
  /** The time ended first. */
  | { kind: 'late' }
  | { kind: 'failed'; error: unknown }
  /** Nobody could look: the play opens it itself, if at all. */
  | { kind: 'left' }

/** How a request has the search open a file, and what it makes of one. */
export type Looking = {
  open: (id: string, signal: AbortSignal) => Promise<LookedAt>
  verdictOf: (id: string, read: Read) => LookVerdict
}
type Proof = { id: string; look: LookedAt }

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

export class SideSearch {
  /** The ids of the files to look at, best first. */
  #files: readonly string[] = []
  /** The place of each file of the title in the order of the play. */
  #places = new Map<string, number>()
  #looking: Looking = {
    open: () => Promise.reject(new CannotLook()),
    verdictOf: () => 'unread',
  }
  readonly #outcomes = new Map<string, Outcome>()
  readonly #running = new Set<string>()
  #proofs: Proof[] = []
  #found: Proof | undefined
  #run: Run | undefined
  #headStart: ReturnType<typeof setTimeout> | undefined
  #grace: ReturnType<typeof setTimeout> | undefined
  #hold: ReturnType<typeof setTimeout> | undefined
  #changed = Promise.withResolvers<void>()
  /** The file the play was last answered with. */
  #answered: string | undefined

  constructor(private readonly budget: Budget) {}

  /** A request of the play came, with `all` it may play as it ranks them now,
   * and the `files` among them to look at. What is open and serves this request
   * no more, which may ask for another language, is let go. */
  attend(
    all: readonly string[],
    files: readonly string[],
    looking: Looking,
    failed: ReadonlySet<string> = new Set(),
  ) {
    this.#files = files
    this.#looking = looking
    for (const [place, id] of all.entries()) this.#places.set(id, place)
    const serves = ({ id, look }: Proof) =>
      all.includes(id) && looking.verdictOf(id, look.read) === 'proven'
    if (this.#found && !serves(this.#found)) this.#release()
    const proofs = this.#proofs
    this.#proofs = proofs.filter(serves)
    for (const proof of proofs) if (!serves(proof)) this.#leave(proof)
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
    const opening = this.#looking.open(id, signal)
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

  #judge(id: string, look: LookedAt) {
    const verdict = this.#looking.verdictOf(id, look.read)
    console.info('Finder resolver search beside', verdict)
    this.budget.tried(id)
    if (verdict === 'proven') {
      this.#proofs.push({ id, look })
      return
    }
    if (verdict === 'unread') this.budget.unread(id)
    this.#leave({ id, look })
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
    for (const other of others) this.#leave(other)
    this.#found = best
    this.#hold = setTimeout(() => this.#release(), HOLD_MS)
    this.#hold.unref()
    this.#end()
    this.#tell()
  }

  #leave({ id, look }: Proof) {
    look.drop()
    this.#outcomes.set(id, { kind: 'read', read: look.read })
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
    if (found) this.#leave(found)
  }

  /** The play needs it no more: it ended, plays, or gave way to another. */
  stop() {
    clearTimeout(this.#headStart)
    this.#end()
    for (const proof of this.#proofs.splice(0)) this.#leave(proof)
    this.#release()
    this.#tell()
  }

  /** The file proved to have the language that is open now. */
  get found() {
    return this.#found && { id: this.#found.id, read: this.#found.look.read }
  }

  /** Whether the search has a say in the file, or will: not in one that has her
   * language and is open no more. */
  covers(id: string) {
    if (this.#found?.id === id || this.#running.has(id)) return true
    const outcome = this.#outcomes.get(id)
    if (outcome?.kind === 'read')
      return this.#looking.verdictOf(id, outcome.read) !== 'proven'
    if (outcome) return outcome.kind !== 'left'
    return (
      this.#files.includes(id) &&
      (this.#run !== undefined || this.#room() !== undefined)
    )
  }

  /** Whether it looked at the file, or does. */
  knows(id: string) {
    return this.covers(id) || this.#outcomes.has(id)
  }

  /** The play looks at the file itself from now on. */
  leaves(id: string) {
    this.#outcomes.set(id, { kind: 'left' })
  }

  outcomeOf(id: string) {
    return this.#outcomes.get(id)
  }

  /** Gives the open file to the play. One that is not of `accounts`, whose key
   * is gone since, is let go. */
  take(id: string, accounts: readonly string[]) {
    if (this.#found?.id !== id) return undefined
    clearTimeout(this.#hold)
    const { look } = this.#found
    this.#found = undefined
    this.#outcomes.set(id, { kind: 'read', read: look.read })
    if (accounts.includes(look.read.client.account)) {
      look.keep()
      return look
    }
    look.drop()
    return undefined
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

/** What each player looks for now, and the play whose file it got last. Each
 * is named by the play and the language picked in it (`unstated-search.ts`). */
const players = playMemory(() => ({
  search: undefined as (Asking & { side: SideSearch }) | undefined,
  got: undefined as string | undefined,
}))

/** What a player asks for: the play, and the title it is of. */
type Asking = { play: string; title: string }

/** The player looks for this now, and one thing at a time: a search of another
 * title, quality or picked language ends. */
export function searchesFor(
  player: string,
  search: Asking & { side: SideSearch },
) {
  const now = players.of(player)!
  if (now.search?.side !== search.side) now.search?.side.stop()
  now.search = search
}

/** The player got a file to play, however it was opened. */
export function playerGot(
  playing: { player: string } | undefined,
  play: string | undefined,
) {
  if (playing) players.of(playing.player)!.got = play
}

/** The player kept its place in `title`: it has a picture, or left. The search
 * goes on when the place is of what it played before: a film stays on the
 * screen while another quality or language of it, or another title, is looked
 * for. */
export function keptPlace(player: string, title: string) {
  const now = players.of(player)!
  const { search, got } = now
  if (search?.title !== title || (got ?? search.play) !== search.play) return
  search.side.stop()
  now.search = undefined
}
