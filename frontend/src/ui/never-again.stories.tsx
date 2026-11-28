// Nunca mais (#400): the Cartaz's toggle beside Trocar, and the button at
// the foot of a film's sheet on the Link da Sessão.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, userEvent, within } from 'storybook/test'
import { NeverAgainButton, NeverAgainToggle } from './never-again'
import { NEVER_AGAIN } from './never-again.copy'

/** The toggle with its state held here, as the Cartaz holds it. */
function Held() {
  const [pressed, setPressed] = useState(false)
  return <NeverAgainToggle pressed={pressed} onChange={setPressed} />
}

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

/** The Cartaz's toggle: the ✓ while pressed. */
export const CartazToggle: Story = {
  render: () => <Held />,
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', {
      name: NEVER_AGAIN.label,
    })
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(button)
    await expect(button).toHaveAttribute('aria-pressed', 'true')
  },
}
