// The calendar of the Estatísticas (#621): a year, with its days, months
// and weeks, and all time, by year.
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
  },
}

export const AllTime: Story = {
  args: { calendar: FULL.stats.calendar, year: null },
}
