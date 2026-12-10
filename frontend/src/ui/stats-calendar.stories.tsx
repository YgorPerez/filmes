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

/** Whether the text `label`, drawn inside the chart `name`, sits whole
 * inside the chart's scroller: what the eye sees without scrolling. */
const inView = (canvasElement: HTMLElement, name: string, label: string) => {
  const region = within(canvasElement).getByRole('region', { name })
  const mark = [...region.querySelectorAll('span, text')].find(
    (element) => element.textContent === label,
  )
  if (mark === undefined) return false
  const outer = region.getBoundingClientRect()
  const inner = mark.getBoundingClientRect()
  return inner.left >= outer.left - 1 && inner.right <= outer.right + 1
}

/** A year whose last films are in December (#1361): its last weeks and
 * months are in view on a phone and on the desktop, never cut by width. */
export const DecemberYear: Story = {
  args: {
    calendar: {
      ...YEAR.stats.calendar,
      months: [2, 0, 0, 0, 0, 0, 0, 0, 3, 4, 1, 1].map((viewings, i) => ({
        month: `2025-${String(i + 1).padStart(2, '0')}`,
        viewings,
      })),
      weeks: [
        { week: '2025-W02', viewings: 2 },
        { week: '2025-W38', viewings: 3 },
        { week: '2025-W42', viewings: 4 },
        { week: '2025-W47', viewings: 1 },
        { week: '2025-W52', viewings: 1 },
      ],
      days: [
        { date: '2025-01-08', viewings: 2 },
        { date: '2025-12-24', viewings: 1 },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    await expect(inView(canvasElement, 'Filmes por semana', '52')).toBe(true)
    await expect(inView(canvasElement, 'Filmes por mês', 'dez.')).toBe(true)
    await expect(inView(canvasElement, 'Filmes por dia em 2025', 'dez.')).toBe(
      true,
    )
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
        'A maior sequência de semanas com filme: 1 semana (10 jan 2024).',
      ),
    ).toBeVisible()
  },
}
