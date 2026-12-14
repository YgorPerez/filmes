import { useEffect, useState, useId } from 'react'
import { VOTES, SIDE } from './vote-sides'
import { buttonVariants } from './session-actions'
import { InlineIcon as Icon } from './ds/icons'
import { type Vote, type Cue } from './vote-swipe'

// What the swipe shows of an answer (#1340): the whole screen in the
// colour of the side the card goes to, and the card's big written stamp,
// so the colour never says it alone. Both read a `Cue` (`vote-swipe.ts`),
// from a drag, a thrown card or anything else that drives them, the
// first-time tutorial included (#1341), with no Voto behind it.

/** How strong the screen's colour gets at the line. */
const TINT = 0.42

/** The screen in the colour of the side the card goes to, stronger with
 * the distance. It sits behind everything in its stacking context (the
 * deck's dialog), so the card and the buttons stay on top of it. Under
 * the finger (`held`) it follows at once; else it fades in and out. */
export function SwipeTint({
  cue,
  held = false,
}: {
  cue: Cue | null
  held?: boolean
}) {
  return (
    <div
      aria-hidden="true"
      data-swipe-tint={cue?.vote ?? ''}
      style={{ opacity: cue ? cue.near * TINT : 0 }}
      className={`pointer-events-none absolute inset-0 -z-10 ${held ? '' : 'transition-opacity duration-(--duration-sheet) ease-house motion-reduce:transition-none'} ${cue ? SIDE[cue.vote].fill : ''}`}
    />
  )
}

/** The written answer on the card: SIM, NÃO, VI E GOSTEI, VI E NÃO
 * GOSTEI, in the side's colour. */
const STAMP_TEXT: Readonly<Record<Vote, string>> = {
  yes: VOTES.stampYes,
  no: VOTES.stampNo,
  never: VOTES.stampNo,
  like: VOTES.stampLike,
  dislike: VOTES.stampDislike,
}

/** Where each stamp goes on the poster: SIM on the left, as the card
 * leaves to the right, NÃO on the right, the two "vi" in the middle,
 * away from the edge the card leaves by. */
const STAMP_PLACE: Readonly<Record<Vote, string>> = {
  yes: 'top-2xl left-2xl',
  no: 'top-2xl right-2xl',
  never: 'top-2xl right-2xl',
  like: 'top-1/3 left-1/2 -translate-x-1/2',
  dislike: 'top-2xl left-1/2 -translate-x-1/2',
}

/** The stamp of the answer the card goes toward, faint where it shows and
 * whole at the line. A stamp the size of the card it marks, read at arm's
 * length (#1238). */
export function SwipeStamp({ vote, near }: Cue) {
  const side = SIDE[vote]
  return (
    <span className={`absolute ${STAMP_PLACE[vote]}`} style={{ opacity: near }}>
      <span
        className={`inline-block rounded-sm px-3 py-1.5 text-title-l font-stretch-condensed uppercase whitespace-nowrap ${side.fill} ${side.on}`}
      >
        {STAMP_TEXT[vote]}
      </span>
    </span>
  )
}

// The swipe's first-time tutorial (#1341): its steps and the example
// card's loop. It only shows each move: the card plays it, with the
// screen's colour and the stamp (`Cue`, #1340), over and over until she
// taps Próximo, and the deck lights the button of that side with it. The
// card goes to the side and comes back; it is never thrown off (#1415).
// Nothing is voted. Under `prefers-reduced-motion` the card stands at its
// side, coloured and stamped, without the motion.

/** The four moves, in the order the tutorial shows them, then the rule. */
const TUTORIAL_STEPS = ['yes', 'no', 'like', 'dislike', 'rule'] as const

type TutorialStep = (typeof TUTORIAL_STEPS)[number]

/** Where the example card is: its offset along the move, in percent of
 * its own width, its turn and the cue it shows. It never leaves the
 * screen, so the step always shows the card it teaches (#1415). */
type Pose = {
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
const TUTORIAL_LINE = 35

/** Under reduced motion, where the card stands. */
const STAND = 22

/** The card's turn per percent of offset, in degrees. */
const TUTORIAL_TURN = 0.4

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
    offset: sign * TUTORIAL_LINE * p,
    turn: turns ? sign * TUTORIAL_LINE * p * TUTORIAL_TURN : 0,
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
  turn:
    vote === 'yes'
      ? STAND * TUTORIAL_TURN
      : vote === 'no'
        ? -STAND * TUTORIAL_TURN
        : 0,
  cue: { vote, near: 1 },
})

/** No motion: the visitor asked for it, or there is no animation frame. */
const voteTutorialStill = () =>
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
  const moving = vote !== null && !voteTutorialStill()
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

