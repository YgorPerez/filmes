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
  /** `onOpen`: it is open, before its tracks are read. */
  open: (
    id: string,
    signal: AbortSignal,
    onOpen: () => void,
  ) => Promise<LookedAt>
  verdictOf: (id: string, read: Read) => LookVerdict
  /** Whether the file goes before `other`, which has the language, for nothing but
   * tracks that did not come in time (#6081). */
  goesLate: (id: string, other: string) => boolean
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
  late: (id: string) => void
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
    goesLate: () => false,
  }
  readonly #outcomes = new Map<string, Outcome>()
  readonly #running = new Set<string>()
  /** Those of them that are open. */
  readonly #opened = new Set<string>()
  /** Those that a lower file proved to have the language waits for, past its time. */
  #awaited: ReadonlySet<string> | undefined
  #proofs: Proof[] = []
  #found: Proof | undefined
  /** The files that opened and whose tracks did not come in time, open for the play:
   * one may go before a lower file (#6081), and to open it again would add it to
   * the account twice. */
  readonly #late = new Map<string, LookedAt>()
  #run: Run | undefined
  #headStart: ReturnType<typeof setTimeout> | undefined
  #grace: ReturnType<typeof setTimeout> | undefined
  #hold: ReturnType<typeof setTimeout> | undefined
  #holdLate: ReturnType<typeof setTimeout> | undefined
  #changed = Promise.withResolvers<void>()
  /** The requests of the play that go on now. */
  readonly #askers = new Set<object>()
  /** The last file that a request took, for the others that went on then: they play
   * the same link, and none adds it to the account again (#6081). */
  #taken: { proof: Proof; others: Set<object> } | undefined
  /** The file the play was last answered with. */
  #answered: string | undefined

  constructor(private readonly budget: Budget) {}

  /** The request `asker` of the play came, with `all` it may play as it ranks them now,
   * and the `files` among them to look at. What is open and serves this request
   * no more, which may ask for another language, is let go. */
  attend(
    asker: object,
    all: readonly string[],
    files: readonly string[],
    looking: Looking,
    failed: ReadonlySet<string> = new Set(),
  ) {
    this.#askers.add(asker)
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
    const opening = this.#looking.open(id, signal, () => {
      if (this.#run === run) this.#opened.add(id)
    })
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
        this.#opened.delete(id)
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
    if (verdict === 'unread' && look.read.late) this.#keepLate({ id, look })
    else this.#leave({ id, look })
  }

  /** Keeps a late one open, for as long as a file found: only the play knows which
   * of them has its turn. */
  #keepLate({ id, look }: Proof) {
    this.budget.late(id)
    this.#outcomes.set(id, { kind: 'read', read: look.read })
    this.#late.set(id, look)
    clearTimeout(this.#holdLate)
    this.#holdLate = setTimeout(() => this.#releaseLate(), HOLD_MS)
    this.#holdLate.unref()
  }

  #releaseLate() {
    clearTimeout(this.#holdLate)
    for (const look of this.#late.values()) look.drop()
    this.#late.clear()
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
   * one had its time. One of a better picture that is open by then has all the
   * time of its tracks, for it plays without them too. */
  #choose() {
    const [best, ...others] = this.#proofs.toSorted(
      (a, b) => this.#rank(a.id) - this.#rank(b.id),
    )
    if (!best) return
    const better = [...this.#running].filter(
      (id) => this.#rank(id) < this.#rank(best.id),
    )
    if (better.length && !this.#awaited) {
      this.#grace ??= setTimeout(() => {
        this.#awaited = new Set(this.#opened)
        this.#choose()
      }, GRACE_MS)
      return
    }
    const isAwaited = (id: string) =>
      this.#awaited?.has(id) && this.#looking.goesLate(id, best.id)
    if (better.some(isAwaited)) return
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
    this.#awaited = undefined
    const run = this.#run
    if (!run) return
    this.#run = undefined
    this.#running.clear()
    this.#opened.clear()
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
    this.#stopLooking()
    this.#releaseLate()
  }

  #stopLooking() {
    clearTimeout(this.#headStart)
    this.#end()
    for (const proof of this.#proofs.splice(0)) this.#leave(proof)
    this.#release()
    this.#tell()
  }

  /** The request `asker` waits for it no more. */
  leftBy(asker: object) {
    this.#askers.delete(asker)
    this.#taken?.others.delete(asker)
  }

  /** The request `asker` needs it no more, and it ends unless another one of the
   * play still waits for it (#6081). */
  doneBy(asker: object) {
    this.leftBy(asker)
    if (!this.#askers.size) this.stop()
  }

  /** The same for one that got a file with the language. The late ones stay for a
   * while: they are next should the player fail with that file. */
  servedTo(asker: object) {
    this.leftBy(asker)
    if (!this.#askers.size) this.#stopLooking()
  }

  #takenFor(asker: object) {
    return this.#taken?.others.has(asker) ? this.#taken.proof : undefined
  }

  /** The file proved to have the language that is open now, or the one that another
   * request took while `asker` went on. */
  foundFor(asker: object) {
    const found = this.#found ?? this.#takenFor(asker)
    return found && { id: found.id, read: found.look.read }
  }

  /** Whether it looks at the file now, or proved it and waits for a better one:
   * a request that opened it too would add it twice (#6135). */
  #hasOpen(id: string) {
    return this.#running.has(id) || this.#proofs.some((one) => one.id === id)
  }

  /** Whether the search has a say in the file, or will: not in one that has her
   * language and is open no more. */
  covers(id: string, asker: object = this) {
    if (this.foundFor(asker)?.id === id || this.#hasOpen(id)) return true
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

  #takeOpen(id: string) {
    if (this.#found?.id === id) {
      clearTimeout(this.#hold)
      const { look } = this.#found
      this.#found = undefined
      this.#outcomes.set(id, { kind: 'read', read: look.read })
      return look
    }
    const look = this.#late.get(id)
    this.#late.delete(id)
    return look
  }

  /** Gives the open file to the request `asker`. One that is not of `accounts`, whose key
   * is gone since, is let go. */
  take(id: string, accounts: readonly string[], asker: object) {
    const taken = this.#takenFor(asker)
    if (taken?.id === id && accounts.includes(taken.look.read.client.account))
      return taken.look
    const look = this.#takeOpen(id)
    if (!look) return undefined
    if (accounts.includes(look.read.client.account)) {
      look.keep()
      const others = new Set(this.#askers)
      others.delete(asker)
      this.#taken = { proof: { id, look }, others }
      return look
    }
    look.drop()
    return undefined
  }

  /** Resolves once a file was found or there is nothing more to look at. */
  async over(asker: object, signal: AbortSignal) {
    if (this.foundFor(asker)) return
    this.start()
    while (!this.foundFor(asker) && this.#run) {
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
