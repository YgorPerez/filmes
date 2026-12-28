import { dayThere } from '../runtime/EngineError.ts'
import type { Before, Removed, TakenEntry } from './anilist-before.ts'
import { rawOf, ratingOf, type ScoreFormat } from './anilist-score.ts'
import type { ServiceChange } from './connected-service.ts'

// What one AniList entry becomes with the Finder's changes (#4198), by how it is there at that moment. A change it cannot
// hold is left out and stays the Finder's: an episode with a gap before it, or one she took out here from the middle, which
// goes on counted there. Progress goes down only by its last episodes, from the number both had agreed on, and in an undo.
// An entry with her notes, rewatches or own lists is not removed, and any other one is written down whole before it is.

/** An entry as the Finder and AniList agreed on it. */
export interface Agreed {
  readonly status: string
  readonly progress: number
  readonly score: number
}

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
    /** The days it has, as `YYYY-MM-DD` when they are whole. */
    readonly started: string | null
    readonly finished: string | null
    /** It has what the Finder does not keep. */
    readonly hers: boolean
    /** She keeps it from others, or off her lists. */
    readonly private: boolean
    readonly hiddenFromStatusLists: boolean
  } | null
  /** The entry as this run knows it, null for none: what is otherwise there by
   * now she has just changed. Undefined when the run has not read her list. */
  readonly agreed: Agreed | null | undefined
}

interface Written {
  readonly write: Write | null
  /** What to know of the entry once the write is sent: until AniList answers,
   * for a write of the Finder's, and only after it, for an undo. */
  readonly before: Before | null
  readonly leftOut: readonly ServiceChange[]
  /** What stays there of changes that are done all the same. */
  readonly stayed?: number
  /** An undo that nobody answered had put her score back already. */
  readonly isScored?: true
}

