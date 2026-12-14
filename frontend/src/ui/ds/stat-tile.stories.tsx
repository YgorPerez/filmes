// A stat as a number and what it counts (#611), alone and in a row of four.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { StatTile } from './stat-tile'

const meta = {
  component: StatTile,
  parameters: { axe: true },
  args: { value: 1234, label: 'filmes' },
} satisfies Meta<typeof StatTile>

export default meta

type Story = StoryObj<typeof meta>

export const One: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('1.234')).toBeVisible()
  },
}

/** The top of a stats page: they wrap two by two on a phone. */
export const Row: Story = {
  render: () => (
    <div className="grid grid-cols-2 gap-sm sm:grid-cols-4">
      <StatTile value={1234} label="filmes" />
      <StatTile value={2310} label="horas" />
      <StatTile value="7,4" label="nota média" />
      <StatTile value="12 semanas" label="maior sequência" />
    </div>
  ),
}
