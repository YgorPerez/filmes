import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import farol from '../fixture-posters/tt9000101.svg?url'
import milagres from '../fixture-posters/tt9000601.svg?url'
import {
  BarList,
  Histogram,
  HistogramPair,
  LineChart,
  CalendarHeat,
} from './bar-list'
import { ChartTable, StatTile } from './stat-tile'

export default { title: 'Design system/BarList' } satisfies Meta

// A ranking (#611): people with links, and films with their tapes.

const barListMeta = {
  component: BarList,
  parameters: { axe: true, tapTargets: true },
  args: {
    caption: 'Diretores mais vistos',
    items: [
      { label: 'Helena Prado', value: 12, href: '#helena' },
      { label: 'Rui Lobo', value: 7, href: '#rui' },
      { label: 'Ana Beatriz Vasconcelos de Albuquerque', value: 3 },
      { label: 'Teo Matos', value: 1 },
    ],
  },
} satisfies Meta<typeof BarList>

type BarListStory = StoryObj<typeof barListMeta>

export const BarListPeople: BarListStory = {
  render: (args) => <barListMeta.component {...args} />,
  parameters: barListMeta.parameters,
  args: barListMeta.args,
  play: async ({ canvasElement }) => {
    const list = within(canvasElement).getByRole('list', {
      name: 'Diretores mais vistos',
    })
    await expect(within(list).getAllByRole('listitem')).toHaveLength(4)
    await expect(
      within(list).getByRole('link', { name: 'Helena Prado' }),
    ).toBeVisible()
  },
}

/** Films, each with its tape; one without a poster shows its initial. */
export const BarListFilms: BarListStory = {
  render: (args) => <barListMeta.component {...args} />,
  parameters: barListMeta.parameters,
  args: {
    ...barListMeta.args,
    caption: 'Filmes mais Trocados',
    items: [
      { label: 'O Farol de Areia', value: 5, poster: farol },
      { label: 'Milagres de Domingo', value: 4, poster: milagres },
      { label: 'Quermesse', value: 2, poster: null },
    ],
  },
}

/** Hers beside another's (#622): the bars in her colour. */
export const BarListInHerColour: BarListStory = {
  render: (args) => <barListMeta.component {...args} />,
  parameters: barListMeta.parameters,
  args: { ...barListMeta.args, color: 2 },
}

// How her Notas spread from 1 to 10 (#611).

const histogramMeta = {
  component: Histogram,
  parameters: { axe: true },
  args: { caption: 'Notas', counts: [1, 0, 2, 4, 9, 18, 40, 52, 31, 12] },
} satisfies Meta<typeof Histogram>

type HistogramStory = StoryObj<typeof histogramMeta>

export const HistogramRatings: HistogramStory = {
  render: (args) => <histogramMeta.component {...args} />,
  parameters: histogramMeta.parameters,
  args: histogramMeta.args,
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole('table', { name: 'Notas' })
    await expect(within(table).getAllByRole('row')).toHaveLength(11)
  },
}

/** Nothing rated yet: ten empty columns, still labelled. */
export const HistogramEmpty: HistogramStory = {
  render: (args) => <histogramMeta.component {...args} />,
  parameters: histogramMeta.parameters,
  args: { ...histogramMeta.args, counts: [] },
}

// Two Pessoas' Notas from 1 to 10, side by side (#622).

const histogramPairMeta = {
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

type HistogramPairStory = StoryObj<typeof histogramPairMeta>

export const HistogramPairPair: HistogramPairStory = {
  render: (args) => <histogramPairMeta.component {...args} />,
  parameters: histogramPairMeta.parameters,
  args: histogramPairMeta.args,
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole('table', {
      name: 'Notas de Bruno e Quim',
    })
    await expect(within(table).getAllByRole('row')).toHaveLength(11)
  },
}

