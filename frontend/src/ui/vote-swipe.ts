import { useEffect, useRef, useState, type PointerEvent } from 'react'

// The swipe's gesture and its motion (#420), apart from the card that
// shows them (`session-votes.tsx`). A drag answers when it passes 35% of
// the card's width, or when the finger lifts still moving fast (a
// flick); it locks to one axis once it has moved 12px. A short drag
// springs back. A Voto, from the drag, a button or an arrow key, flies the
// card off in its direction, turning, while the next card grows from
// behind; only when it is gone does the Voto count. Under
// `prefers-reduced-motion` nothing moves and the Voto counts at once; the
// card still gets the stamp and the screen the colour of the answer it
// goes toward, which are not motion but what the drag will do (#1340).
// Crossing the line buzzes the phone once, where the browser lets it.

/** What she answers on a card: a Voto, a Vi e gostei / Vi e não gostei,
 * or, from the film's sheet, her Nunca mais (#400): a não, and a film
 * Veto on her, which leaves like one. A drag never gives it. */
export type Vote = 'yes' | 'no' | 'like' | 'dislike' | 'never'

type Point = { x: number; y: number }

const STILL: Point = { x: 0, y: 0 }

/** The share of the card's width a drag must pass to answer. */
const LINE = 0.35

/** How far the finger moves before the drag picks its axis, in pixels. */
const LOCK = 12

/** How far a press may move and still be a tap, in pixels. */
const TAP = 8

/** A flick: at least this fast at the lift, in pixels per millisecond,
 * measured over the last `FLICK_WINDOW` milliseconds, and at least
 * `FLICK_MIN` pixels long, so a twitch is not a Voto. */
const FLICK_SPEED = 0.5

const FLICK_WINDOW = 100

const FLICK_MIN = 30

/** The share of the line where the answer shows: the card's stamp and
 * the screen's colour, together, so the colour never says it alone. */
const STAMP_AT = 0.4

/** A card's width when the page has no layout to measure (a test): a
 * phone's. */
const PHONE = 320

/** The card's turn per pixel dragged sideways, in degrees. */
const TURN = 0.06

/** The fly-off: how long, and how far it turns. */
const EXIT_MS = 280

const EXIT_TURN = {
  yes: 24,
  no: -24,
  never: -24,
  like: -8,
  dislike: 8,
} as const

/** The way back of a short drag: a spring that overshoots a little. */
const SPRING = 'transform 420ms cubic-bezier(0.34, 1.56, 0.64, 1)'

/** The fly-off accelerates out, like a card thrown. */
const THROW = `transform ${EXIT_MS}ms cubic-bezier(0.5, 0, 0.75, 0)`

/** The next card growing to its place. */
export const GROW = `transform ${EXIT_MS}ms cubic-bezier(0.16, 1, 0.3, 1)`

/** No motion: the visitor asked for it, or there is no window. */
const still = () =>
  typeof window === 'undefined' ||
  typeof window.matchMedia !== 'function' ||
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** The answer of a drag of `d` pixels along `axis`. */
const answerOf = (axis: 'x' | 'y', d: number): Vote => {
  if (axis === 'x') return d > 0 ? 'yes' : 'no'
  return d < 0 ? 'like' : 'dislike'
}

/** The axis a drag of `raw` locks to, once it has moved `LOCK` pixels:
 * the one it moved most along. */
const lockOf = (raw: Point): 'x' | 'y' | null => {
  if (Math.hypot(raw.x, raw.y) < LOCK) return null
  return Math.abs(raw.x) >= Math.abs(raw.y) ? 'x' : 'y'
}

/** The drag `raw`, along `axis` only. */
const along = (raw: Point, axis: 'x' | 'y' | null): Point => {
  if (axis === 'x') return { x: raw.x, y: 0 }
  if (axis === 'y') return { x: 0, y: raw.y }
  return STILL
}

/** The speed along `axis` at time `t`, position `at`, from the oldest of
 * `samples` in the last `FLICK_WINDOW` milliseconds; none, no speed. */
const speedOf = (
  samples: readonly (Point & { t: number })[],
  axis: 'x' | 'y',
  at: Point,
  t: number,
) => {
  const from = samples.find((s) => t - s.t <= FLICK_WINDOW)
  if (!from || t <= from.t) return 0
  return (at[axis] - from[axis]) / (t - from.t)
}

