// Columns (#611): films per month fit; films per week scroll sideways.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Columns } from './columns'

const MONTHS = [
  ['jan', 4],
  ['fev', 7],
  ['mar', 0],
  ['abr', 12],
  ['mai', 9],
  ['jun', 3],
  ['jul', 15],
  ['ago', 6],
  ['set', 2],
  ['out', 8],
  ['nov', 11],
  ['dez', 5],
] as const

const meta = {
  component: Columns,
  parameters: { axe: true },
  args: {
    caption: 'Filmes por mês',
    head: ['Mês', 'Filmes'],
    items: MONTHS.map(([label, value]) => ({ label, value })),
  },
} satisfies Meta<typeof Columns>

export default meta

type Story = StoryObj<typeof meta>

export const ByMonth: Story = {
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole('table', {
      name: 'Filmes por mês',
    })
    await expect(within(table).getAllByRole('row')).toHaveLength(13)
  },
}

/** 52 weeks: wider than a phone, and than a laptop, so they scroll. */
export const ByWeek: Story = {
  args: {
    caption: 'Filmes por semana',
    head: ['Semana', 'Filmes'],
    items: Array.from({ length: 52 }, (_, index) => ({
      label: String(index + 1),
      value: (index * 7) % 5,
    })),
  },
  play: async ({ canvasElement }) => {
    const region = within(canvasElement).getByRole('region', {
      name: 'Filmes por semana',
    })
    await expect(region.scrollWidth).toBeGreaterThan(region.clientWidth)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth,
    )
  },
}
