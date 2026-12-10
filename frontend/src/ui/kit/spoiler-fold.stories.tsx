// A Resenha folded behind its Spoiler, whose summary flips as it opens
// (#1297).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { SpoilerFold } from './spoiler-fold'
import { SPOILER } from './spoiler-fold.copy'

const meta = {
  component: SpoilerFold,
  args: {
    className: 'font-ui text-body-m',
    summaryClassName:
      'flex min-h-11 items-center text-fg-2 underline underline-offset-3',
    children: <p>No fim, o farol era dele.</p>,
  },
} satisfies Meta<typeof SpoilerFold>

export default meta

type Story = StoryObj<typeof meta>

/** Closed, it offers to show; open, to hide. */
export const Flips: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(SPOILER.show)).toBeVisible()
    await expect(canvas.getByText(SPOILER.hide)).not.toBeVisible()
    await userEvent.click(canvas.getByText(SPOILER.show))
    await expect(canvas.getByText(SPOILER.hide)).toBeVisible()
    await expect(canvas.getByText(SPOILER.show)).not.toBeVisible()
    await expect(canvas.getByText('No fim, o farol era dele.')).toBeVisible()
    await userEvent.click(canvas.getByText(SPOILER.hide))
    await expect(canvas.getByText(SPOILER.show)).toBeVisible()
  },
}
