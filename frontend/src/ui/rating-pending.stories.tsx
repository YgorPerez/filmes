// The rating mode's count and Pronto (#569).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { RatingPending } from './rating-pending'

const meta = {
  component: RatingPending,
  args: { draft: {}, action: '/galeria/avaliar/enviar?pessoa=alex' },
} satisfies Meta<typeof RatingPending>

export default meta

type Story = StoryObj<typeof meta>

export const Nothing: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Nenhuma nota a gravar'),
    ).toBeVisible()
    await expect(
      within(canvasElement).getByRole('button', { name: 'Pronto' }),
    ).toBeDisabled()
  },
}

export const Some: Story = {
  args: { draft: { tt9000601: 8, tt9000701: 10, tt9000801: 'seen' } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('2 notas · 1 vista sem nota, a gravar'),
    ).toBeVisible()
  },
}
