import type {
  PanelFact,
  PanelRow,
  PanelSection,
  PanelSlider,
  PanelStepper,
} from '@filmes/finder/remote-panels'

// The panels of the TV's player in its remote (#3765): what the remote asks
// and what the TV answers. The names and the lists are theirs; the server
// checks the shape and the size, and only the known fields go through. A row
// says what is watched: nothing here may log a frame or put one in an error.

type Frame = Record<string, unknown>
type Shape<T> = (value: unknown) => T | undefined

/** What any frame may take, and what a TV's panel may: every source of a
 * title, each as its card. */
const FRAME_LIMIT = 2048
const PANEL_LIMIT = 64_000
/** Whether the frame is longer than its kind may be. */
export const tooLong = (length: number, fromTv: boolean, type?: unknown) =>
  length > (fromTv && type === 'panel' ? PANEL_LIMIT : FRAME_LIMIT)

const SECTIONS = 20
/** A season of a soap opera has hundreds of episodes. */
const ROWS = 1000

const text =
  (most: number): Shape<string> =>
  (value) =>
    typeof value === 'string' ? value.slice(0, most) : undefined
const words = text(300)
const short = text(60)
/** A synopsis is one line. */
const long = text(4000)
const whole: Shape<number> = (value) =>
  Number.isSafeInteger(value) ? Number(value) : undefined
const count: Shape<number> = (value) =>
  Number(whole(value) ?? -1) >= 0 ? Number(value) : undefined
/** Said only when it holds. */
const yes: Shape<true> = (value) => value === true || undefined
const named: Shape<string> = (value) =>
  typeof value === 'string' && /^[a-z]{1,20}$/.test(value) ? value : undefined
const oneOf =
  <T extends string>(...all: T[]): Shape<T> =>
  (value) =>
    all.find((each) => each === value)
const address: Shape<string> = (value) =>
  typeof value === 'string' && /^https:\/\/\S{1,300}$/.test(value)
    ? value
    : undefined

const list =
  <T>(shape: Shape<T>, most: number): Shape<T[]> =>
  (value) =>
    Array.isArray(value)
      ? value.slice(0, most).flatMap((each) => shape(each) ?? [])
      : undefined

/** The fields of `needed`, all of them there, with those of `other` that
 * are. */
function record<T extends object>(
  needed: Partial<{ [K in keyof T]: Shape<T[K]> }>,
  other: Partial<{ [K in keyof T]: Shape<T[K]> }> = {},
): Shape<T> {
  return (value) => {
    if (typeof value !== 'object' || value === null) return
    const said = value as Frame
    const read = (shapes: object) =>
      Object.entries(shapes as Record<string, Shape<unknown>>).map(
        ([key, shape]) => [key, shape(said[key])] as const,
      )
    const known = read(needed)
    if (known.some(([, each]) => each === undefined)) return
    const more = read(other).filter(([, each]) => each !== undefined)
    return Object.fromEntries([...known, ...more]) as T
  }
}

const mark = record<NonNullable<PanelRow['mark']>>(
  { code: text(8) },
  {
    flag: ((value) =>
      typeof value === 'string' && /^[A-Z]{2}$/.test(value)
        ? value
        : undefined) as Shape<NonNullable<PanelRow['mark']>['flag']>,
  },
)
const drawn = {
  quality: short,
  languages: list(mark, 3),
  notes: list(short, 3),
}
const drawnToo = {
  hdr: short as Shape<NonNullable<PanelRow['card']>['hdr']>,
  size: short,
  more: count,
  guessed: yes,
  dubbed: yes,
  channels: short,
}
const card = record<NonNullable<PanelRow['card']>>(drawn, drawnToo)
const row = record<PanelRow>(
  { row: count, label: words },
  {
    selected: yes,
    note: words,
    section: words,
    disabled: yes,
    unsure: yes,
    opens: yes,
    spoken: words,
    mark,
    card,
  },
)
const rows = list(row, ROWS)
const stepper = record<PanelStepper>(
  { row: count, value: short, less: short, more: short },
  { lessSpoken: words, moreSpoken: words, holds: yes },
)
const slider = record<PanelSlider>({
  row: count,
  name: words,
  min: whole,
  max: whole,
  step: count,
  value: whole,
  said: short,
})
const fact = record<PanelFact>(
  { value: long },
  {
    label: words,
    notes: list(words, 10),
    kind: oneOf('title', 'subtitle', 'quiet', 'file'),
    marked: count,
    seal: oneOf('L', '10', '12', '14', '16', '18'),
  },
)
const section = record<PanelSection>(
  { title: words },
  {
    note: words,
    facts: list(fact, 60),
    card: record<NonNullable<PanelSection['card']>>(
      { ...drawn, spoken: words },
      drawnToo,
    ),
    rows,
    stepper,
    slider,
    under: rows,
    credit: record<NonNullable<PanelSection['credit']>>({
      text: words,
      url: address,
    }),
  },
)
const shown = record<Frame>(
  {
    name: named,
    sample: count,
    title: words,
    sections: list(section, SECTIONS),
  },
  { back: words },
)
const closed = record<Frame>({ name: named, closed: yes })

/** The panel as the remote gets it; none when it has no shape of one. */
export function panelFrame(m: Frame) {
  const frame = m.closed === true ? closed(m) : shown(m)
  return frame && { type: 'panel', ...frame }
}

/** The mark the TV's player offers to skip. */
export const skipOffer = record<{ label: string; to: number }>({
  label: short,
  to: count,
})

/** The names of the panels the TV has. */
export const panelNames = list(named, 20)

/** A step at most as long as one the remote holds for. */
const steps: Shape<number> = (value) =>
  Math.abs(whole(value) ?? Infinity) <= 100 ? Number(value) : undefined
const ASKS = new Map<unknown, Shape<Frame>>([
  ['open', record<Frame>({ name: named })],
  ['close', record<Frame>({ name: named })],
  ['back', record<Frame>({ name: named, sample: count })],
  ['take', record<Frame>({ name: named, sample: count, row: count })],
])
/** What the remote asks, as the TV gets it. */
export function panelAsk(m: Frame) {
  const ask = ASKS.get(m.do)?.(m)
  if (!ask) return
  const move: Frame = {}
  // A move that is none must not become a press.
  if (m.by !== undefined) move.by = steps(m.by)
  if (m.value !== undefined) move.value = whole(m.value)
  if (Object.values(move).some((each) => each === undefined)) return
  return { type: 'panel', ...ask, do: m.do, ...move }
}