/** What a lift ends in: the answer the drag reached, or none. */
function released(
  raw: Point,
  axis: 'x' | 'y' | null,
  width: number,
  speed: number,
): Vote | null {
  if (!axis) return null
  const d = raw[axis]
  const far = Math.abs(d) >= width * LINE
  const flick =
    Math.abs(d) >= FLICK_MIN &&
    Math.abs(speed) >= FLICK_SPEED &&
    Math.sign(speed) === Math.sign(d)
  return far || flick ? answerOf(axis, d) : null
}

/** Where the pointer of `event` is. */
const pointOf = (event: PointerEvent) => ({
  x: event.clientX,
  y: event.clientY ?? 0,
})

/** How far the pointer of `event` is from where `at` started. */
const rawOf = (event: PointerEvent, at: Gesture) => {
  const p = pointOf(event)
  return { x: p.x - at.start.x, y: p.y - at.start.y }
}

/** The lift of `event` on the gesture `at`: how far it went, and the
 * answer it reached, if any. */
function liftOf(event: PointerEvent, at: Gesture) {
  const raw = rawOf(event, at)
  if (!at.axis) at.axis = lockOf(raw)
  const speed = at.axis
    ? speedOf(at.samples, at.axis, pointOf(event), event.nativeEvent.timeStamp)
    : 0
  return { raw, vote: released(raw, at.axis, at.width, speed) }
}

/** A press on the card: where it started, and the card's width. */
function startOf(event: PointerEvent): Gesture {
  const start = pointOf(event)
  return {
    start,
    axis: null,
    width: event.currentTarget.getBoundingClientRect().width || PHONE,
    samples: [{ ...start, t: event.nativeEvent.timeStamp }],
  }
}

/** A move of the gesture `at`: it locks its axis once far enough, keeps
 * the sample, and gives where the card goes. Once it is a drag, the
 * release may land over the bar on top of the card (a swipe up ends
 * there): the card keeps the pointer until then. A tap keeps no
 * pointer. */
function follow(event: PointerEvent, at: Gesture): Point {
  const raw = rawOf(event, at)
  if (!at.axis) at.axis = lockOf(raw)
  if (Math.hypot(raw.x, raw.y) >= TAP)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  at.samples.push({ ...pointOf(event), t: event.nativeEvent.timeStamp })
  return along(raw, at.axis)
}

/** How near the line a card dragged to `drag` is, from 0 to 1, and the
 * answer it shows by then: its stamp and the screen's colour, faint where
 * they show and whole at the line (#1340). */
function nearness(drag: Point, width: number) {
  const line = width * LINE
  const axis = drag.x !== 0 ? 'x' : drag.y !== 0 ? 'y' : null
  const d = axis ? drag[axis] : 0
  return {
    progress: Math.min(1, Math.abs(d) / line),
    stamp: axis && Math.abs(d) >= line * STAMP_AT ? answerOf(axis, d) : null,
  }
}

/** A short buzz, where the browser has one and lets the page use it. */
const buzz = () => {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator)
    navigator.vibrate(12)
}

type Gesture = {
  start: Point
  axis: 'x' | 'y' | null
  width: number
  samples: (Point & { t: number })[]
  /** Past the line on the last move. */
  over?: boolean
}

type SwipeOptions = {
  /** The card's film: a new card starts at rest. */
  card: string
  answer: (vote: Vote, from: Point) => void
  tap: () => void
  /** Off while the card flies. */
  enabled: boolean
}

/** The card dragged: it follows the finger along its axis, gets the
 * sticker of the answer near the line, and answers past it or with a
 * flick (`answer`, with where the card is). A tap opens the sheet. */