/** One of them has no Notas: her columns stay flat, 0% in the table. */
export const HistogramPairOneEmpty: HistogramPairStory = {
  render: (args) => <histogramPairMeta.component {...args} />,
  parameters: histogramPairMeta.parameters,
  args: {
    ...histogramPairMeta.args,
    series: [
      {
        person: { color: 1, initial: 'B', name: 'Bruno' },
        counts: [1, 0, 2, 4, 9, 18, 40, 52, 31, 12],
      },
      { person: { color: 2, initial: 'Q', name: 'Quim' }, counts: [] },
    ],
  },
}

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

// A line per Presente (#611): Satisfação over the last Sessions.

const person = (color: number, name: string) => ({
  color,
  initial: name[0] ?? '',
  name,
})

const lineChartMeta = {
  component: LineChart,
  parameters: { axe: true },
  args: {
    caption: 'Satisfação nas últimas Sessões',
    head: 'Sessão',
    labels: ['12/9', '26/9', '10/10', '24/10', '7/11', '21/11', '5/12'],
    max: 1,
    format: (value: number) => `${Math.round(value * 100)}%`,
    series: [
      {
        person: person(1, 'Bruno'),
        values: [0.6, 0.7, 0.65, null, 0.8, 0.9, 0.85],
      },
      {
        person: person(2, 'Vera'),
        values: [0.9, 0.85, 0.7, 0.6, 0.55, 0.7, 0.75],
      },
      {
        person: person(3, 'Iara'),
        values: [null, null, 0.4, 0.5, 0.45, 0.6, 0.5],
      },
    ],
  },
} satisfies Meta<typeof LineChart>

type LineChartStory = StoryObj<typeof lineChartMeta>

export const LineChartSatisfaction: LineChartStory = {
  render: (args) => <lineChartMeta.component {...args} />,
  parameters: lineChartMeta.parameters,
  args: lineChartMeta.args,
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole('table', {
      name: 'Satisfação nas últimas Sessões',
    })
    await expect(within(table).getAllByText('90%')).toHaveLength(2)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth,
    )
  },
}

/** One Presente, one point: her initial alone. */
export const LineChartOnePoint: LineChartStory = {
  render: (args) => <lineChartMeta.component {...args} />,
  parameters: lineChartMeta.parameters,
  args: {
    ...lineChartMeta.args,
    labels: ['5/12'],
    series: [{ person: person(4, 'Quim'), values: [0.5] }],
  },
}

// A year of Assistidas as a calendar (#611).

/** Some days of 2026 with one to five films. */
const DAYS = Array.from({ length: 120 }, (_, index) => {
  const day = new Date(Date.UTC(2026, 0, 1 + ((index * 37) % 365)))
  return { date: day.toISOString().slice(0, 10), count: (index % 5) + 1 }
})

const calendarHeatMeta = {
  component: CalendarHeat,
  parameters: { axe: true },
  args: { caption: 'Assistidas em 2026', year: 2026, days: DAYS },
} satisfies Meta<typeof CalendarHeat>

type CalendarHeatStory = StoryObj<typeof calendarHeatMeta>

export const CalendarHeatYear: CalendarHeatStory = {
  render: (args) => <calendarHeatMeta.component {...args} />,
  parameters: calendarHeatMeta.parameters,
  args: calendarHeatMeta.args,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const table = canvas.getByRole('table', { name: 'Assistidas em 2026' })
    await expect(within(table).getAllByRole('row')).toHaveLength(
      new Set(DAYS.map((day) => day.date)).size + 1,
    )
    // 53 weeks scroll inside the calendar, never the page.
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth,
    )
  },
}

/** A year with nothing: every day empty, the table only its head. */
export const CalendarHeatEmpty: CalendarHeatStory = {
  render: (args) => <calendarHeatMeta.component {...args} />,
  parameters: calendarHeatMeta.parameters,
  args: { ...calendarHeatMeta.args, days: [] },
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
    <div className="grid grid-cols-2 gap-sm sm:grid-cols-4">
      <StatTile value={1234} label="filmes" />
      <StatTile value={2310} label="horas" />
      <StatTile value="7,4" label="nota média" />
      <StatTile value="12 semanas" label="maior sequência" />
    </div>
  ),
}
