// What a command of a flow did (#4443, #4446, #4449 and #4452, spec #4418),
// from what the page had drawn at each frame. `e2e/flow-baselines.e2e.ts`
// gives the samples and says what each command asks for;
// `docs/research/2026-12-28-web-flow-baselines.md` says how to run it.

/** At least 95% of the commands, within this. */
const ANSWER_MS = 100

/** What the page showed when a frame began: what the one before it drew. */
export type FlowSample<Look> = Look & { readonly at: number }

export interface FlowWanted<Look> {
  /** The first sign on the screen that the command was heard. */
  readonly taken: (now: Look) => boolean
  /** The whole outcome is in place. */
  readonly landed: (now: Look) => boolean
  /** What must never show on the way: another title, a former profile. */
  readonly never?: (now: Look) => boolean
}

/** When the page took the command given at `pressed` and when its outcome was
 * there to stay; null for what never came. `unseen`: the last look with no
 * sign of it. `gap`: the longest without a frame until the outcome.
 * `already`: the sign was there before the command, which proves nothing. */
export function flowAnswer<Look>(
  samples: readonly FlowSample<Look>[],
  pressed: number,
  { taken, landed, never = () => false }: FlowWanted<Look>,
) {
  const before = samples.findLast(({ at }) => at <= pressed)
  const after = samples.filter(({ at }) => at > pressed)
  const time = (sample: FlowSample<Look> | undefined) =>
    sample ? sample.at - pressed : null
  const first = after.findIndex(taken)
  const inPlace = time(after[after.findLastIndex((now) => !landed(now)) + 1])
  const until = after.filter(
    ({ at }) => at - pressed <= (inPlace ?? Number.POSITIVE_INFINITY),
  )
  return {
    taken: time(after[first]),
    unseen: time(first < 0 ? after.at(-1) : after[first - 1]) ?? 0,
    landed: inPlace,
    gap: Math.max(
      0,
      ...until.map(({ at }, i) => at - (until[i - 1]?.at ?? pressed)),
    ),
    strayed: after.filter(never).length,
    already: before !== undefined && taken(before),
  }
}

/** Whether the answer was drawn between two looks on either side of the goal:
 * it counts as late, and may not be. */
export const isAmbiguous = ({
  taken,
  unseen,
}: {
  readonly taken: number | null
  readonly unseen: number
}) => taken !== null && taken > ANSWER_MS && unseen < ANSWER_MS

/** The looks `known` with those that came after them: the `news` of the page
 * and the ones `told` one by one, which a page she left may have kept to
 * itself. Each once, in order, and none from before the first. */
export function joinLooks<Look>(
  known: readonly FlowSample<Look>[],
  news: readonly FlowSample<Look>[],
  told: readonly FlowSample<Look>[],
) {
  const from = (known[0] ?? news[0])?.at ?? 0
  const each = new Map(
    [...known, ...news, ...told]
      .filter(({ at }) => at >= from)
      .map((one) => [one.at, one]),
  )
  return [...each.values()].sort((a, b) => a.at - b.at)
}

/** The stretches in which something moved, each from the last frame before
 * it to the last one that changed. */
export function movedOf(
  samples: readonly FlowSample<{ readonly moving: string }>[],
) {
  const moved: [from: number, to: number][] = []
  for (const [i, { at, moving }] of samples.entries()) {
    const last = samples[i - 1]
    if (!last || last.moving === moving) continue
    const span = moved.at(-1)
    if (span?.[1] === last.at) span[1] = at
    else moved.push([last.at, at])
  }
  return moved
}

/** Only the frames from the first visible change through the endpoint.
 * Equal adjacent opacities during a stall still count. A jump straight to
 * the endpoint has no observable motion interval. */
export function profileMenuMotion(
  samples: readonly FlowSample<{ opacity: number }>[],
  pressed: number,
  direction: 'open' | 'close',
) {
  const end = direction === 'open' ? 1 : 0
  const after = samples.filter(({ at }) => at > pressed)
  const first = after.findIndex(({ opacity }) => opacity !== 1 - end)
  const last = after.findLastIndex(({ opacity }) => opacity !== end) + 1
  const motion = first < 0 ? [] : after.slice(first, last + 1)
  return {
    first: first < 0 ? null : after[first]!.at - pressed,
    complete: after[last] ? after[last].at - pressed : null,
    gaps: motion.slice(1).map(({ at }, i) => at - motion[i]!.at),
  }
}

export interface ClickTiming {
  at: number
  capture: number
  processingStart: number | null
  processingEnd: number | null
}

export interface TapTiming {
  click: ClickTiming | null
  tap: number | null
  upCapture: number | null
  width: number
  scale: number | null
  longTasks: [start: number, end: number][] | null
}

/** Tap counts touch downs in this document. Width and scale describe the
 * viewport before the tap. Up delay ends at pointerup capture. Other event
 * times are milliseconds from pointerdown unless named as intervals.
 * Taken is the existing frame sample, not a physical presentation time. */
export function touchPhases(
  heard: readonly { type: string; at: number }[],
  probe: TapTiming | null,
  taken: number | null,
) {
  const timing = probe?.click
  const down = heard.find(({ type }) => type === 'pointerdown')?.at
  const up = heard.find(({ type }) => type === 'pointerup')?.at
  const offset = (at?: number | null) =>
    down === undefined || at === null || at === undefined ? null : at - down
  const untilSign = (from: number | null) =>
    taken === null || from === null ? null : taken - from
  const click = offset(timing?.at)
  const processingEnd = offset(timing?.processingEnd)
  return {
    tap: probe?.tap ?? null,
    width: probe?.width ?? null,
    scale: probe?.scale ?? null,
    upDelay:
      up === undefined || !probe || probe.upCapture === null
        ? null
        : probe.upCapture - up,
    longTaskOverlap: overlap(probe?.longTasks, up, timing?.processingStart),
    hold: offset(up),
    upToClick: up === undefined || !timing ? null : timing.at - up,
    click,
    capture: offset(timing?.capture),
    processingStart: offset(timing?.processingStart),
    processingEnd,
    endToTaken: untilSign(processingEnd),
    clickToTaken: untilSign(click),
  }
}

// Main-thread long tasks are disjoint. Count only the part between the
// release timestamp and click dispatch, even if a task spans either bound.
function overlap(
  tasks: TapTiming['longTasks'] | undefined,
  up: number | undefined,
  start: number | null | undefined,
) {
  if (!tasks || up === undefined || start === null || start === undefined)
    return null
  if (start < up) return null
  return tasks.reduce(
    (sum, [a, b]) => sum + Math.max(0, Math.min(b, start) - Math.max(a, up)),
    0,
  )
}

export type TouchArm =
  | 'first-touch'
  | 'second-touch'
  | 'touch-auto'
  | 'touch-manipulation'

export function firstTouchPair(turn: number, policy = false): TouchArm[] {
  if (policy)
    return turn % 2 === 0
      ? ['touch-auto', 'touch-manipulation']
      : ['touch-manipulation', 'touch-auto']
  return turn % 2 === 0
    ? ['first-touch', 'second-touch']
    : ['second-touch', 'first-touch']
}
