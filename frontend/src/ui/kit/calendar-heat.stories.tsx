// A year of Assistidas as a calendar (#611).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { CalendarHeat } from './calendar-heat'

/** Some days of 2026 with one to five films. */
const DAYS = Array.from({ length: 120 }, (_, index) => {
  const day = new Date(Date.UTC(2026, 0, 1 + ((index * 37) % 365)))
  return { date: day.toISOString().slice(0, 10), count: (index % 5) + 1 }
})

const meta = {
  component: CalendarHeat,
  parameters: { axe: true },
  args: { caption: 'Assistidas em 2026', year: 2026, days: DAYS },
} satisfies Meta<typeof CalendarHeat>

export default meta

type Story = StoryObj<typeof meta>

export const Year: Story = {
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
export const Empty: Story = { args: { days: [] } }
