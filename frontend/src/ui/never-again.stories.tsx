// Nunca mais (#400): the button at the foot of a film's sheet on the Link
// da Sessão (the Cartaz's is in a card's ⋯, #1409).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { NeverAgainButton } from './never-again'
import { NEVER_AGAIN } from './never-again.copy'

const meta = {
  component: NeverAgainButton,
  args: { onPress: fn() },
} satisfies Meta<typeof NeverAgainButton>

export default meta

type Story = StoryObj<typeof meta>

/** On the sheet's dark foot, under the four answers. */
export const SheetButton: Story = {
  render: (args) => (
    <div className="rounded-panel bg-case py-md">
      <NeverAgainButton {...args} />
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(NEVER_AGAIN.hint)).toBeVisible()
    await userEvent.click(
      canvas.getByRole('button', { name: NEVER_AGAIN.label }),
    )
    await expect(args.onPress).toHaveBeenCalledOnce()
  },
}
