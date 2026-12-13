// The progress of the Estatísticas (#621): all time, a year, only the
// watchlist, only the Listas no filmes (#631), and a long year's: no row
// she saw none of, each group's first five and the rest folded (#1362).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ProgressSlip } from './stats-progress'
import { FULL } from './stats.fixture'

const meta = {
  component: ProgressSlip,
  parameters: { layout: 'padded', axe: true },
  args: {
    progress: FULL.stats.progress,
    person: 'bruno',
    year: null,
    own: true,
  },
} satisfies Meta<typeof ProgressSlip>

export default meta

type Story = StoryObj<typeof meta>

export const AllTime: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Criterion Collection')).toBeVisible()
    const lists = canvas.getByRole('list', { name: 'Listas no filmes' })
    await expect(within(lists).getByText('18 de 24')).toBeVisible()
    await expect(within(lists).getByText('3 de 12 · de Iara')).toBeVisible()
  },
}

export const AYear: Story = { args: { year: 2025 } }

export const OnlyTheWatchlist: Story = {
  args: {
    progress: {
      lists: [],
      awards: [],
      topRated: { seen: 0, total: 0, titles: [] },
      series: { complete: [], almostComplete: [] },
      watchlist: { current: 12, listed: 12, seen: 0, titles: [] },
      filmLists: [],
    },
  },
}

export const OnlyTheListas: Story = {
  args: {
    progress: {
      lists: [],
      awards: [],
      topRated: { seen: 0, total: 0, titles: [] },
      series: { complete: [], almostComplete: [] },
      watchlist: { current: 0, listed: 0, seen: 0, titles: [] },
      filmLists: [
        {
          id: 'a1b2c3d4e5',
          title: 'Uma Lista com um título bem comprido para caber no celular',
          owner: 'bruno',
          ownerName: 'Bruno',
          seen: 1,
          total: 4,
          titles: [],
        },
      ],
    },
  },
}

const series = (n: number) => ({
  key: `Q${n}`,
  label: n === 1 ? 'trilogia em minúsculas' : `Série ${n}`,
  seen: 2,
  total: 2,
  titles: [],
})

export const LongList: Story = {
  args: {
    year: 2025,
    progress: {
      lists: [
        {
          key: 'criterion',
          label: 'na Criterion Collection',
          seen: 3,
          total: 1654,
          titles: [],
        },
        {
          key: 'cannes',
          label: 'na competição de Cannes',
          seen: 0,
          total: 1902,
          titles: [],
        },
      ],
      awards: [],
      topRated: { seen: 0, total: 250, titles: [] },
      series: {
        complete: Array.from({ length: 70 }, (_, i) => series(i + 1)),
        almostComplete: [],
      },
      watchlist: { current: 0, listed: 0, seen: 0, titles: [] },
      filmLists: [],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByText(/de 1\.902/)).toBeNull()
    await expect(canvas.queryByText('0 de 250')).toBeNull()
    await expect(canvas.getByText('Trilogia em minúsculas')).toBeVisible()
    await expect(canvas.getByText('Série 5')).toBeVisible()
    await expect(canvas.getByText('Série 6')).not.toBeVisible()
    await userEvent.click(canvas.getByText('Ver todas as 70'))
    await expect(canvas.getByText('Série 70')).toBeVisible()
  },
}
