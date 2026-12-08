// The year tabs of the Estatísticas (#621): all time, a year with and
// without its Retrospectiva (#624), many years, and a year's tab keeping
// the kind (#629).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { StatsYearTabs } from './stats-tabs'

const meta = {
  component: StatsYearTabs,
  parameters: { layout: 'padded', axe: true },
  args: {
    slug: 'bruno',
    years: [2022, 2024, 2025],
    current: null,
    reviewYears: [2025, 2024, 2022],
  },
} satisfies Meta<typeof StatsYearTabs>

export default meta

type Story = StoryObj<typeof meta>

export const AllTime: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: 'Sempre' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  },
}

export const AYearWithItsRetrospectiva: Story = {
  args: { current: 2024 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('link', { name: 'Retrospectiva de 2024 →' }),
    ).toHaveAttribute('href', '/pessoas/bruno/retrospectiva/2024')
  },
}

export const AYearWithoutRetrospectiva: Story = {
  args: { current: 2025, reviewYears: [2024, 2022] },
}

export const ManyYears: Story = {
  args: {
    years: Array.from({ length: 14 }, (_, i) => 2012 + i),
    current: 2019,
  },
}

export const KeepingTheKind: Story = {
  args: { current: 2024, kind: 'shows' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: '2025' })).toHaveAttribute(
      'href',
      '/pessoas/bruno/estatisticas?ano=2025&tipo=series',
    )
  },
}
