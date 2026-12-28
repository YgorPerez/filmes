import { dayThere } from '../runtime/EngineError.ts'
import type { Before } from './anilist-before.ts'
import { rawOf, ratingOf, type ScoreFormat } from './anilist-score.ts'
import type { ServiceChange } from './connected-service.ts'

// What one AniList entry becomes with the Finder's changes (#4198), by how it is there at that moment. A change it cannot
// hold is left out and stays the Finder's: an episode with a gap before it, or less progress than she has. Only the
// Finder's own progress goes back, and an entry with her notes, rewatches or own lists is not removed.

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

export function mediaWrite(
  { media, episodes, entry }: Current,
  changes: readonly ServiceChange[],
  known: Before | undefined,
  format: ScoreFormat,
  time: number,
): {
  readonly write: Write | null
  readonly before: Before | null
  readonly leftOut: readonly ServiceChange[]
} {
  const leftOut: ServiceChange[] = []
  // The core proved that nothing else is left of it (`imports/service-entry.ts`).
  const isRemoval = ({ change, title }: ServiceChange) =>
    change === 'unlisted' ||
    (change === 'unwatched' && title.number === undefined)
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
  const note: { -readonly [K in keyof Before]: Before[K] } = {
    ...known,
    time,
  }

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
    const ours = known?.progress
    // She went on since, or it was never the Finder's.
    const floor =
      ours && !isAgain && ours.to === had && progress === had ? ours.from : had
    while (progress > floor && unwatched.has(progress)) progress -= 1
    for (const [number, one] of unwatched)
      if (number <= progress) leftOut.push(one)
    if (progress < had) {
      const back = known?.status
      if (progress === floor && back?.from && back.to === from)
        status = back.from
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
      const ours = known?.progress
      if (film && wanted === 'PLANNING' && ours?.to === had)
        progress = ours.from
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
        known?.raw !== undefined && ratingOf(known.raw, format) === step
          ? known.raw
          : rawOf(rated.rating, format)
  }
  if (
    raw !== undefined &&
    score > 0 &&
    rawOf(ratingOf(score, format)!, format) !== score
  )
    note.raw = Math.round(score)

  if (entry === null && status === null && raw) status = 'CURRENT'
  if (progress > had)
    note.progress = {
      from: known?.progress?.to === had ? known.progress.from : had,
      to: progress,
    }
  if (progress > had && moved && status !== null)
    note.status = {
      from:
        known?.status && known.status.to === from ? known.status.from : from,
      to: status,
    }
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
  const goes = changes.filter((one) => !leftOut.includes(one))
  const isKept =
    note.raw !== known?.raw ||
    note.progress !== known?.progress ||
    note.status !== known?.status
  return {
    write: Object.keys(save).length > 0 ? { media, save, changes: goes } : null,
    before: isKept ? note : null,
    leftOut,
  }
}
