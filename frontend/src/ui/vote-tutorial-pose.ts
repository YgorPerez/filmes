import { useEffect, useState } from 'react'
import type { Cue, Vote } from './vote-swipe'

// The swipe's first-time tutorial (#1341): its steps and the example
// card's loop. It only shows each move: the card plays it, with the
// screen's colour and the stamp (`Cue`, #1340), over and over until she
// taps Próximo, and the deck lights the button of that side with it. The
// card goes to the side and comes back; it is never thrown off (#1415).
// Nothing is voted. Under `prefers-reduced-motion` the card stands at its
// side, coloured and stamped, without the motion.

/** The four moves, in the order the tutorial shows them, then the rule. */
const TUTORIAL_STEPS = ['yes', 'no', 'like', 'dislike', 'rule'] as const

export type TutorialStep = (typeof TUTORIAL_STEPS)[number]

/** Where the example card is: its offset along the move, in percent of
 * its own width, its turn and the cue it shows. It never leaves the
 * screen, so the step always shows the card it teaches (#1415). */
export type Pose = {
  offset: number
  turn: number
  cue: Cue | null
}

const REST: Pose = { offset: 0, turn: 0, cue: null }

/** One loop, in milliseconds: rest, the drag to the step's side, a pause
 * there with the stamp whole, and the card coming back to the middle. */
const CYCLE = 2800
const DRAG = [350, 1150] as const
const BACK = [2000, 2500] as const

/** How far the drag goes, in percent of the card's width: the swipe's
 * line (`vote-swipe.ts`, 35%). */
const LINE = 35
/** Under reduced motion, where the card stands. */
const STAND = 22

/** The card's turn per percent of offset, in degrees. */
const TURN = 0.4

const between = (t: number, [from, to]: readonly [number, number]) =>
  Math.min(1, Math.max(0, (t - from) / (to - from)))

/** Eased out, as the finger slows near the line. */
const easeOut = (p: number) => 1 - (1 - p) ** 3
/** Eased both ways, as the card settles back in the middle. */
const easeInOut = (p: number) =>
  p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2

/** The pose at `t` milliseconds into the loop of `vote`. */
function poseAt(vote: Vote, t: number): Pose {
  const turns = vote === 'yes' || vote === 'no'
  const sign = vote === 'yes' || vote === 'dislike' ? 1 : -1
  const at = (p: number): Pose => ({
    offset: sign * LINE * p,
    turn: turns ? sign * LINE * p * TURN : 0,
    cue: p > 0 ? { vote, near: p } : null,
  })
  if (t < DRAG[0]) return REST
  if (t < DRAG[1]) return at(easeOut(between(t, DRAG)))
  if (t < BACK[0]) return at(1)
  return at(1 - easeInOut(between(t, BACK)))
}

/** The pose that stands still: at its side, under reduced motion. */
const standing = (vote: Vote): Pose => ({
  ...poseAt(vote, 0),
  offset: vote === 'yes' || vote === 'dislike' ? STAND : -STAND,
  turn: vote === 'yes' ? STAND * TURN : vote === 'no' ? -STAND * TURN : 0,
  cue: { vote, near: 1 },
})

/** No motion: the visitor asked for it, or there is no animation frame. */
const still = () =>
  typeof window === 'undefined' ||
  typeof window.requestAnimationFrame !== 'function' ||
  (typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches)

/** The example card's pose for `step`, looping while it shows; each
 * step's loop starts from the card at rest. */
function usePose(step: TutorialStep | null): Pose {
  const vote = step === null || step === 'rule' ? null : step
  const [clock, setClock] = useState<{ vote: Vote | null; t: number }>({
    vote,
    t: 0,
  })
  const moving = vote !== null && !still()
  useEffect(() => {
    if (!moving) return
    const start = performance.now()
    const loop = { frame: 0 }
    const tick = (now: number) => {
      setClock({ vote, t: (now - start) % CYCLE })
      loop.frame = window.requestAnimationFrame(tick)
    }
    loop.frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(loop.frame)
  }, [moving, vote])
  if (vote === null) return REST
  if (!moving) return standing(vote)
  return poseAt(vote, clock.vote === vote ? clock.t : 0)
}

/** The tutorial's state: whether it shows, the step and the card's pose.
 * It opens by itself while `due`, and again on "?" (`show`); Pular and
 * Começar close it and call `done`. */
export function useTutorial(due: boolean, done: () => void) {
  const [at, setAt] = useState<number | null>(due ? 0 : null)
  const step = at === null ? null : TUTORIAL_STEPS[at]!
  const pose = usePose(step)
  const close = () => {
    setAt(null)
    done()
  }
  return {
    step,
    place: (at ?? 0) + 1,
    total: TUTORIAL_STEPS.length,
    pose,
    show: () => setAt(0),
    next: () =>
      at !== null && at + 1 < TUTORIAL_STEPS.length ? setAt(at + 1) : close(),
    skip: close,
  }
}

export type Tutorial = ReturnType<typeof useTutorial>
