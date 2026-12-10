import { useId } from 'react'
import { buttonVariants } from './session-actions'
import { KitIcon as Icon } from './kit/icon'
import { VOTES } from './session-votes.copy'
import { SwipeStamp, SwipeTint } from './vote-cue'
import type { Pose, Tutorial, TutorialStep } from './vote-tutorial-pose'

// The swipe's first-time tutorial (#1341), in place of the text that
// stood above the card: a dark layer over the deck with an example card,
// not a film of the Session. Four steps, one per move, and the rule last.
// The card plays each move (`vote-tutorial-pose.ts`) and the deck lights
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
        opacity: pose.opacity,
      }}
      className="relative grid aspect-[2/3] place-items-center overflow-hidden rounded-md border border-line bg-sunken text-fg-2"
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
      className="relative isolate flex min-h-0 flex-1 flex-col bg-scrim"
    >
      <SwipeTint cue={pose.cue} held />
      <div className="mx-auto flex w-full max-w-page items-center gap-xs px-4 pt-top-safe">
        <p className="flex-1 text-caption text-fg-2 tabular-nums">
          {COPY.of(place, total)}
        </p>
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
        <button
          type="button"
          onClick={next}
          className={buttonVariants({ className: 'self-start' })}
        >
          {last ? COPY.start : COPY.next}
        </button>
      </div>
    </section>
  )
}
