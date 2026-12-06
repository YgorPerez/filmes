// The progress of the Estatísticas (#621): all time, a year, and only the
// watchlist.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ProgressSlip } from './stats-progress'
import { FULL } from './stats.fixture'

const meta = {
  component: ProgressSlip,
  parameters: { layout: 'padded', axe: true },
  args: { progress: FULL.stats.progress, year: null },
} satisfies Meta<typeof ProgressSlip>

export default meta

type Story = StoryObj<typeof meta>

export const AllTime: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Criterion Collection')).toBeVisible()
  },
}

export const AYear: Story = { args: { year: 2025 } }

export const OnlyTheWatchlist: Story = {
  args: {
    progress: {
      lists: [],
      awards: [],
      topRated: { seen: 0, total: 0 },
      series: { complete: [], almostComplete: [] },
      watchlist: { current: 12, listed: 12, seen: 0 },
    },
  },
}
