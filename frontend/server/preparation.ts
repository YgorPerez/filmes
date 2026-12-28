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
  /** Nothing that can be told of it. */
  unknownMs: 2 * 60_000,
  /** At a stage that the service names and gives no numbers of, as when it unpacks
   * an NZB. That is no stop either: then she is asked. */
  stageMs: 10 * 60_000,
  /** Without a look for this long nobody was waiting, and the times start
   * again: two looks far apart say nothing of what went on between them. */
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

type Followed = {
  looked: number
  progress?: number
  /** Since when each has been so, without a break. */
  queued?: number
  stage?: number
  still?: number
  unclear?: number
  stopped?: true
}

const downloads = new Map<string, Followed>()
const MOST = 1024

/** The account that downloads. */
type Client = { readonly account: string }

const nameOf = ({ account }: Client, hash: string) =>
  `${account}:${hash.toLowerCase()}`

/** Forgets every download: for tests, as a restart does. */
export const forgetPreparations = () => downloads.clear()

/** Whether a play was waiting for the file a moment ago. */
export function isFollowed(client: Client, hash: string) {
  const known = downloads.get(nameOf(client, hash))
  return known !== undefined && Date.now() - known.looked <= LIMITS.gapMs
}

/** The file is there: nothing is waited for. */
export const unfollow = (client: Client, hash: string) =>
  void downloads.delete(nameOf(client, hash))

type Meaning = 'moves' | 'still' | 'queued' | 'stage' | 'unclear'

/** Whether something came in since the look before. */
function moves(
  { progress: before }: Followed,
  { progress, speed = 0 }: Reading,
) {
  const known = progress !== undefined && before !== undefined
  return speed > 0 || (known && progress !== before)
}

/** What a state says by itself, once nothing came in. */
const SAID: Partial<Record<Reading['state'], Meaning>> = {
  working: 'stage',
  stalled: 'still',
}

/** What the look says of the download. */
function meaning(before: Followed, reading: Reading | undefined): Meaning {
  if (!reading) return 'unclear'
  const { state, progress, speed } = reading
  if (state === 'queued') return 'queued'
  if (moves(before, reading)) return 'moves'
  const said = SAID[state]
  if (said) return said
  // The same number is only half of it: the service may count in steps that
  // take minutes. It has to say that nothing comes in, too.
  return progress !== undefined && speed === 0 ? 'still' : 'unclear'
}

/** Since when it is `is`: from now, if it was not before. */
const since = (is: boolean, before: number | undefined) =>
  is ? (before ?? Date.now()) : undefined

/** What is known after a look that means `what`. */
function after(
  known: Followed,
  what: Meaning,
  reading: Reading | undefined,
): Followed {
  const now = Date.now()
  const watched = now - known.looked <= LIMITS.gapMs
  const { queued, stage, still, unclear }: Partial<Followed> = watched
    ? known
    : {}
  // A look that says nothing neither starts nor ends the time of a stop.
  const says = what !== 'unclear'
  return {
    looked: now,
    progress: reading?.progress ?? known.progress,
    queued: since(what === 'queued', queued),
    stage: since(what === 'stage', stage),
    still: says ? since(what === 'still', still) : still,
    unclear: since(!says, unclear),
    stopped: what === 'still' || !says ? known.stopped : undefined,
  }
}

const past = (began: number | undefined, limit: number) =>
  began !== undefined && Date.now() - began >= limit

/** Takes one more look at the download, and says what comes of the wait. */
export function follow(
  client: Client,
  hash: string,
  reading: Reading | undefined,
): Verdict {
  const name = nameOf(client, hash)
  const before = downloads.get(name) ?? { looked: Date.now() }
  const what = meaning(before, reading)
  const known = after(before, what, reading)
  if (what === 'still' && past(known.still, LIMITS.stoppedMs))
    known.stopped = true
  if (downloads.size >= MOST && !downloads.has(name))
    downloads.delete(downloads.keys().next().value!)
  downloads.set(name, known)
  if (known.stopped || past(known.queued, LIMITS.queuedMs)) return 'stopped'
  if (
    !past(known.unclear, LIMITS.unknownMs) &&
    !past(known.stage, LIMITS.stageMs)
  )
    return what === 'unclear' ? 'unsure' : 'waiting'
  // Asked for again, it has all of the time again.
  downloads.set(name, { looked: known.looked, progress: known.progress })
  return 'unknown'
}
