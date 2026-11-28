// Já vi, mas reveria in the swipe's film sheet (#401): a pill that stays
// pressed, with what it does under it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { RewatchToggle } from './film-sheet-rewatch'

/** The sheet keeps `on`; here, a state of the story's own. */
function Held({ on }: { on: boolean }) {
  const [pressed, setPressed] = useState(on)
  return (
    <div className="rounded-panel bg-case py-md">
      <RewatchToggle on={pressed} onChange={setPressed} />
    </div>
  )
}

const meta = {
  title: 'Swipe/Já vi, mas reveria',
  component: RewatchToggle,
  args: { on: false, onChange: () => undefined },
  render: ({ on }) => <Held on={on} />,
} satisfies Meta<typeof RewatchToggle>

export default meta

type Story = StoryObj<typeof meta>

export const Off: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const button = canvas.getByRole('button', { name: 'Já vi, mas reveria' })
    await userEvent.click(button)
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(
      canvas.getByText('Vai junto com o seu voto: o filme fica na lista.'),
    ).toBeVisible()
  },
}

export const On: Story = { args: { on: true } }
