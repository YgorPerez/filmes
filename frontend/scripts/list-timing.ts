// What a command on a long list did, and how the list held while it moved
// (#4440, spec #4418), from what the page had drawn at each frame.
// `e2e/long-lists.e2e.ts` gives the samples;
// `docs/research/2026-12-27-web-long-lists.md` says how to run it.

/** What the page showed when a frame began: what the one before it drew. */
export interface ListSample {
  readonly at: number
  /** How far the page is from its start, and how much is left of it. */
  readonly y: number
  readonly left: number
  /** The titles in sight: the place each has in the list, its id and where
   * its top is on the screen. */
  readonly cards: readonly (readonly [index: number, id: string, top: number])[]
  /** The px of the screen where the list should be and no row is drawn. */
  readonly bare: number
  /** The end of what was read is in sight, and more is to come. */
  readonly waiting: boolean
  /** The titles in sight with no picture yet. */
  readonly blank: readonly string[]
  /** The title in sight with the focus ring. */
  readonly focus: string | null
  /** The name on the open sheet, '' until it has one; null with none open. */
  readonly sheet: string | null
  /** How much of the sheet is on the screen, in px. */
  readonly shown: number
  /** The heading of the page of a title. */
  readonly title: string
}

export interface ListPlace {
  readonly y: number
  readonly card: string
  readonly top: number
}

export type ListWanted =
  /** The page moves this way; `to` is where it stops, when it is known. */
  | { kind: 'scroll'; dir: 1 | -1; to?: number }
  | { kind: 'focus'; card: string }
  | { kind: 'sheet'; name: string }
  /** The sheet leaves, and the list is under it where it was. */
  | ({ kind: 'closed' } & ListPlace)
  | { kind: 'title'; name: string }
  /** The list is back, with `card` where it was. */
  | ({ kind: 'place' } & ListPlace)

/** Less than this is no movement to see. */
const SEEN_PX = 2
/** No frame for this long is a stall: three of the 60 a second are lost. */
const STALL_MS = 50

type Holds = (now: ListSample) => boolean

const isAt =
  ({ y, card, top }: ListPlace): Holds =>
  (now) =>
    Math.abs(now.y - y) <= 1 &&
    now.cards.some(([, id, at]) => id === card && Math.abs(at - top) <= 1)

/** Whether each of `samples` is past the farthest the page had been the
 * other way. */
function turned(
  before: ListSample,
  samples: readonly ListSample[],
  dir: 1 | -1,
) {
  let farthest = before.y * dir
  const found = new Set<ListSample>()
  for (const now of samples) {
    farthest = Math.min(farthest, now.y * dir)
    if (now.y * dir - farthest >= SEEN_PX) found.add(now)
  }
  return found
}

interface Signs {
  readonly answered: Holds
  readonly landed: Holds
}

function scrollSigns(
  { dir, to }: { dir: 1 | -1; to?: number },
  before: ListSample,
  after: readonly ListSample[],
): Signs {
  const moved = turned(before, after, dir)
  const stop = to ?? after.at(-1)?.y ?? 0
  return {
    answered: (now) => moved.has(now),
    landed: (now) => moved.has(now) && Math.abs(now.y - stop) <= 1,
  }
}

/** What says that the command was answered, and that its outcome is in
 * place. */
function signs(
  wanted: ListWanted,
  before: ListSample,
  after: readonly ListSample[],
): Signs {
  const same = (holds: Holds) => ({ answered: holds, landed: holds })
  switch (wanted.kind) {
    case 'scroll':
      return scrollSigns(wanted, before, after)
    case 'focus':
      return same((now) => now.focus === wanted.card)
    case 'sheet':
      return same((now) => now.shown >= SEEN_PX && now.sheet === wanted.name)
    case 'closed':
      return {
        answered: (now) => before.shown - now.shown >= SEEN_PX,
        landed: (now) => now.sheet === null && isAt(wanted)(now),
      }
    case 'title':
      return same((now) => now.title === wanted.name)
    case 'place':
      return same(isAt(wanted))
  }
}

