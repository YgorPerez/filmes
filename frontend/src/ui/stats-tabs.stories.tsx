// The year tabs of the Estatísticas (#621): all time, a year, many years.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { StatsYearTabs } from './stats-tabs'

const meta = {
  component: StatsYearTabs,
  parameters: { layout: 'padded', axe: true },
  args: { slug: 'bruno', years: [2022, 2024, 2025], current: null },
} satisfies Meta<typeof StatsYearTabs>

export default meta

type Story = StoryObj<typeof meta>

export const AllTime: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: 'Tudo' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  },
}

export const AYear: Story = { args: { current: 2024 } }

export const ManyYears: Story = {
  args: {
    years: Array.from({ length: 14 }, (_, i) => 2012 + i),
    current: 2019,
  },
}
