// What is known of a file that a debrid downloads for a play (#4669). The play
// waits for as long as the service shows that it moves. The next file has its
// turn once the service itself showed, for a while, that it does not; what it
// did not say, or said oddly, is no evidence of that. Nobody waits for ever in
// silence either: then the client is told, and she chooses.

/** All the limits of the wait; why they are these is in
 * `docs/decisions/finder-tv/debrid.md`. There is none on the whole download. */
export const LIMITS = {
  /** No progress, as the service reports it. */
  stoppedMs: 3 * 60_000,
  /** In the queue of the service. */
  queuedMs: 10 * 60_000,
  /** With no news of it from the service, added up, while this server answers: then
   * she is asked. A player whose requests this server does not answer has a rule of
   * its own (`UNANSWERED_MS`). */
  withoutNewsMs: 2 * 60_000,
  /** At a stage that the service names and gives no numbers of, as when it unpacks
   * an NZB, or with bytes that come in and a percentage that does not go past where
   * it was. That is no stop either: then she is asked. */
  stageMs: 10 * 60_000,
  /** Two looks further apart say nothing of what went on between them: that counts
   * as time without news. A play with no name was not waiting then,
   * and its times start again. */
  gapMs: 60_000,
}

/** One look at the download, as the service answered it. What is absent, or no
 * number, is left out. */
export type Reading = {
  state: 'queued' | 'going' | 'working' | 'stalled'
  /** From 0 to 1. */
  progress?: number
  /** Bytes a second. */
  speed?: number
}

/** A number a service gave, no less than 0 and no more than `most`. */
export const measured = (value: unknown, most = Infinity) =>
  typeof value === 'number' && value >= 0 && value <= most ? value : undefined

/** `waiting`: it moves, or did until a moment ago. `unsure`: the same, but this
 * look said nothing. `stopped`: the next file has its turn. `unknown`: nobody can
 * tell, for long enough that she is asked. */
export type Verdict = 'waiting' | 'unsure' | 'stopped' | 'unknown'

/** The account that downloads. */
type Client = { readonly account: string }

/** Who looks. */
export type Waiter = {
  /** The play, by the name that its client gives it. Without one nobody can tell a
   * play that lost its network from another that begins. */
  play?: string
  /** She pressed Play, or "Tentar novamente": the times start again. */
  again?: boolean
  /** Its client asks her what to do, and says `again` when she answers. */
  asks?: boolean
}

/** What is confirmed of a download that gets no further. `flows`: bytes come in, by
 * its speed alone. */
type Quiet = 'queued' | 'stage' | 'flows' | 'still'
type Meaning = 'moves' | Quiet | 'unclear'

/** What one play knows of the download, since something last came in. */
type Wait = {
  looked: number
  /** The highest it was. One that goes back and comes again has not moved. */
  best?: number
  /** It began again from nothing, which starts the times once. */
  restarted?: true
  /** The last look that said something, and what. */
  told: number
  said?: Quiet
  /** How long it has been so without a break, and in all. A silence is in neither. */
  run: number
  spent: Record<Quiet, number>
  /** How long there was no news, in stretches longer than `LIMITS.gapMs`. A queue
   * between them does not clear it, or single looks at one would have no end. */
  withoutNews: number
}

type Followed = {
  looked: number
  best?: number
  /** It holds for every play, until something comes in. */
  stopped?: true
  /** By the play, the last one to look at the end. */
  waits: Map<string, Wait>
}

const downloads = new Map<string, Followed>()
const MOST = 1024
const MOST_WAITS = 32

const nameOf = ({ account }: Client, hash: string) =>
  `${account}:${hash.toLowerCase()}`

/** Forgets every download: for tests, as a restart does. */
export const forgetPreparations = () => downloads.clear()

/** Whether a play was waiting for the file a moment ago. */
export function isFollowed(client: Client, hash: string) {
  const known = downloads.get(nameOf(client, hash))
  return known !== undefined && Date.now() - known.looked <= LIMITS.gapMs
}

/** Whether this play waits for the file, however long ago it looked. */
export const waitsFor = (client: Client, hash: string, { play }: Waiter = {}) =>
  play !== undefined &&
  downloads.get(nameOf(client, hash))?.waits.has(play) === true

/** The file is there: nothing is waited for. */
export const unfollow = (client: Client, hash: string) =>
  void downloads.delete(nameOf(client, hash))

/** Keeps `value` as the latest of `map`, and no more than `most`. */
function keep<A>(map: Map<string, A>, name: string, value: A, most: number) {
  map.delete(name)
  map.set(name, value)
  const oldest = map.keys().next().value
  if (map.size > most && oldest !== undefined) map.delete(oldest)
}

/** A service that counts in whole numbers calls less than this 0. */
const NOTHING = 0.01