// The swipe's first-time tutorial (#1341), in place of the text that
// stood above the card: the side's colour, dimmed by a scrim, with an
// example card on it, not a film of the Session (#1415). Four steps, one per move, and the rule last.
// The card plays each move (`vote-swipe.ts`) and the deck lights
// the button of that side; she only reads and taps Próximo. Pular is on
// every step. Nothing here votes.

const { tutorial: COPY } = VOTES

/** The example card: a blank poster, named as an example, at the deck's
 * size, where the pose puts it. */
function ExampleCard({ pose, step }: { pose: Pose; step: TutorialStep }) {
  const vertical = step === 'like' || step === 'dislike'
  const move = vertical
    ? `translate(0, ${pose.offset / 1.5}%)`
    : `translate(${pose.offset}%, 0)`
  return (
    <div
      aria-hidden="true"
      data-example-card
      style={{
        width: 'min(100cqw, 340px, calc(100cqh * 2 / 3))',
        transform: `${move} rotate(${pose.turn}deg)`,
      }}
      className="relative grid aspect-[2/3] place-items-center overflow-hidden rounded-md border border-line-strong bg-raised text-fg-2"
    >
      <Icon name="film" className="size-16" />
      <span className="absolute inset-x-0 bottom-0 px-lg pb-lg text-left text-title-m text-fg">
        {COPY.card}
      </span>
      {pose.cue && <SwipeStamp {...pose.cue} />}
    </div>
  )
}

/** What a step says: the move's name and how to make it, by touch or by
 * keyboard; the last one, the rule. */
function StepText({
  step,
  headingId,
}: {
  step: TutorialStep
  headingId: string
}) {
  const said = COPY[step]
  return (
    <div className="flex flex-col gap-xs">
      <h2
        id={headingId}
        // Each step takes the focus, so a screen reader hears it.
        ref={(heading) => heading?.focus()}
        tabIndex={-1}
        className="text-title-l font-stretch-condensed outline-none"
      >
        {said.title}
      </h2>
      {step === 'rule' && <p className="text-body">{COPY.ruleText}</p>}
      <p className="text-body text-fg-2">
        <span className="keyboard:hidden">{said.touch}</span>
        <span className="hidden keyboard:inline">{said.keys}</span>
      </p>
    </div>
  )
}

/** Where she is in the tutorial: a dot per step, the current one filled,
 * read as "Dica 1 de 5", so it never reads as the deck's film count
 * (#1415). */
function StepDots({ place, total }: { place: number; total: number }) {
  return (
    <p className="flex flex-1 items-center gap-xs">
      <span className="sr-only">{COPY.of(place, total)}</span>
      {Array.from({ length: total }, (_, at) => (
        <span
          key={at}
          aria-hidden="true"
          className={`size-2 rounded-full border border-fg ${at + 1 === place ? 'bg-fg' : ''}`}
        />
      ))}
    </p>
  )
}

/** Próximo and Começar: ink on the side's colour, so the velvet stays the
 * deck's (#1415). */
const NEXT = buttonVariants({
  className: 'self-start bg-fg text-canvas focus-visible:outline-fg',
})

/** The tutorial over the deck, from its top to the buttons, which stay
 * below it and light up with the card. */
export function SwipeTutorial({
  tutorial: { step, place, total, pose, next, skip },
}: {
  tutorial: Tutorial
}) {
  const headingId = useId()
  if (step === null) return null
  const last = place === total
  return (
    <section
      aria-labelledby={headingId}
      data-swipe-tutorial={step}
      className="relative isolate flex min-h-0 flex-1 flex-col"
    >
      <SwipeTint cue={pose.cue} held />
      {/* The scrim dims the colour, so the example card stands out. */}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-scrim" />
      <div className="mx-auto flex w-full max-w-page items-center gap-xs px-4 pt-top-safe">
        <StepDots place={place} total={total} />
        <button
          type="button"
          onClick={skip}
          className={buttonVariants({
            variant: 'link',
            className: '-mr-sm min-h-touch px-sm text-fg',
          })}
        >
          {COPY.skip}
        </button>
      </div>
      <div className="grid min-h-0 flex-1 place-items-center overflow-hidden px-sm py-xs [container-type:size]">
        <ExampleCard pose={pose} step={step} />
      </div>
      <div className="mx-auto flex w-full max-w-page flex-col gap-md px-4 pb-md">
        <StepText key={step} step={step} headingId={headingId} />
        <button type="button" onClick={next} className={NEXT}>
          {last ? COPY.start : COPY.next}
        </button>
      </div>
    </section>
  )
}
