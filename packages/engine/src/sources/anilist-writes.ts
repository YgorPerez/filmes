import { dayThere } from '../runtime/EngineError.ts'
import type { Before } from './anilist-before.ts'
import { rawOf, ratingOf, type ScoreFormat } from './anilist-score.ts'
import type { ServiceChange } from './connected-service.ts'

// What one AniList entry becomes with the Finder's changes (#4198), by how it is there at that moment. A change it cannot
// hold is left out and stays the Finder's: an episode with a gap before it, or one she took out here from the middle, which
// goes on counted there. Progress goes down only by its last episodes, from the number both had agreed on, and in an undo.
// An entry with her notes, rewatches or own lists is not removed.

export interface Current {
  readonly media: number
  readonly episodes: number | null
  readonly entry: {
    readonly id: number
    readonly status: string
    readonly score: number
    readonly progress: number
    /** How many times she saw it again. */
    readonly repeat: number
    readonly finished: string | null
    /** It has what the Finder does not keep. */
    readonly hers: boolean
  } | null
  /** How far she was when this run first read her list; null when it did not
   * see the entry. */
  readonly agreed: number | null
}

interface Written {
  readonly write: Write | null
  readonly before: Before | null
  readonly leftOut: readonly ServiceChange[]
}

type FuzzyDay = {
  readonly year: number
  readonly month: number
  readonly day: number
}

export interface Write {
  readonly media: number
  /** The entry that goes, by its own number. */
  readonly remove?: number
  readonly save?: {
    readonly status?: string
    readonly scoreRaw?: number
    readonly progress?: number
    readonly startedAt?: FuzzyDay
    readonly completedAt?: FuzzyDay
  }
  readonly changes: readonly ServiceChange[]
}

const STATUS = {
  planned: 'PLANNING',
  watching: 'CURRENT',
  paused: 'PAUSED',
  left: 'DROPPED',
  completed: 'COMPLETED',
} as const

const fuzzy = (at: string | null | undefined): FuzzyDay | undefined => {
  if (!at) return undefined
  const [year, month, day] = (at.length === 10 ? at : dayThere(at))
    .split('-')
    .map(Number)
  return { year: year!, month: month!, day: day! }
}

/** The change from one value to another, over the one before it, if that is
 * where it stands. */
const onto = <A>(
  known: { readonly from: A; readonly to: unknown } | undefined,
  from: A,
) => (known?.to === from ? known.from : from)

/** What the Finder wrote on the entry and is still there: the rest she has
 * changed since, and it is hers. */
const standing = (known: Before | undefined, entry: Current['entry']) => ({
  ...(known?.raw?.to === entry?.score && known?.raw && { raw: known.raw }),
  ...(known?.progress?.to === entry?.progress &&
    known?.progress && { progress: known.progress }),
  ...(known?.status?.to === entry?.status &&
    known?.status && { status: known.status }),
})

const isRemoval = ({ change, title }: ServiceChange) =>
  change === 'unlisted' ||
  (change === 'unwatched' && title.number === undefined)