/** Whether the download got further: past the highest it was, or once from nothing. */
function moves(
  { best, restarted }: Pick<Wait, 'best' | 'restarted'>,
  { progress }: Reading,
) {
  if (progress === undefined || best === undefined) return false
  const again = !restarted && progress < NOTHING && best >= NOTHING
  return again || progress > best
}

/** What a state says by itself, once nothing came in. */
const SAID: Partial<Record<Reading['state'], Quiet>> = {
  working: 'stage',
  stalled: 'still',
}

/** What the look says of the download. */
function meaning(
  before: Pick<Wait, 'best' | 'restarted'>,
  reading: Reading | undefined,
): Meaning {
  if (!reading) return 'unclear'
  const { state, progress, speed } = reading
  if (state === 'queued') return 'queued'
  if (moves(before, reading)) return 'moves'
  if (speed !== undefined && speed > 0) return 'flows'
  const said = SAID[state]
  if (said) return said
  // The same number is only half of it: the service may count in steps that
  // take minutes. It has to say that nothing comes in, too.
  return progress !== undefined && speed === 0 ? 'still' : 'unclear'
}

const begins = (now: number, best?: number): Wait => ({
  looked: now,
  best,
  told: now,
  run: 0,
  spent: { queued: 0, stage: 0, flows: 0, still: 0 },
  withoutNews: 0,
})

/** Counts the time since the last look that said something, now that this one says
 * `what`. */
function tell(wait: Wait, what: Quiet, now: number) {
  const ms = now - wait.told
  const heard = ms <= LIMITS.gapMs
  if (!heard) wait.withoutNews += ms
  else if (wait.said) {
    wait.spent[wait.said] += ms
    wait.run += ms
  }
  if (wait.said !== what) wait.run = 0
  wait.said = what
  wait.told = now
}

/** The limit of each, and what comes of it once it was so without a break. */
const ENDS: Record<Quiet, { ms: number; verdict: Verdict }> = {
  still: { ms: LIMITS.stoppedMs, verdict: 'stopped' },
  queued: { ms: LIMITS.queuedMs, verdict: 'stopped' },
  stage: { ms: LIMITS.stageMs, verdict: 'unknown' },
  flows: { ms: LIMITS.stageMs, verdict: 'unknown' },
}

/** What a look that says `what` comes to, when nothing came in. A service that goes
 * from one state to another and back proves nothing of a stop: she is asked. */
function verdictOf(wait: Wait, what: Quiet | 'unclear', now: number): Verdict {
  if (what !== 'unclear') {
    const { ms, verdict } = ENDS[what]
    if (wait.run >= ms) return verdict
    if (wait.spent[what] >= ms) return 'unknown'
  }
  const unheard = what === 'unclear' ? now - wait.told : 0
  if (wait.withoutNews + unheard >= LIMITS.withoutNewsMs) return 'unknown'
  return what === 'unclear' ? 'unsure' : 'waiting'
}

/** Whether the download is known not to move: what says nothing of it changes that
 * as little as the same again. */
function stops({ stopped }: Followed, what: Meaning, verdict: Verdict) {
  if (what === 'still') return stopped || verdict === 'stopped' || undefined
  return what === 'unclear' ? stopped : undefined
}

/** The wait that goes on with this look, or a new one. */
function waitOf(
  { waits }: Followed,
  { play = '', again }: Waiter,
  now: number,
) {
  const known = waits.get(play)
  // Without a name, nobody was waiting for so long.
  const over = !play && known && now - known.looked > LIMITS.gapMs
  return known && !again && !over ? known : begins(now)
}

/** Takes one more look at the download, and says what comes of the wait. */
export function follow(
  client: Client,
  hash: string,
  reading: Reading | undefined,
  waiter: Waiter = {},
): Verdict {
  const now = Date.now()
  const name = nameOf(client, hash)
  const known: Followed = downloads.get(name) ?? {
    looked: now,
    waits: new Map(),
  }
  let wait = waitOf(known, waiter, now)
  // One that begins goes by what the others saw.
  const { best = known.best, restarted } = wait
  const what = meaning({ best, restarted }, reading)
  const progress = reading?.progress
  let verdict: Verdict = 'waiting'
  if (what === 'moves') {
    const again =
      best !== undefined && progress !== undefined && progress < best
    wait = begins(now, progress)
    if (again || restarted) wait.restarted = true
    known.best = progress
  } else {
    if (what !== 'unclear') tell(wait, what, now)
    verdict = verdictOf(wait, what, now)
  }
  known.stopped = stops(known, what, verdict)
  // Without a name or an answer of hers, what comes next is asked for again.
  if (verdict === 'unknown' && !(waiter.play && waiter.asks))
    wait = begins(now, wait.best)
  known.looked = wait.looked = now
  // Of another play it may be known already: it still moved for this one.
  wait.best ??= progress
  known.best ??= progress
  keep(known.waits, waiter.play ?? '', wait, MOST_WAITS)
  keep(downloads, name, known, MOST)
  return known.stopped ? 'stopped' : verdict
}
