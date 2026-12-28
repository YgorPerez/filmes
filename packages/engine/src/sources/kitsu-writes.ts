import type {
  ServiceChange,
  ServiceState,
  ServiceTitle,
} from './connected-service.ts'
import { traktTimestamp } from './Source.ts'

// What goes to Kitsu of each title (#4200), by what her entry there has right before the write. The rules:
//
// - The progress is a count, so it only goes up by the next episode: a later one would mark the ones between as watched.
// - It only goes down by its last episodes, and only while it is the number that Kitsu and the Finder agree on (`counted`):
//   anything else there is news of hers. One from the middle stays counted.
// - What does not fit is left out, and is tried again.
// - An entry leaves whole only as the sync says so, and not when it has notes or a rewatch, which the Finder does not show.
// - The score is only touched when it is another Nota: 15 there and 16 are both an 8 here, and hers stays. An undo has the
//   very one it was (`exact`).
// - A status always goes with a progress, or Kitsu would choose one.

export const KITSU_STATUS = {
  planned: 'planned',
  watching: 'current',
  paused: 'on_hold',
  left: 'dropped',
  completed: 'completed',
} as const satisfies Record<ServiceState, string>
export type KitsuStatus = (typeof KITSU_STATUS)[ServiceState]

/** Kitsu's 2 to 20 as one of the Finder's ten steps. */
export const tenOf = (twenty: number) => Math.round(twenty / 2)

export interface KitsuAnime {
  readonly adult: boolean
  /** Null while nobody knows how many it will have. */
  readonly episodes: number | null
}

export interface KitsuEntry {
  readonly id: string
  readonly anime: string
  readonly status: KitsuStatus
  readonly progress: number
  readonly twenty: number | null
  readonly rewatching: boolean
  readonly rewatches: number
  /** She wrote something on it, which only Kitsu has. */
  readonly hasNotes: boolean
  readonly startedAt: string | null
  readonly finishedAt: string | null
  readonly progressedAt: string | null
}

/** Which episodes she has seen: in a rewatch the progress is of that one, and
 * she has seen them all. */
export const seenOf = (
  { progress, rewatching, rewatches }: KitsuEntry,
  { episodes }: KitsuAnime,
) =>
  rewatching || rewatches > 0
    ? { until: Math.max(progress, episodes ?? 0), sure: episodes !== null }
    : { until: progress, sure: true }

/** The attributes of a save, in Kitsu's words. */
export interface KitsuAttributes {
  readonly status?: KitsuStatus
  readonly progress?: number
  readonly ratingTwenty?: number | null
  readonly startedAt?: string
  readonly finishedAt?: string
  readonly progressedAt?: string
}

export interface KitsuPlan {
  readonly leftOut: readonly ServiceChange[]
  /** The whole entry goes. */
  readonly remove?: true
  readonly save?: {
    readonly attributes: KitsuAttributes
    /** Where the entry is after it. Kitsu may move it by itself. */
    readonly status: KitsuStatus
    /** Kitsu dates any progress or status with now. What it was, or when she
     * saw the episode, goes after that. */
    readonly progressedAt: string | null
  }
}

const instantOf = (at: string) => (at.length === 10 ? traktTimestamp(at) : at)

/** The episode of a watch; null for one that Kitsu has no place for. */
const numberOf = ({ kind, season, number }: ServiceTitle) =>
  kind === 'film'
    ? 1
    : kind === 'episode' && number !== undefined && (season ?? 1) === 1
      ? number
      : null

/** Whether Kitsu has any place for the change. */
export const isKitsu = ({ change, title }: ServiceChange) =>
  /^[1-9]\d*$/.test(title.ids.kitsu ?? '') &&
  (change === 'watched' || change === 'unwatched'
    ? numberOf(title) !== null
    : title.kind !== 'episode')

/** Whether it may put an entry there. */
export const adds = ({ change }: ServiceChange) =>
  change === 'watched' || change === 'rated' || change === 'state'

