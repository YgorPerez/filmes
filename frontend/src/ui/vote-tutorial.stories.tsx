// The swipe's first-time tutorial (#1341): an example card plays each
// move with the side's colour and stamp; nothing is voted. Here alone, on
// the deck's dark; `session-votes.stories.tsx` shows it over the deck, with
// the lit button.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { VOTES } from './session-votes.copy'
import { SwipeTutorial } from './vote-tutorial'
import { useTutorial } from './vote-tutorial-pose'

function Tutorial({ done }: { done: () => void }) {
  const tutorial = useTutorial(true, done)
  return (
    <div
      data-theme="dark"
      className="flex h-[640px] flex-col bg-raised text-fg"
    >
      <SwipeTutorial tutorial={tutorial} />
    </div>
  )
}

const meta = {
  component: Tutorial,
  args: { done: fn() },
} satisfies Meta<typeof Tutorial>

export default meta

type Story = StoryObj<typeof meta>

const { tutorial } = VOTES

/** The first step: the card plays Sim, SIM on the dimmed green; dots,
 * read "Dica 1 de 5", say the step, never like the deck's film count. */
export const Yes: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: tutorial.yes.title }),
    ).toBeVisible()
    await expect(canvas.getByText(VOTES.tutorial.of(1, 5))).toBeInTheDocument()
    await expect(
      canvasElement.querySelector('[data-example-card]'),
    ).toBeVisible()
  },
}

/** Próximo through the four moves to the rule; Começar closes it and
 * keeps it. */
export const StepThrough: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    for (const step of [tutorial.no, tutorial.like, tutorial.dislike]) {
      await userEvent.click(canvas.getByRole('button', { name: tutorial.next }))
      await expect(
        canvas.getByRole('heading', { name: step.title }),
      ).toBeVisible()
    }
    await userEvent.click(canvas.getByRole('button', { name: tutorial.next }))
    await expect(canvas.getByText(tutorial.ruleText)).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: tutorial.start }))
    await expect(args.done).toHaveBeenCalledOnce()
    await expect(
      canvas.queryByRole('heading', { name: tutorial.rule.title }),
    ).toBeNull()
  },
}

/** Pular, on any step, closes it as Começar does. */
export const Skip: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: tutorial.skip }))
    await expect(args.done).toHaveBeenCalledOnce()
  },
}
