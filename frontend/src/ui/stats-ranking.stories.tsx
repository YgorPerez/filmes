// One ranking of the Estatísticas (#620): the most watched, the highest
// rated, the highest rated with nothing that has enough Notas, and a long
// one folded after its first five (#1289). The page's one switch sits
// above it, as on the page.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import {
  RankingSlip,
  RankingViewProvider,
  RankingViewSwitch,
} from './stats-ranking'
import { FEW, FULL } from './stats.fixture'

const meta = {
  component: RankingSlip,
  parameters: { layout: 'padded', axe: true },
  decorators: [
    (Story) => (
      <RankingViewProvider>
        <RankingViewSwitch />
        <Story />
      </RankingViewProvider>
    ),
  ],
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
    await userEvent.click(canvas.getByRole('radio', { name: 'Nota' }))
    await expect(canvas.getByText('9,2')).toBeVisible()
  },
}

export const FewNotas: Story = {
  args: { id: 'generos', title: 'Gêneros', ranking: FEW.stats.genres },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('radio', { name: 'Nota' }))
    await expect(
      canvas.getByText('Ainda faltam filmes com Nota para esta lista.'),
    ).toBeVisible()
  },
}

const genre = (label: string, films: number) => ({
  key: label,
  label,
  films,
  rated: 0,
  mean: null,
  titles: [],
})

export const ShowAll: Story = {
  args: {
    id: 'generos',
    title: 'Gêneros',
    ranking: {
      mostWatched: [9, 7, 6, 5, 4, 3, 2].map((films, i) =>
        genre(`Gênero ${i + 1}`, films),
      ),
      highestRated: [],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Gênero 5')).toBeVisible()
    await expect(canvas.getByText('Gênero 6')).not.toBeVisible()
    await userEvent.click(canvas.getByText('Ver todos os 7'))
    await expect(canvas.getByText('Gênero 7')).toBeVisible()
  },
}

/** Five directors tied at 9 films (#1362): full bars would say nothing,
 * so the list goes without them. */
export const Tied: Story = {
  args: {
    id: 'roteiro',
    title: 'Roteiro',
    ranking: {
      mostWatched: [1, 2, 3, 4, 5].map((n) => genre(`Roteirista ${n}`, 9)),
      highestRated: [],
    },
  },
  play: async ({ canvasElement }) => {
    const list = within(canvasElement).getByRole('list', {
      name: 'Roteiro mais vistos, por filmes',
    })
    await expect(within(list).getAllByRole('listitem')).toHaveLength(5)
    await expect(list.querySelectorAll('svg rect')).toHaveLength(0)
  },
}