export function planOf(
  changes: readonly ServiceChange[],
  entry: KitsuEntry | null,
  anime: KitsuAnime | null,
): KitsuPlan {
  const film = changes.some(({ title }) => title.kind === 'film')
  if (!entry && !changes.some(adds)) return { leftOut: [] }
  // One it hides from her, or that is not for the Finder.
  if (!anime || anime.adult || (film && (anime.episodes ?? 1) !== 1))
    return { leftOut: changes }

  const seen = entry ? seenOf(entry, anime) : { until: 0, sure: true }
  const wholeGoes =
    changes.some(
      ({ change }) => change === 'unlisted' || (film && change === 'unwatched'),
    ) && !changes.some(adds)
  if (entry && wholeGoes) {
    const gone = new Set(
      changes.flatMap((one) =>
        one.change === 'unwatched' ? [numberOf(one.title)] : [],
      ),
    )
    const more =
      entry.rewatching ||
      entry.rewatches > 0 ||
      entry.hasNotes ||
      // What she watched there since is not meant to leave.
      (!film &&
        Array.from({ length: entry.progress }, (_, i) => i + 1).some(
          (number) => !gone.has(number),
        ))
    return more ? { leftOut: changes } : { leftOut: [], remove: true }
  }

  const leftOut: ServiceChange[] = []
  const watches = changes
    .flatMap((one) =>
      one.change === 'watched'
        ? [{ one, number: numberOf(one.title)!, at: one.at }]
        : [],
    )
    .toSorted((a, b) => a.number - b.number)
  const before = entry?.progress ?? 0
  let progress = before
  let last: string | null = null
  for (const { one, number, at } of watches) {
    if (number <= Math.max(seen.until, progress)) continue
    if (
      number !== progress + 1 ||
      entry?.rewatching ||
      (anime.episodes !== null && number > anime.episodes)
    ) {
      leftOut.push(one)
      continue
    }
    progress = number
    last = at
  }
  const raised = progress > before
  // Never in a save that raises it: the count would not say which one left.
  if (entry && !film && !raised && !entry.rewatching && entry.rewatches === 0) {
    const out = new Set(
      changes.flatMap((one) =>
        one.change === 'unwatched' && one.counted === before
          ? [numberOf(one.title)]
          : [],
      ),
    )
    while (out.has(progress)) progress -= 1
  }
  const lowered = progress < before
  const until = lowered ? progress : Math.max(seen.until, progress)

  let status: KitsuStatus = entry?.status ?? 'current'
  let twenty = entry?.twenty ?? null
  for (const one of changes) {
    if (one.change === 'unwatched' && numberOf(one.title)! <= until)
      leftOut.push(one)
    else if (one.change === 'rated') {
      if (one.exact !== undefined) twenty = one.exact
      else if (twenty === null || tenOf(twenty) !== one.rating)
        twenty = one.rating * 2
    } else if (one.change === 'unrated') twenty = null
  }
  const full = anime.episodes !== null && progress >= anime.episodes
  if (raised && (film || full)) status = 'completed'
  else if (raised || (lowered && status === 'completed')) status = 'current'
  for (const one of changes) {
    if (one.change === 'unlisted') leftOut.push(one)
    if (one.change !== 'state') continue
    const watched = until > 0
    const fits =
      one.state === 'planned'
        ? !watched
        : one.state === 'completed'
          ? status === 'completed' || (full && !entry?.rewatching)
          : !film || (one.state === 'left' && !watched)
    if (!fits) leftOut.push(one)
    // It has seen all of it by now, and that is where Kitsu puts it.
    else if (one.state !== 'watching' || !(raised && full))
      status = KITSU_STATUS[one.state]
  }

  const placed = watches.length > leftOut.filter(isWatch).length
  const rated = twenty !== (entry?.twenty ?? null)
  const listed = changes.some(
    (one) => one.change === 'state' && !leftOut.includes(one),
  )
  if (!entry && !placed && !rated && !listed) return { leftOut }
  const moved = status !== entry?.status
  const counts = raised || lowered
  if (entry && !counts && !rated && !moved) return { leftOut }
  const first = watches.find(({ number }) => number === 1)?.at ?? null
  return {
    leftOut,
    save: {
      status,
      attributes: {
        ...((!entry || counts || moved) && { status }),
        ...((!entry || counts) && { progress }),
        ...(rated && { ratingTwenty: twenty }),
        ...(raised &&
          first !== null &&
          !entry?.startedAt && { startedAt: instantOf(first) }),
        ...(raised &&
          status === 'completed' &&
          last !== null &&
          !entry?.finishedAt && { finishedAt: instantOf(last) }),
      },
      // Any save of a full one that is not finished would finish it.
      progressedAt:
        full && status !== 'completed'
          ? null
          : raised
            ? // The end of a finished one has gone with the save.
              last === null || (status === 'completed' && !entry?.finishedAt)
              ? null
              : instantOf(last)
            : entry && (lowered || moved)
              ? entry.progressedAt
              : null,
    },
  }
}

const isWatch = ({ change }: ServiceChange) => change === 'watched'
