// The table behind every chart (#611), shown to the eye here: a screen
// reader reads it in place of the drawing.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ChartTable } from './chart-table'

const meta = {
  component: ChartTable,
  parameters: { axe: true },
  args: {
    caption: 'Filmes por década',
    head: ['Década', 'Filmes'],
    rows: [
      ['1970', 3],
      ['1990', 1234],
      ['2020', 41],
    ],
    visible: true,
  },
} satisfies Meta<typeof ChartTable>

export default meta

type Story = StoryObj<typeof meta>

export const Visible: Story = {
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole('table', {
      name: 'Filmes por década',
    })
    await expect(within(table).getByText('1.234')).toBeVisible()
  },
}

/** As the charts have it: read, not seen. */
export const Hidden: Story = {
  args: { visible: false },
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole('table', {
      name: 'Filmes por década',
    })
    const box = table.parentElement?.getBoundingClientRect()
    await expect(box?.width).toBeLessThanOrEqual(1)
  },
}
