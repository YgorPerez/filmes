import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ChartTable, StatTile } from './stat-tile'

export default { title: 'Design system/StatTile' } satisfies Meta

// The table behind every chart (#611), shown to the eye here: a screen reader reads it in place of the drawing.

const chartTableMeta = {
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

type ChartTableStory = StoryObj<typeof chartTableMeta>

export const ChartTableVisible: ChartTableStory = {
  render: (args) => <chartTableMeta.component {...args} />,
  parameters: chartTableMeta.parameters,
  args: chartTableMeta.args,
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole('table', {
      name: 'Filmes por década',
    })
    await expect(within(table).getByText('1.234')).toBeVisible()
  },
}

/** As the charts have it: read, not seen. */
export const ChartTableHidden: ChartTableStory = {
  render: (args) => <chartTableMeta.component {...args} />,
  parameters: chartTableMeta.parameters,
  args: { ...chartTableMeta.args, visible: false },
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole('table', {
      name: 'Filmes por década',
    })
    const box = table.parentElement?.getBoundingClientRect()
    await expect(box?.width).toBeLessThanOrEqual(1)
  },
}

// A stat as a number and what it counts (#611), alone and in a row of four.

const statTileMeta = {
  component: StatTile,
  parameters: { axe: true },
  args: { value: 1234, label: 'filmes' },
} satisfies Meta<typeof StatTile>

type StatTileStory = StoryObj<typeof statTileMeta>

export const StatTileOne: StatTileStory = {
  render: (args) => <statTileMeta.component {...args} />,
  parameters: statTileMeta.parameters,
  args: statTileMeta.args,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('1.234')).toBeVisible()
  },
}

/** The top of a stats page: they wrap two by two on a phone. */
export const StatTileRow: StatTileStory = {
  parameters: statTileMeta.parameters,
  args: statTileMeta.args,
  render: () => (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <StatTile value={1234} label="filmes" />
      <StatTile value={2310} label="horas" />
      <StatTile value="7,4" label="nota média" />
      <StatTile value="12 semanas" label="maior sequência" />
    </div>
  ),
}