/** When the page answered the command given at `pressed`, and when its
 * outcome was in place to stay; null for what never came. */
export function listAnswer(
  samples: readonly ListSample[],
  pressed: number,
  wanted: ListWanted,
) {
  const before = samples.findLast(({ at }) => at <= pressed) ?? samples[0]!
  const after = samples.filter(({ at }) => at > pressed)
  const { answered, landed } = signs(wanted, before, after)
  const time = (sample: ListSample | undefined) =>
    sample ? sample.at - pressed : null
  return {
    answered: time(after.find(answered)),
    landed: time(after[after.findLastIndex((now) => !landed(now)) + 1]),
  }
}

/** Everything the list did from `from` to its rest: `last` is when the last
 * command of the run was given, and `order` the ids of the whole list. */
export function listMotion(
  samples: readonly ListSample[],
  {
    from,
    last,
    dir,
    order,
  }: {
    from: number
    last: number
    dir: 1 | -1
    order: readonly string[]
  },
) {
  const start = Math.max(
    samples.findLastIndex(({ at }) => at <= from),
    0,
  )
  const seen = samples.slice(start)
  const steps = seen
    .slice(1)
    .map((now, i) => ({ now, was: seen[i]!, took: now.at - seen[i]!.at }))
  const gaps = (of: typeof steps) => ({
    longest: Math.max(0, ...of.map(({ took }) => took)),
    stalls: of.filter(({ took }) => took > STALL_MS).length,
  })
  /** How far the titles went against the list's own way. */
  const against = steps.map(({ now, was }) => {
    const tops = new Map(was.cards.map(([, id, top]) => [id, top]))
    return Math.max(
      0,
      ...now.cards.flatMap(([, id, top]) => {
        const before = tops.get(id)
        return before === undefined ? [] : [(top - before) * dir]
      }),
    )
  })
  const shown = steps.map(({ now }) => now)
  const waits = steps.filter(({ was }) => was.waiting)
  const blank = shown.filter((now) => now.blank.length > 0)
  return {
    distance: Math.abs((seen.at(-1)?.y ?? 0) - (seen[0]?.y ?? 0)),
    frames: steps.length,
    took: (seen.at(-1)?.at ?? from) - from,
    bare: shown.filter((now) => now.bare >= SEEN_PX).length,
    barest: Math.max(0, ...shown.map((now) => now.bare)),
    waited: waits.length,
    waitedMs: waits.reduce((sum, { took }) => sum + took, 0),
    misplaced: shown.filter((now) =>
      now.cards.some(([index, id]) => order[index] !== id),
    ).length,
    jumps: against.filter((by) => by >= SEEN_PX).length,
    jumped: Math.max(0, ...against),
    blank: blank.length,
    blankest: Math.max(0, ...shown.map((now) => now.blank.length)),
    moving: gaps(steps.filter(({ was }) => was.at < last)),
    after: gaps(steps.filter(({ was }) => was.at >= last)),
  }
}

/** Three equal post-GC node counts with no image activity between them.
 * A timeout carries no sample: it must never enter the idle medians. */
export async function listIdle<T extends { nodes: number }>(
  images: () => { pending: number; started: number },
  read: () => Promise<T>,
  pause: (ms: number) => Promise<void>,
  now = () => performance.now(),
) {
  const start = now()
  const limit = 45_000
  let previous: number | undefined
  let consecutive = 0
  let generation = images().started
  while (now() - start < limit) {
    await pause(Math.min(350, limit - (now() - start)))
    const before = images()
    if (before.pending || now() - start >= limit) continue
    const sample = await read()
    const after = images()
    const elapsed = now() - start
    if (after.pending || before.started !== after.started) continue
    consecutive =
      generation === after.started && previous === sample.nodes
        ? consecutive + 1
        : 1
    generation = after.started
    previous = sample.nodes
    if (consecutive === 3 && elapsed < limit)
      return { ...sample, phase: 'idle', elapsed, pending: 0 }
  }
  const { pending } = images()
  return {
    phase: 'timeout',
    elapsed: now() - start,
    pending,
    reason: pending ? 'images pending' : 'nodes not stable',
  }
}