export function useSwipe({ card, answer, tap, enabled }: SwipeOptions) {
  const [dragged, setDragged] = useState({ card, at: STILL })
  const drag = dragged.card === card ? dragged.at : STILL
  const setDrag = (at: Point) => setDragged({ card, at })
  const [held, setHeld] = useState(false)
  const [width, setWidth] = useState(PHONE)
  const gesture = useRef<Gesture | null>(null)
  const onPointerDown = (event: PointerEvent) => {
    if (!enabled || (event.target as HTMLElement).closest('button')) return
    gesture.current = startOf(event)
    setWidth(gesture.current.width)
    setHeld(true)
  }
  const onPointerMove = (event: PointerEvent) => {
    const at = gesture.current
    if (!at) return
    const to = follow(event, at)
    // Crossing the line, where letting go votes, buzzes once (#1340).
    const over = nearness(to, at.width).progress >= 1
    if (over && !at.over) buzz()
    at.over = over
    setDrag(to)
  }
  const onPointerUp = (event: PointerEvent) => {
    const at = gesture.current
    if (!at) return
    gesture.current = null
    setHeld(false)
    const { raw, vote } = liftOf(event, at)
    // The card is at rest again, even when it answers: the fly-off starts
    // from `along(...)`, and a card that comes back on Desfazer comes back
    // straight (round 2 of #420).
    setDrag(STILL)
    if (vote) {
      answer(vote, along(raw, at.axis))
      return
    }
    if (!at.axis && Math.hypot(raw.x, raw.y) < TAP) tap()
  }
  const onPointerCancel = () => {
    gesture.current = null
    setHeld(false)
    setDrag(STILL)
  }
  return {
    drag,
    /** The finger is on the card: it follows with no transition. */
    held,
    ...nearness(drag, width),
    reset: () => setDrag(STILL),
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel },
  }
}

/** Where a card dragged to `drag` sits, turned by how far it went
 * sideways; under reduced motion, where it was. */
export const placed = (drag: Point) =>
  (drag.x === 0 && drag.y === 0) || still()
    ? undefined
    : `translate(${drag.x}px, ${drag.y}px) rotate(${drag.x * TURN}deg)`

/** Where a card thrown for `vote` from `from` ends: well past the
 * screen, in the Voto's direction, turning. */
const thrown = (vote: Vote, from: Point) => {
  const far = Math.max(window.innerWidth, window.innerHeight) * 1.5
  const to = {
    yes: { x: far, y: from.y },
    no: { x: -far, y: from.y },
    never: { x: -far, y: from.y },
    like: { x: from.x, y: -far },
    dislike: { x: from.x, y: far },
  }[vote]
  return `translate(${to.x}px, ${to.y}px) rotate(${EXIT_TURN[vote]}deg)`
}

type Leaving = { vote: Vote; from: Point }

/** What the swipe shows of an answer, whoever drives it: the Voto it
 * goes toward (`vote`) and how near it is, from 0 to 1 (`near`). The
 * screen's colour (`SwipeTint`), the card's stamp (`VoteCard`'s `top`)
 * and the button of that side read it; a card thrown is a whole cue. */
export type Cue = { vote: Vote; near: number }

/** The cue of a card on the deck: the one thrown, else the one dragged. */
export const cueOf = (
  swipe: { stamp: Vote | null; progress: number },
  toss: { cue: Cue | null },
): Cue | null =>
  toss.cue ?? (swipe.stamp ? { vote: swipe.stamp, near: swipe.progress } : null)

/** The Voto on its way out: `fling` throws the card, and the Voto counts
 * (`cast`) when it is gone, by its transition's end or, if the browser
 * never sends one, a moment after. Under reduced motion it counts at
 * once. Nothing here votes by itself: `cast` is whatever the caller
 * makes of it, so a tutorial can throw a card with no Voto (#1340). */
export function useThrow(cast: (vote: Vote) => void) {
  const [leaving, setLeaving] = useState<Leaving | null>(null)
  const done = useRef<Leaving | null>(null)
  const finish = () => {
    const gone = done.current
    if (!gone) return
    done.current = null
    setLeaving(null)
    cast(gone.vote)
  }
  useEffect(() => {
    if (!leaving) return
    const late = window.setTimeout(finish, EXIT_MS + 150)
    return () => window.clearTimeout(late)
  })
  return {
    leaving: leaving !== null,
    fling: (vote: Vote, from: Point = STILL) => {
      if (done.current) return
      if (still()) {
        cast(vote)
        return
      }
      done.current = { vote, from }
      setLeaving(done.current)
    },
    finish,
    /** The thrown card's cue: its Voto, whole. */
    cue: leaving ? { vote: leaving.vote, near: 1 } : null,
    /** The thrown card's transform and transition, if it is flying. */
    style: leaving
      ? { transform: thrown(leaving.vote, leaving.from), transition: THROW }
      : null,
  }
}

/** The transition of a card at rest: none under the finger, the spring
 * after it. */
export const resting = (held: boolean) => (held ? 'none' : SPRING)
