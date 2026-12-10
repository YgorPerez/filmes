// A list row's Tirar (#1428): quiet until it opens; the danger button is
// the confirmation.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { buttonClass } from './ds/button-class'
import { RemoveFold } from './remove-fold'

const meta = {
  component: RemoveFold,
  parameters: { layout: 'padded', axe: true, tapTargets: true },
  args: {
    label: 'Tirar',
    what: 'Piada Pronta',
    children: (
      <button type="button" className={buttonClass({ variant: 'danger' })}>
        Tirar Piada Pronta da lista
      </button>
    ),
  },
} satisfies Meta<typeof RemoveFold>

export default meta

type Story = StoryObj<typeof meta>

export const Folded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const confirm = canvas.getByText('Tirar Piada Pronta da lista')
    await expect(confirm).not.toBeVisible()
    await userEvent.click(canvas.getByText('Tirar'))
    await expect(confirm).toBeVisible()
    await expect(confirm.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      44,
    )
  },
}
