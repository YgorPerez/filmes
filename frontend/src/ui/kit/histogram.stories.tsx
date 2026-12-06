// How her Notas spread from 1 to 10 (#611).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Histogram } from './histogram'

const meta = {
  component: Histogram,
  parameters: { axe: true },
  args: { caption: 'Notas', counts: [1, 0, 2, 4, 9, 18, 40, 52, 31, 12] },
} satisfies Meta<typeof Histogram>

export default meta

type Story = StoryObj<typeof meta>

export const Ratings: Story = {
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole('table', { name: 'Notas' })
    await expect(within(table).getAllByRole('row')).toHaveLength(11)
  },
}

/** Nothing rated yet: ten empty columns, still labelled. */
export const Empty: Story = { args: { counts: [] } }
