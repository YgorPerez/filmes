import type {
  AgreedEntry,
  ServiceChange,
  ServiceState,
  ServiceTitle,
} from './connected-service.ts'
import { traktTimestamp } from './Source.ts'

// What goes to Kitsu of each title (#4200), by what her entry there has right before the write. The rules:
//
// - The progress is a count, so it only goes up by the next episode: a later one would mark the ones between as watched.
// - It only goes down by its last episodes. One from the middle stays counted.
// - The end date leaves with the last episode only when the Finder wrote it. An undo puts back the dates that the Finder moved.
// - What she moved there since the Finder last read the entry (`agreed`) is hers, and stays: her count, her score or her status.
//   A count takes the status with it, so it only goes when neither moved.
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

export const STATES = Object.fromEntries(
  Object.entries(KITSU_STATUS).map(([state, status]) => [status, state]),
) as Readonly<Record<KitsuStatus, ServiceState>>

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
  readonly startedAt?: string | null
  readonly finishedAt?: string | null
  readonly progressedAt?: string | null
}

type KitsuDates = Pick<
  KitsuAttributes,
  'startedAt' | 'finishedAt' | 'progressedAt'
>

export interface KitsuPlan {
  readonly leftOut: readonly ServiceChange[]
  /** The whole entry goes. */
  readonly remove?: true
  readonly save?: {
    readonly attributes: KitsuAttributes
    /** Where the entry is after it. Kitsu may move it by itself. */
    readonly status: KitsuStatus
    /** The dates it has to have after it. Kitsu dates any progress or status
     * with now, so what is not so by then goes in a save of its own. */
    readonly dates: KitsuDates
    /** Kitsu finishes it, and any other save would again: the dates go with
     * the status that puts it back. */
    readonly finishes?: true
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

/** What the Finder reads of an entry, to tell what she moved since. */
const agreedIn = (
  entry: KitsuEntry | null,
  anime: KitsuAnime,
  film: boolean,
): AgreedEntry => {
  if (!entry) return NOTHING
  const { until } = seenOf(entry, anime)
  const { status, twenty } = entry
  return {
    seen: film ? Math.min(1, status === 'completed' ? 1 : until) : until,
    rating: twenty === null ? null : tenOf(twenty),
    ...(twenty !== null && twenty % 2 !== 0 && { exact: twenty }),
    state: STATES[status],
  }
}
const NOTHING: AgreedEntry = { seen: 0, rating: null, state: null }

/** A film that she is in the middle of has no state in the Finder. */
const placeOf = ({ state }: AgreedEntry, film: boolean) =>
  film && (state === 'watching' || state === 'paused') ? null : state

const isAt = (at: string | null, other: string | undefined) =>
  at !== null &&
  other !== undefined &&
  Math.floor(Date.parse(at) / 1000) === Math.floor(Date.parse(other) / 1000)

export function planOf(
  changes: readonly ServiceChange[],
  entry: KitsuEntry | null,
  anime: KitsuAnime | null,
): KitsuPlan {
  const film = changes.some(({ title }) => title.kind === 'film')
  const based = changes.find(({ agreed }) => agreed !== undefined)
  // She took it out there.
  if (!entry && based?.agreed) return { leftOut: changes }
  if (!entry && !changes.some(adds)) return { leftOut: [] }
  // One it hides from her, or that is not for the Finder.
  if (!anime || anime.adult || (film && (anime.episodes ?? 1) !== 1))
    return { leftOut: changes }

  const agreed = based && (based.agreed ?? NOTHING)
  const now = agreedIn(entry, anime, film)
  const moved = {
    seen: agreed !== undefined && agreed.seen !== now.seen,
    rating:
      agreed !== undefined &&
      (agreed.rating !== now.rating || agreed.exact !== now.exact),
    state: agreed !== undefined && placeOf(agreed, film) !== placeOf(now, film),
  }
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
      moved.seen ||
      moved.rating ||
      moved.state ||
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
    // Even one that is there by now: she put it there, and no undo of the
    // Finder's takes it out.
    if (moved.seen) {
      leftOut.push(one)
      continue
    }
    if (number <= Math.max(seen.until, progress)) continue
    if (
      number !== progress + 1 ||
      moved.state ||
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
  // The days that the Finder gave the ones that leave.
  const wrote: string[] = []
  if (
    entry &&
    agreed &&
    !moved.seen &&
    !moved.state &&
    !film &&
    !raised &&
    !entry.rewatching &&
    entry.rewatches === 0
  ) {
    const out = new Map(
      changes.flatMap((one) =>
        one.change === 'unwatched' ? [[numberOf(one.title), one] as const] : [],
      ),
    )
    for (; out.has(progress); progress -= 1) {
      const day = out.get(progress)!.wrote
      if (day !== undefined) wrote.push(day)
    }
  }
  const lowered = progress < before
  const until = lowered ? progress : Math.max(seen.until, progress)

  let status: KitsuStatus = entry?.status ?? 'current'
  let twenty = entry?.twenty ?? null
  for (const one of changes) {
    if (
      one.change === 'unwatched' &&
      (moved.seen || numberOf(one.title)! <= until)
    )
      leftOut.push(one)
    else if (one.change === 'rated') {
      if (moved.rating) leftOut.push(one)
      else if (one.exact !== undefined) twenty = one.exact
      else if (twenty === null || tenOf(twenty) !== one.rating)
        twenty = one.rating * 2
    } else if (one.change === 'unrated') {
      if (moved.rating) leftOut.push(one)
      else twenty = null
    }
  }
  const full = anime.episodes !== null && progress >= anime.episodes
  const isUndo = entry !== null && changes.some((one) => one.dates)
  // An undo only gives the episode back: one she dropped or paused stays so,
  // even with all of them.
  const stays = isUndo && (status === 'dropped' || status === 'on_hold')
  if (raised && (film || full) && !stays) status = 'completed'
  else if (raised ? !isUndo : lowered && status === 'completed')
    status = 'current'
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
    if (!fits || moved.state) leftOut.push(one)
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
  const moves = status !== entry?.status
  const counts = raised || lowered
  // The first that goes has the dates from before any other.
  const back = changes.find((one) => one.dates && !leftOut.includes(one))?.dates
  // Any save of a full one that is not finished would finish it.
  const finishes = full && status !== 'completed'
  // An undo of what is as it was, but for a date that the Finder left on it.
  const redates =
    entry !== null &&
    !counts &&
    !moves &&
    !finishes &&
    back !== undefined &&
    ((back.started !== undefined && back.started !== entry.startedAt) ||
      (back.finished !== undefined && back.finished !== entry.finishedAt) ||
      (back.progressed !== undefined && back.progressed !== entry.progressedAt))
  if (entry && !counts && !rated && !moves && !redates) return { leftOut }
  const first = watches.find(({ number }) => number === 1)?.at ?? null
  const ours = (at: string | null | undefined) =>
    wrote.some((day) => isAt(at ?? null, day))
  const ends: KitsuDates = back
    ? {
        ...(back.started !== undefined && { startedAt: back.started }),
        ...(back.finished !== undefined && { finishedAt: back.finished }),
      }
    : {
        ...(raised &&
          first !== null &&
          !entry?.startedAt && { startedAt: instantOf(first) }),
        ...(raised &&
          status === 'completed' &&
          last !== null &&
          !entry?.finishedAt && { finishedAt: instantOf(last) }),
        ...(ours(entry?.finishedAt) && { finishedAt: null }),
      }
  const progressedAt = back
    ? back.progressed === undefined
      ? entry?.progressedAt
      : back.progressed
    : raised
      ? // The end of a finished one has gone with the save.
        last === null || (status === 'completed' && !entry?.finishedAt)
        ? undefined
        : instantOf(last)
      : // It would be the day of the episode before.
        ours(entry?.finishedAt) || ours(entry?.progressedAt)
        ? null
        : entry?.progressedAt
  return {
    leftOut,
    save: {
      status,
      attributes: {
        ...((!entry || counts || moves) && { status }),
        ...((!entry || counts) && { progress }),
        ...(rated && { ratingTwenty: twenty }),
        ...ends,
        ...(redates && { progressedAt }),
      },
      ...(finishes && { finishes }),
      dates: finishes
        ? // It would keep the end that Kitsu gave it.
          { finishedAt: entry?.finishedAt ?? null, ...ends }
        : !(counts || moves)
          ? {}
          : {
              // A status dates the start and the end that it finds empty.
              ...(back &&
                entry && {
                  startedAt: entry.startedAt,
                  finishedAt: entry.finishedAt,
                }),
              ...ends,
              ...(progressedAt !== undefined && { progressedAt }),
            },
    },
  }
}

const isWatch = ({ change }: ServiceChange) => change === 'watched'
