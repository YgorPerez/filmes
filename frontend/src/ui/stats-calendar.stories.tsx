// The calendar of the Estatísticas (#621): a year, with its days, months
// and weeks, under their titles, all time, by year, and a streak of one
// day (#927).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { CalendarSlip } from './stats-calendar'
import { FULL, YEAR } from './stats.fixture'

const meta = {
  component: CalendarSlip,
  parameters: { layout: 'padded', axe: true },
  args: { calendar: YEAR.stats.calendar, year: 2025 },
} satisfies Meta<typeof CalendarSlip>

export default meta

type Story = StoryObj<typeof meta>

export const AYear: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('lançados em 2025')).toBeVisible()
    // Every chart has its title in view (#927).
    await expect(canvas.getAllByText('Filmes por mês')[0]).toBeVisible()
  },
}

export const AllTime: Story = {
  args: { calendar: FULL.stats.calendar, year: null },
}

export const OneDayStreak: Story = {
  args: {
    calendar: {
      ...FULL.stats.calendar,
      streak: { weeks: 1, start: '2024-01-10', end: '2024-01-10' },
    },
    year: null,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText(
        'A maior sequência de semanas com filme: 1 semana (10 de jan. de 2024).',
      ),
    ).toBeVisible()
  },
}
