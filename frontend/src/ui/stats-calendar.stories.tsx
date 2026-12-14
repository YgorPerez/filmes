// The calendar of the Estatísticas (#621): a year, with its days, months
// and weekdays, under their titles, all time, by year, a streak of one
// day (#927), and a bar opening its films (#1724).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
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

/** A year whose last films are in December (#1361): its last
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
    await expect(inView(canvasElement, 'Filmes por mês', 'dez.')).toBe(true)
    await expect(inView(canvasElement, 'Filmes por dia em 2025', 'dez.')).toBe(
      true,
    )
  },
}

/** A bar opens every film behind it (#1724): a plain link to a `#part`,
 * whose block the CSS shows; another bar's link swaps it, and "Fechar"
 * hides it again. */
export const OpenABar: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const block = () =>
      canvasElement.ownerDocument.getElementById('calendario-2025-02')!
    await expect(block()).not.toBeVisible()
    await userEvent.click(
      canvas.getByRole('link', { name: '3 filmes em fevereiro de 2025' }),
    )
    await expect(block()).toBeVisible()
    await expect(
      within(block()).getByRole('link', { name: 'Maré Baixa (2015)' }),
    ).toHaveAttribute('href', '/filme/tt0000002')
    // All its films, not the first 10 of a ranking.
    const january = () =>
      canvasElement.ownerDocument.getElementById('calendario-2025-01')!
    await userEvent.click(
      canvas.getByRole('link', { name: '14 filmes em janeiro de 2025' }),
    )
    await expect(
      within(january()).getByRole('link', { name: 'Filme 14 (2013)' }),
    ).toBeVisible()
    await expect(block()).not.toBeVisible()
    await userEvent.click(
      within(january()).getByRole('link', { name: 'Fechar' }),
    )
    await expect(january()).not.toBeVisible()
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