export function mediaWrite(
  { media, episodes, entry, agreed }: Current,
  changes: readonly ServiceChange[],
  known: Before | undefined,
  format: ScoreFormat,
  time: number,
): Written {
  const leftOut: ServiceChange[] = []
  // The core proved that nothing else is left of it (`imports/service-entry.ts`).
  if (changes.some(isRemoval)) {
    if (entry === null) return { write: null, before: null, leftOut }
    return entry.hers
      ? { write: null, before: null, leftOut: changes }
      : {
          write: { media, remove: entry.id, changes },
          before: null,
          leftOut,
        }
  }

  const film = changes.some(({ title }) => title.kind === 'film')
  const from = entry?.status ?? null
  // Its progress is of another time than the Finder's.
  const isAgain = from === 'REPEATING' || (entry?.repeat ?? 0) > 0
  const seenAll = from === 'COMPLETED' || isAgain
  const had = entry?.progress ?? 0
  let progress = had
  let status: string | null = from
  let raw: number | undefined
  /** The list moved with the episodes, not by a state of hers. */
  let moved = false
  let last: string | null = null
  let first: string | null = null
  const ours = standing(known, entry)

  // Episodes
  const watched = new Map<number, ServiceChange>()
  const unwatched = new Map<number, ServiceChange>()
  for (const one of changes) {
    if (one.change === 'watched') watched.set(one.title.number ?? 1, one)
    if (one.change === 'unwatched') unwatched.set(one.title.number!, one)
  }
  const dateOf = (number: number) => {
    const one = watched.get(number)
    return one && 'at' in one ? one.at : null
  }
  const target = changes.findLast((one) => one.change === 'state')
  if (film && watched.size > 0) {
    // A film here may be a series of parts there.
    if (!seenAll && episodes !== null && episodes > 1)
      leftOut.push(...watched.values())
    else if (!seenAll) {
      progress = Math.max(had, 1)
      status = 'COMPLETED'
      last = dateOf([...watched.keys()][0]!)
      moved = target === undefined
    }
  } else if (watched.size > 0 && !seenAll) {
    while (watched.has(progress + 1) && progress < (episodes ?? Infinity))
      progress += 1
    for (const [number, one] of watched)
      if (number > progress) leftOut.push(one)
    if (progress > had) {
      const isWhole = episodes !== null && progress >= episodes
      status = isWhole ? 'COMPLETED' : 'CURRENT'
      moved = status !== from
      last = dateOf(progress)
      if (from === null) first = dateOf(1)
    }
  } else if (watched.size > 0)
    for (const [number, one] of watched)
      if (number > Math.max(had, episodes ?? 0)) leftOut.push(one)

  if (unwatched.size > 0) {
    // Only the last ones of the count she had when the Finder last looked.
    if (!isAgain && progress === had && agreed === had)
      while (unwatched.has(progress)) progress -= 1
    for (const [number, one] of unwatched)
      if (number <= progress) leftOut.push(one)
    if (progress < had) {
      const { status: moved } = ours
      if (moved?.follows && moved.from && progress === ours.progress?.from)
        status = moved.from
      else if (from === 'COMPLETED') status = 'CURRENT'
    }
  }

  if (target?.change === 'state') {
    const wanted = STATUS[target.state]
    const isWhole = episodes !== null && progress >= episodes && progress > had
    // She is seeing it again: the Finder knows of the first time only.
    if (from === 'REPEATING') {
      if (wanted !== 'CURRENT' && wanted !== 'COMPLETED') leftOut.push(target)
    } else if (
      (wanted === 'PLANNING' && !film && progress > 0) ||
      (wanted === 'COMPLETED' && !film && progress < (episodes ?? Infinity))
    )
      leftOut.push(target)
    else {
      // An episode that ends it ends it, whatever it was before.
      status = isWhole && wanted === 'CURRENT' ? 'COMPLETED' : wanted
      moved = false
      if (film && wanted === 'PLANNING' && ours.progress)
        progress = ours.progress.from
    }
  }

  // Her Nota
  const score = entry?.score ?? 0
  const rated = changes.findLast(
    ({ change }) => change === 'rated' || change === 'unrated',
  )
  if (rated?.change === 'unrated') raw = score > 0 ? 0 : undefined
  else if (rated?.change === 'rated') {
    const step = ratingOf(rawOf(rated.rating, format), format)
    if (ratingOf(score, format) !== step)
      raw =
        // Hers, from before the Finder's, says the same and says it finer.
        ours.raw && ratingOf(ours.raw.from, format) === step
          ? ours.raw.from
          : rawOf(rated.rating, format)
  }
  if (entry === null && status === null && raw) status = 'CURRENT'
  const ends = status === 'COMPLETED' && from !== 'COMPLETED'
  const started = entry === null ? fuzzy(first) : undefined
  const completed = ends && !entry?.finished ? fuzzy(last) : undefined
  const save = {
    ...(status !== null && status !== from && { status }),
    ...(raw !== undefined && { scoreRaw: raw }),
    ...(progress !== had && { progress }),
    ...(started && { startedAt: started }),
    ...(completed && { completedAt: completed }),
  }
  const isSaved = Object.keys(save).length > 0
  return {
    write: isSaved
      ? {
          media,
          save,
          changes: changes.filter((one) => !leftOut.includes(one)),
        }
      : null,
    before: isSaved
      ? {
          ...ours,
          ...(raw !== undefined && {
            raw: { from: onto(ours.raw, Math.round(score)), to: raw },
          }),
          ...(progress !== had && {
            progress: { from: onto(ours.progress, had), to: progress },
          }),
          ...(status !== null &&
            status !== from && {
              status: {
                from: onto(ours.status, from),
                to: status,
                ...(moved && { follows: true as const }),
              },
            }),
          time,
        }
      : null,
    leftOut,
  }
}

