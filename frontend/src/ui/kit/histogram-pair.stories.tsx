// Two Pessoas' Notas from 1 to 10, side by side (#622).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { HistogramPair } from './histogram-pair'

const meta = {
  component: HistogramPair,
  parameters: { axe: true },
  args: {
    caption: 'Notas de Bruno e Quim',
    series: [
      {
        person: { color: 1, initial: 'B', name: 'Bruno' },
        counts: [1, 0, 2, 4, 9, 18, 40, 52, 31, 12],
      },
      {
        person: { color: 2, initial: 'Q', name: 'Quim' },
        counts: [0, 1, 1, 2, 3, 4, 3, 2, 1, 1],
      },
    ],
  },
} satisfies Meta<typeof HistogramPair>

export default meta

type Story = StoryObj<typeof meta>

export const Pair: Story = {
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole('table', {
      name: 'Notas de Bruno e Quim',
    })
    await expect(within(table).getAllByRole('row')).toHaveLength(11)
  },
}

/** One of them has no Notas: her columns stay flat, 0% in the table. */
export const OneEmpty: Story = {
  args: {
    series: [
      {
        person: { color: 1, initial: 'B', name: 'Bruno' },
        counts: [1, 0, 2, 4, 9, 18, 40, 52, 31, 12],
      },
      { person: { color: 2, initial: 'Q', name: 'Quim' }, counts: [] },
    ],
  },
}
