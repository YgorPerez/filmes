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

/** Dar notas' bar (#1558): only with something to save, her Notas' count
 * under it. */
export const WithProgress: Story = {
  args: {
    draft: { tt9000601: 8 },
    progress:
      'Mais 11 notas e a gente começa a acertar. 1 nota esperando o Pronto',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('1 nota a gravar')).toBeVisible()
    await expect(
      canvas.getByText(/^Mais 11 notas e a gente começa a acertar/),
    ).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Pronto' })).toBeEnabled()
  },
}