type FuzzyDay = {
  readonly year: number | null
  readonly month: number | null
  readonly day: number | null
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
    readonly private?: boolean
    readonly hiddenFromStatusLists?: boolean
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

const dayOf = (at: string) => (at.length === 10 ? at : dayThere(at))

const fuzzy = (at: string | null | undefined): FuzzyDay | undefined => {
  if (!at) return undefined
  const [year, month, day] = dayOf(at).split('-').map(Number)
  return { year: year!, month: month!, day: day! }
}

/** A date as `Current` says it, whole or in part; with nothing in it for none. */
const dateOf = (at: string | null): FuzzyDay => {
  const [year, month, day] = (at ?? '').split(/[-/]/).map(Number)
  return { year: year || null, month: month || null, day: day || null }
}

const DATES = ['startedAt', 'completedAt'] as const

/** The dates that a write empties. */
export const emptied = ({ save }: Write) =>
  DATES.filter((name) => save?.[name] && !save[name].year)

/** The write with no date to empty. */
export const undated = (write: Write): Write => {
  const { [emptied(write)[0] ?? 'startedAt']: _one, ...save } = write.save ?? {}
  const rest = { ...write, save }
  return emptied(rest).length > 0 ? undated(rest) : rest
}
const FIELDS = ['raw', 'progress', 'status', 'finished'] as const

/** What the entry has of each thing the Finder may write. */
const valuesOf = (
  entry: Pick<
    NonNullable<Current['entry']>,
    'score' | 'progress' | 'status' | 'finished'
  >,
) => ({
  raw: entry.score,
  progress: entry.progress,
  status: entry.status,
  finished: entry.finished,
})

interface Change<A> {
  readonly from: A
  readonly to: A
  readonly was?: A
}

/** The changes AniList has, with no attempt open. One back where it was is
 * none. */
const settledAt = (
  before: Before,
  at: (name: (typeof FIELDS)[number], change: Change<unknown>) => unknown,
): Before => ({
  ...(before.id !== undefined && { id: before.id }),
  ...(before.started !== undefined && { started: before.started }),
  ...(before.unsure && { unsure: true as const }),
  time: before.time,
  ...Object.fromEntries(
    FIELDS.flatMap((name) => {
      const change = before[name]
      if (!change) return []
      const { was: _was, ...rest } = change
      const to = at(name, change)
      return to === undefined || to === rest.from
        ? []
        : [[name, { ...rest, to }]]
    }),
  ),
})

/** `before` once AniList has answered that the write of the entry `id` is
 * done; null with nothing to put back. */
export const confirmed = (before: Before, id: number): Before | null => {
  const is = { ...settledAt(before, (_, { to }) => to), id }
  return FIELDS.some((name) => is[name]) ? is : null
}

/** `before` once AniList has answered that the entry is out; null with nothing
 * of hers in it. */
export const isOut = ({ id, unsure, removed, time }: Before): Before | null =>
  removed === undefined || id === undefined
    ? null
    : { id, ...(unsure && { unsure }), removed, time }

/** What an undo is about to do to the entry, by its `write`. */
export const taking = (
  { entry }: Current,
  write: Write,
  next: Before | null,
  rest: Pick<TakenEntry, 'left' | 'stayed'> & Pick<TakenEntry, 'nota'>,
): TakenEntry => {
  const { save } = write
  return {
    id: entry?.id ?? null,
    to: save
      ? {
          ...(save.scoreRaw !== undefined && { raw: save.scoreRaw }),
          ...(save.progress !== undefined && { progress: save.progress }),
          ...(save.status !== undefined && { status: save.status }),
        }
      : null,
    over: entry
      ? { raw: entry.score, progress: entry.progress, status: entry.status }
      : {},
    ...rest,
    days: emptied(write).map((name) =>
      name === 'startedAt' ? 'started' : 'finished',
    ),
    rest: next && entry && confirmed(next, entry.id),
  }
}

/** Whether the write of an undo that nobody answered got there, by the entry as
 * it is now: she may have changed a part of it since, but none is still as it
 * was. */
export const hasLanded = (
  { id, to, over }: TakenEntry,
  entry: Current['entry'],
  format: ScoreFormat,
) => {
  if (to === null) return entry?.id !== id
  if (entry === null || (id !== null && entry.id !== id)) return false
  const has = valuesOf(entry)
  const asked = (['raw', 'progress', 'status'] as const).filter(
    (name) => to[name] !== undefined && to[name] !== over[name],
  )
  const isThere = (name: (typeof asked)[number]) =>
    has[name] === to[name] ||
    // AniList may keep a score at a step of her scale.
    (name === 'raw' &&
      ratingOf(entry.score, format) === ratingOf(to.raw!, format))
  return asked.some(isThere) && asked.every((name) => has[name] !== over[name])
}

const isSeenAgain = (entry: Current['entry']) =>
  entry?.status === 'REPEATING' || (entry?.repeat ?? 0) > 0

const isOurs = ({ to, was }: Change<unknown>, value: unknown) =>
  value === to || (was !== undefined && value === was)

/** What is known of this very entry. One the Finder tried to put there, with
 * no answer, is the one there only if it has just what was sent: otherwise she
 * made it. */
export const ofEntry = (
  known: Before | undefined,
  entry: Pick<
    NonNullable<Current['entry']>,
    'id' | 'score' | 'progress' | 'status' | 'started' | 'finished'
  > | null,
) => {
  if (!known || !entry) return undefined
  if (known.id !== undefined) return known.id === entry.id ? known : undefined
  const has = valuesOf(entry)
  return entry.started === (known.started ?? known.removed?.started ?? null) &&
    FIELDS.every((name) => !known[name] || known[name].to === has[name])
    ? known
    : undefined
}

/** What the Finder wrote on the entry and is still there: the rest she has
 * changed since, and it is hers. */
const standing = (known: Before | undefined, entry: Current['entry']) => {
  if (!known || !entry) return {}
  const has = valuesOf(entry)
  const {
    id: _id,
    unsure: _unsure,
    time: _time,
    started: _started,
    removed: _removed,
    ...is
  } = settledAt(known, (name, change) =>
    isOurs(change, has[name]) ? has[name] : undefined,
  )
  return is
}

/** Whether she has changed nothing the Finder wrote there. Her score is apart:
 * another one stays, and holds nothing else back. */
const isUntouched = (known: Before, entry: NonNullable<Current['entry']>) => {
  // Seeing it again since, she counts from the start: that count is hers.
  if (known.progress && isSeenAgain(entry)) return false
  const has = valuesOf(entry)
  // A write gets there whole or not at all: with a part of it, she did that.
  const all = FIELDS.filter((name) => name !== 'raw')
  const open = all.filter((name) => known[name]?.was !== undefined)
  const isAt = (which: 'to' | 'was') =>
    open.every((name) => known[name]![which] === has[name])
  return (
    (isAt('to') || isAt('was')) &&
    all.every((name) => {
      const change = known[name]
      return !change || isOurs(change, has[name])
    })
  )
}

/** Whether an entry the Finder put there has nothing else in it. */
const isAllOurs = (known: Before, entry: NonNullable<Current['entry']>) => {
  const ours = standing(known, entry)
  return (
    ours.status?.from === null &&
    !entry.hers &&
    !entry.private &&
    !entry.hiddenFromStatusLists &&
    !ours.raw?.from &&
    !ours.progress?.from &&
    entry.score === (ours.raw?.to ?? 0) &&
    entry.progress === (ours.progress?.to ?? 0) &&
    entry.finished === (ours.finished?.to ?? null) &&
    entry.started === (known.started ?? null)
  )
}

/** What she has in an entry that is about to go, as it was before the Finder's
 * writes; null when all of it is the Finder's. */
const hersIn = (
  known: Before | undefined,
  entry: NonNullable<Current['entry']>,
): Removed | null => {
  const ours = standing(known, entry)
  return known && isAllOurs(known, entry)
    ? null
    : {
        status: ours.status?.from ?? entry.status,
        raw: ours.raw ? ours.raw.from : entry.score,
        progress: ours.progress ? ours.progress.from : entry.progress,
        started: entry.started === known?.started ? null : entry.started,
        finished: ours.finished ? ours.finished.from : entry.finished,
        private: entry.private,
        hiddenFromStatusLists: entry.hiddenFromStatusLists,
      }
}

/** What the Finder may write, of an entry of hers that it took out and is
 * putting there again: hers is what was in that one. */
const outOf = (removed: Removed): Pick<Before, (typeof FIELDS)[number]> => ({
  raw: { from: removed.raw, to: 0 },
  progress: { from: removed.progress, to: 0 },
  status: { from: removed.status, to: removed.status },
  finished: { from: removed.finished, to: null },
})

const isRemoval = ({ change, title }: ServiceChange) =>
  change === 'unlisted' ||
  (change === 'unwatched' && title.number === undefined)

export function mediaWrite(
  { media, episodes, entry, agreed }: Current,
  changes: readonly ServiceChange[],
  noted: Before | undefined,
  format: ScoreFormat,
  time: number,
): Written {
  const leftOut: ServiceChange[] = []
  const known = ofEntry(noted, entry)
  const isUnsure =
    known?.unsure === true ||
    (entry !== null && !known && noted !== undefined && noted.id === undefined)
  /** Whether she changed it since the Finder read her list. */
  const isNew = (name: keyof Agreed) =>
    entry !== null && agreed?.[name] !== entry[name]
  // She has just taken it out.
  if (entry === null && agreed)
    return {
      write: null,
      before: null,
      leftOut: changes.some(isRemoval) ? [] : changes,
    }
  // The core proved that nothing else is left of it (`imports/service-entry.ts`).
  if (changes.some(isRemoval)) {
    if (entry === null) return { write: null, before: null, leftOut }
    if (entry.hers || isNew('status') || isNew('progress') || isNew('score'))
      return { write: null, before: null, leftOut: changes }
    const removed = hersIn(known, entry)
    return {
      write: { media, remove: entry.id, changes },
      before: removed && {
        ...standing(known, entry),
        id: entry.id,
        ...(known?.started !== undefined && { started: known.started }),
        ...(isUnsure && { unsure: true as const }),
        removed,
        time,
      },
      leftOut,
    }
  }

  const film = changes.some(({ title }) => title.kind === 'film')
  const from = entry?.status ?? null
  // Its progress is of another time than the Finder's.
  const isAgain = isSeenAgain(entry)
  const seenAll = from === 'COMPLETED' || isAgain
  const had = entry?.progress ?? 0
  let progress = had
  let status: string | null = from
  let raw: number | undefined
  /** The list moved with the episodes, not by a state of hers. */
  let moved = false
  let last: string | null = null
  let first: string | null = null
  /** An entry of hers that the Finder took out, and has not put back. */
  const gone = entry === null ? noted?.removed : undefined
  const ours: ReturnType<typeof standing> = gone
    ? outOf(gone)
    : standing(known, entry)

  // Episodes
  const watched = new Map<number, ServiceChange>()
  const unwatched = new Map<number, ServiceChange>()
  for (const one of changes) {
    if (one.change === 'watched') watched.set(one.title.number ?? 1, one)
    if (one.change === 'unwatched') unwatched.set(one.title.number!, one)
  }
  const dayFor = (number: number) => {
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
      last = dayFor([...watched.keys()][0]!)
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
      last = dayFor(progress)
      if (from === null) first = dayFor(1)
    }
  } else if (watched.size > 0)
    for (const [number, one] of watched)
      if (number > Math.max(had, episodes ?? 0)) leftOut.push(one)

  // The state she has just given it stays, and the episodes wait.
  if (status !== from && isNew('status')) {
    for (const [number, one] of watched)
      if (number > had && !leftOut.includes(one)) leftOut.push(one)
    progress = had
    status = from
    moved = false
  }

  if (unwatched.size > 0) {
    // Only the last ones of the count she had when the Finder last looked.
    if (!isAgain && progress === had && !isNew('progress') && !isNew('status'))
      while (unwatched.has(progress)) progress -= 1
    for (const [number, one] of unwatched)
      if (number <= progress) leftOut.push(one)
    if (progress < had) {
      const { status: was } = ours
      if (was?.follows && was.from && progress === ours.progress?.from)
        status = was.from
      else if (from === 'COMPLETED') status = 'CURRENT'
      moved = status !== from
    }
  }

  if (target?.change === 'state') {
    const wanted = STATUS[target.state]
    const isWhole = episodes !== null && progress >= episodes && progress > had
    // She is seeing it again: the Finder knows of the first time only.
    if (isNew('status')) leftOut.push(target)
    else if (from === 'REPEATING') {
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
  if (rated && isNew('score')) leftOut.push(rated)
  else if (rated?.change === 'unrated') raw = score > 0 ? 0 : undefined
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
  const started = gone?.started
    ? dateOf(gone.started)
    : entry === null
      ? fuzzy(first)
      : undefined
  const end = (ends && gone?.finished) || (last && dayOf(last))
  const completed = ends && !entry?.finished && end ? dateOf(end) : undefined
  /** One value over another: hers from before it stays the first. */
  const change = <A>(known: Change<A> | undefined, was: A, to: A) => ({
    from: known ? known.from : was,
    to,
    was,
  })
  const save = {
    ...(status !== null && status !== from && { status }),
    ...(raw !== undefined && { scoreRaw: raw }),
    ...(progress !== had && { progress }),
    ...(started && { startedAt: started }),
    ...(completed && { completedAt: completed }),
  }
  const isSaved = Object.keys(save).length > 0
  // Nobody sees now what she kept to herself.
  const kept = gone && {
    private: gone.private,
    hiddenFromStatusLists: gone.hiddenFromStatusLists,
  }
  return {
    write: isSaved
      ? {
          media,
          save: { ...save, ...kept },
          changes: changes.filter((one) => !leftOut.includes(one)),
        }
      : null,
    before: isSaved
      ? {
          ...(entry && { id: entry.id }),
          ...((isUnsure || (gone && noted?.unsure)) && {
            unsure: true as const,
          }),
          ...ours,
          ...(raw !== undefined && { raw: change(ours.raw, score, raw) }),
          ...(progress !== had && {
            progress: change(ours.progress, had, progress),
          }),
          ...(status !== null &&
            status !== from && {
              status: {
                ...change<string | null>(ours.status, from, status),
                to: status,
                ...(moved && { follows: true as const }),
              },
            }),
          ...(completed &&
            end && {
              finished: {
                from: gone ? gone.finished : null,
                to: end,
                was: null,
              },
            }),
          ...(entry === null &&
            first &&
            !gone?.started && { started: dayOf(first) }),
          ...(gone && { removed: gone }),
          ...(entry !== null &&
            known?.started !== undefined && { started: known.started }),
          time,
        }
      : null,
    leftOut,
  }
}

/** The undo of what the Finder wrote on an entry: what she had before, to the
 * exact score, and only while the entry has just what the Finder put there.
 * Otherwise all of it stays, and is counted as left. Her score is apart from
 * the rest, both ways. */
export function mediaTakeBack(
  current: Current,
  changes: readonly ServiceChange[],
  noted: Before | undefined,
  time: number,
): Written {
  const { media, entry } = current
  if (
    noted?.asked &&
    noted.raw &&
    entry?.id === noted.id &&
    entry?.score === noted.raw.from
  ) {
    const { raw: _raw, asked: _asked, taken: _taken, ...rest } = noted
    const others = changes.filter(
      ({ change }) => change !== 'rated' && change !== 'unrated',
    )
    return {
      ...(others.length > 0
        ? mediaTakeBack(current, others, rest, time)
        : { write: null, before: null, leftOut: [] }),
      isScored: true,
    }
  }
  const known = ofEntry(noted, entry)
  const stays: Written = { write: null, before: null, leftOut: changes }
  const removal = changes.some(isRemoval)
  if (entry === null) {
    // She has taken it out already.
    if (removal) return { ...stays, leftOut: [] }
    return noted?.removed
      ? {
          write: { media, save: wholeOf(noted.removed), changes },
          before: null,
          leftOut: [],
          ...(noted.unsure && { stayed: 1 }),
        }
      : stays
  }
  if (known === undefined) return stays
  const { raw, progress, status, finished } = standing(known, entry)
  if (!isUntouched(known, entry)) {
    const scores = changes.filter(
      ({ change }) => change === 'rated' || change === 'unrated',
    )
    // The score is apart, but for an entry that was not hers.
    if (!raw || scores.length === 0 || known.status?.from === null) return stays
    const { raw: _raw, ...rest } = known
    const leftOut = changes.filter((one) => !scores.includes(one))
    return {
      write: { media, save: { scoreRaw: raw.from }, changes: scores },
      before: { ...rest, time },
      leftOut,
      // A film she has paused is one she has not seen: nobody asks for the rest.
      ...(leftOut.length === 0 && { stayed: 1 }),
    }
  }
  const film = changes.some(({ title }) => title.kind === 'film')
  if (removal && status?.from === null)
    return isAllOurs(known, entry)
      ? {
          write: { media, remove: entry.id, changes },
          before: null,
          leftOut: [],
        }
      : hersBack(media, { raw, progress }, stays, { ...known, time })
  // All of it goes back to what she had, of an entry that was hers before.
  const isWhole = changes.some(({ change }) => change === 'unlisted')
  if (removal && !film && !isWhole) return stays

  const numbers = new Set<number>()
  const states: ServiceChange[] = []
  const scores: ServiceChange[] = []
  for (const one of changes)
    if (one.change === 'watched' || one.change === 'unwatched')
      numbers.add(one.title.number ?? 1)
    else if (one.change === 'rated' || one.change === 'unrated')
      scores.push(one)
    else states.push(one)
  // Nor does a film go back in parts: its watch is its state.
  const isAll = isWhole || (film && (states.length > 0 || numbers.size > 0))
  // Down, only by all of what the Finder counted; up, as far as it goes.
  let count = progress?.to ?? 0
  const step = progress && progress.from < count ? -1 : 1
  while (
    progress &&
    count !== progress.from &&
    (isAll || numbers.has(step > 0 ? count + 1 : count))
  )
    count += step
  const isBack =
    progress !== undefined &&
    (step > 0 ? count > progress.to : count === progress.from)
  const isMoved =
    status !== undefined &&
    status.from !== null &&
    (isAll ||
      states.length > 0 ||
      (isBack && count === progress.from && status.follows === true))
  const isRated = raw !== undefined && (isWhole || scores.length > 0)
  const isEnd = finished !== undefined && (isBack || isMoved)
  // The Finder started it as it put an entry of hers there again.
  const isStart = known.started !== undefined && status?.from !== null
  const leftOut = changes.filter((one) => {
    if (one.change === 'rated' || one.change === 'unrated') return !isRated
    if (one.change === 'unlisted') return !isBack && !isMoved && !isRated
    if (film) return !isBack && !isMoved
    if (one.change === 'watched' || one.change === 'unwatched') {
      const number = one.title.number ?? 1
      return (
        !isBack ||
        number <= Math.min(progress.to, count) ||
        number > Math.max(progress.to, count)
      )
    }
    return !isMoved
  })
  const save = {
    ...(isMoved && { status: status.from! }),
    ...(isRated && { scoreRaw: raw.from }),
    ...(isBack && { progress: count }),
    // By its schema each part of a date may be null, which is how it says one
    // that is not there. That it takes it back is for the hand test (#4225).
    ...(isEnd && { completedAt: dateOf(finished.from) }),
    ...(isStart && (isBack || isMoved) && { startedAt: dateOf(null) }),
  }
  if (Object.keys(save).length === 0) return { ...stays, leftOut }
  const undone = changes.filter((one) => !leftOut.includes(one))
  // Nothing would be left in an entry that the Finder put there.
  if ((!raw || isRated) && (!progress || isBack) && isAllOurs(known, entry))
    return {
      write: { media, remove: entry.id, changes: undone },
      before: null,
      leftOut,
    }
  return {
    // The rest of an entry nobody knows whose it is, or her newer score.
    ...(isWhole &&
      (known.unsure || (known.raw && !raw)) && {
        stayed: 1,
      }),
    write: { media, save, changes: undone },
    before: {
      id: entry.id,
      ...(raw && !isRated && { raw }),
      ...(progress && !isBack && { progress }),
      ...(status && !isMoved && { status }),
      ...(finished && !isEnd && { finished }),
      ...(known.started !== undefined && { started: known.started }),
      time,
    },
    leftOut,
  }
}

/** An entry of hers that the Finder took out, whole. */
const wholeOf = (removed: Removed): NonNullable<Write['save']> => ({
  status: removed.status,
  ...(removed.raw > 0 && { scoreRaw: removed.raw }),
  ...(removed.progress > 0 && { progress: removed.progress }),
  ...(removed.started && { startedAt: dateOf(removed.started) }),
  ...(removed.finished && { completedAt: dateOf(removed.finished) }),
  private: removed.private,
  hiddenFromStatusLists: removed.hiddenFromStatusLists,
})

/** An entry the Finder put there that has something of hers by now: it stays,
 * with what she had given it before the Finder's last word. */
const hersBack = (
  media: number,
  { raw, progress }: Pick<Before, 'raw' | 'progress'>,
  stays: Written,
  known: Before,
): Written => {
  const save = {
    ...(raw?.from && { scoreRaw: raw.from }),
    ...(progress?.from && { progress: progress.from }),
  }
  if (Object.keys(save).length === 0) return stays
  const { raw: _raw, progress: _progress, ...rest } = known
  return {
    ...stays,
    write: { media, save, changes: [] },
    before: {
      ...rest,
      ...(raw && !raw.from && { raw }),
      ...(progress && !progress.from && { progress }),
    },
  }
}