/** The undo of what the Finder wrote on an entry: what she had before, to the
 * exact score, and only while the entry has just what the Finder put there.
 * Otherwise all of it stays, and is counted as left. */
export function mediaTakeBack(
  { media, entry }: Current,
  changes: readonly ServiceChange[],
  known: Before | undefined,
  time: number,
): Written {
  const stays: Written = { write: null, before: null, leftOut: changes }
  const removal = changes.some(isRemoval)
  // She has taken it out already.
  if (entry === null) return removal ? { ...stays, leftOut: [] } : stays
  if (known === undefined) return stays
  const { raw, progress, status } = standing(known, entry)
  if (
    raw !== known.raw ||
    progress !== known.progress ||
    status !== known.status
  )
    return stays
  if (removal)
    return entry.hers || !status || status.from !== null
      ? stays
      : {
          write: { media, remove: entry.id, changes },
          before: null,
          leftOut: [],
        }

  const leftOut: ServiceChange[] = []
  const film = changes.some(({ title }) => title.kind === 'film')
  const numbers = new Set<number>()
  const states: ServiceChange[] = []
  const scores: ServiceChange[] = []
  for (const one of changes)
    if (one.change === 'watched' || one.change === 'unwatched')
      numbers.add(one.title.number ?? 1)
    else if (one.change === 'state') states.push(one)
    else scores.push(one)
  const [low, high] = progress
    ? [
        Math.min(progress.from, progress.to),
        Math.max(progress.from, progress.to),
      ]
    : [0, 0]
  const isBack =
    progress !== undefined &&
    (film
      ? states.length > 0
      : Array.from({ length: high - low }, (_, i) => low + 1 + i).every(
          (number) => numbers.has(number),
        ))
  for (const one of changes)
    if (one.change === 'watched' || one.change === 'unwatched') {
      const number = one.title.number ?? 1
      if (!isBack || number <= low || number > high) leftOut.push(one)
    }
  const isMoved =
    status !== undefined &&
    status.from !== null &&
    (states.length > 0 || (isBack && status.follows === true))
  if (!isMoved) leftOut.push(...states)
  const isRated = raw !== undefined && scores.length > 0
  if (!isRated) leftOut.push(...scores)
  const save = {
    ...(isMoved && { status: status.from! }),
    ...(isRated && { scoreRaw: raw.from }),
    ...(isBack && { progress: progress.from }),
  }
  if (Object.keys(save).length === 0) return { ...stays, leftOut }
  return {
    write: {
      media,
      save,
      changes: changes.filter((one) => !leftOut.includes(one)),
    },
    before: {
      ...(raw && !isRated && { raw }),
      ...(progress && !isBack && { progress }),
      ...(status && !isMoved && { status }),
      time,
    },
    leftOut,
  }
}
