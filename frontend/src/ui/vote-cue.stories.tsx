// The swipe's cue (#1340): the screen in the colour of the side the card
// goes to, and the card's written stamp. The first-time tutorial (#1341)
// drives the same two pieces with no Voto behind them.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { VOTES } from './session-votes.copy'
import { SwipeStamp, SwipeTint } from './vote-cue'
import type { Cue } from './vote-swipe'

function Cued({ cue }: { cue: Cue }) {
  return (
    <div
      data-theme="dark"
      className="relative isolate grid h-[420px] place-items-center bg-raised text-fg"
    >
      <SwipeTint cue={cue} />
      <div className="relative aspect-[2/3] w-60 rounded-md bg-sunken">
        <SwipeStamp {...cue} />
      </div>
    </div>
  )
}

const meta = {
  component: Cued,
  args: { cue: { vote: 'yes', near: 1 } },
} satisfies Meta<typeof Cued>

export default meta

type Story = StoryObj<typeof meta>

/** At the line, sim: the screen green and SIM on the card. */
export const Yes: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(VOTES.stampYes)).toBeVisible()
    const tint = canvasElement.querySelector('[data-swipe-tint="yes"]')
    await expect(tint).toHaveStyle({ opacity: '0.42' })
  },
}

/** Halfway to não: faint red, a faint NÃO. */
export const NoHalfway: Story = { args: { cue: { vote: 'no', near: 0.5 } } }

/** Vi e gostei, up: blue. */
export const Like: Story = { args: { cue: { vote: 'like', near: 1 } } }

/** Vi e não gostei, down: amber. */
export const Dislike: Story = { args: { cue: { vote: 'dislike', near: 1 } } }
