// One ranking of the Estatísticas (#620): the most watched, the highest
// rated, and the highest rated with nothing that has enough Notas.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { RankingSlip } from './stats-ranking'
import { FEW, FULL } from './stats.fixture'

const meta = {
  component: RankingSlip,
  parameters: { layout: 'padded', axe: true },
  args: {
    id: 'diretores',
    title: 'Diretores',
    ranking: FULL.stats.crew.directors,
  },
} satisfies Meta<typeof RankingSlip>

export default meta

type Story = StoryObj<typeof meta>

export const MostWatched: Story = {}

export const HighestRated: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Maior nota' }))
    await expect(canvas.getByText('9,2')).toBeVisible()
  },
}

export const FewNotas: Story = {
  args: { id: 'generos', title: 'Gêneros', ranking: FEW.stats.genres },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Maior nota' }))
    await expect(
      canvas.getByText(
        'Nenhum tem filmes com Nota suficientes para entrar aqui ainda.',
      ),
    ).toBeVisible()
  },
}
