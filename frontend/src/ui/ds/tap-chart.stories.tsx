import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import type { StatsBar, StatsView } from '@filmes/finder/stats-page'
import { TapChart } from './tap-chart'

// The charts of the Estatísticas whose parts open (#3193): twelve months, the days of a month, and
// two Pessoas side by side.

const bar = (
  key: string,
  label: string,
  name: string,
  n: number,
): StatsBar => ({
  key,
  label,
  value: n,
  caption: `${name}: ${n} títulos`,
  detail: null,
})

const viewOf = (id: StatsView['id'], bars: StatsBar[]): StatsView => ({
  id,
  label: 'Meses',
  bars,
  chosen: bars.toSorted((a, b) => b.value - a.value)[0]?.key ?? '',
  head: ['Quando', 'Títulos'],
  rows: bars.map((one) => [one.caption.split(':')[0] ?? '', one.value]),
})

const MONTHS = viewOf(
  'months',
  ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho'].map((name, i) =>
    bar(`month:0${i + 1}`, name.charAt(0), name, [6, 0, 21, 9, 4, 12][i] ?? 0),
  ),
)

const DAYS = viewOf('days', [
  bar('day:2025-10-31', '31', '31 de outubro', 1),
  bar('day:2025-11-02', '2', '2 de novembro', 4),
  bar('day:2025-11-15', '15', '15 de novembro', 1),
])

const WHO = [
  { key: 'ana', name: 'Você', color: 3, initial: 'A' },
  { key: 'rui', name: 'Rui', color: 5, initial: 'R' },
]

const night = (key: string, label: string, ana: number, rui: number | null) => {
  const parts = [ana, rui].map((value) => ({
    value,
    said: value === null ? 'sem reação' : `${value}%`,
  }))
  return {
    ...bar(`session:${key}`, label, label, ana),
    caption: `${label}: Você ${parts[0]?.said}, Rui ${parts[1]?.said}`,
    parts,
  }
}

const NIGHTS: StatsView = {
  ...viewOf('sessions', [
    night('s1', '8 mar', 50, null),
    night('s2', '2 nov', 72, 40),
    night('s3', '15 nov', 80, 64),
  ]),
  people: WHO,
  max: 100,
  chosen: 'session:s3',
  head: ['Sessão', 'Você', 'Rui'],
  rows: [
    ['8 mar', '50%', 'sem reação'],
    ['2 nov', '72%', '40%'],
    ['15 nov', '80%', '64%'],
  ],
}

function Chosen({ view, name }: { view: StatsView; name: string }) {
  const [chosen, setChosen] = useState(view.chosen)
  return (
    <>
      <TapChart view={view} name={name} chosen={chosen} onChoose={setChosen} />
      <p>{view.bars.find(({ key }) => key === chosen)?.caption}</p>
    </>
  )
}

export default {
  title: 'Design system/TapChart',
  component: Chosen,
  parameters: { axe: true },
} satisfies Meta<typeof Chosen>

/** The tallest is chosen; the arrows go to the next one with something,
 * and the table has every value. */
export const Months: StoryObj<typeof Chosen> = {
  args: { view: MONTHS, name: 'Quando você assistiu' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const march = canvas.getByRole('button', { name: 'Março: 21 títulos' })
    await expect(march).toHaveAttribute('aria-pressed', 'true')
    await expect(
      canvas.getByRole('button', { name: /Fevereiro/ }),
    ).toBeDisabled()
    march.focus()
    await userEvent.keyboard('{ArrowLeft}')
    await expect(canvas.getByText('Janeiro: 6 títulos')).toBeVisible()
    await expect(
      within(canvas.getByRole('table')).getAllByRole('row'),
    ).toHaveLength(7)
  },
}

/** Opens on the chosen day's month; the arrows of the head turn it. */
export const DaysOfAYear: StoryObj<typeof Chosen> = {
  args: { view: DAYS, name: 'Dias de 2025' },
  parameters: { tapTargets: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('novembro')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Mês anterior' }))
    await userEvent.click(
      canvas.getByRole('button', { name: '31 de outubro: 1 títulos' }),
    )
    await expect(canvas.getByText('31 de outubro: 1 títulos')).toBeVisible()
  },
}

/** Two Pessoas (#3196): each has her bar in her colour, and the table names
 * every value. */
export const SideBySide: StoryObj<typeof Chosen> = {
  args: { view: NIGHTS, name: 'Satisfação' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('15 nov: Você 80%, Rui 64%')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: /^8 mar/ }))
    await expect(
      canvas.getByText('8 mar: Você 50%, Rui sem reação'),
    ).toBeVisible()
    await expect(canvas.getByRole('table')).toHaveTextContent('Rui')
  },
}
