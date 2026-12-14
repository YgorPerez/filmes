// The pill that stays pressed, alone and with its hint under it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { ActionHint, PressedPill } from './pressed-pill'

/** The page holds `pressed`; here, a state of the story's own. */
function Held({ hint }: { hint: string | null }) {
  const [pressed, setPressed] = useState(false)
  return (
    <div className="rounded-panel bg-case py-md">
      <ActionHint hint={pressed ? hint : null}>
        <PressedPill pressed={pressed} onChange={setPressed}>
          Nunca mais
        </PressedPill>
      </ActionHint>
    </div>
  )
}

const meta = {
  component: PressedPill,
  args: { pressed: false, onChange: () => undefined, children: 'Nunca mais' },
} satisfies Meta<typeof PressedPill>

export default meta

type Story = StoryObj<typeof meta>

export const Unpressed: Story = {}

export const Pressed: Story = { args: { pressed: true } }

/** Pressed, the ✓ shows and the hint comes under it. */
export const WithHint: Story = {
  render: () => <Held hint="Sai da lista e não volta." />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const button = canvas.getByRole('button', { name: 'Nunca mais' })
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await expect(canvas.queryByText('Sai da lista e não volta.')).toBeNull()
    await userEvent.click(button)
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(canvas.getByText('Sai da lista e não volta.')).toBeVisible()
  },
}
