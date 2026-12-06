// Her Estatísticas on her Perfil (#627): all time, a year with its
// Retrospectiva on the Perfil, nothing she may show, and the engine out.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { PublicStatsScreen } from './public-stats'
import { PUBLIC_EMPTY, PUBLIC_FULL, PUBLIC_YEAR } from './public-stats.fixture'

const meta = {
  component: PublicStatsScreen,
  parameters: { layout: 'fullscreen', axe: true },
  args: { handle: 'bruno', page: PUBLIC_FULL },
} satisfies Meta<typeof PublicStatsScreen>

export default meta

type Story = StoryObj<typeof meta>

export const AllTime: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('412')).toBeVisible()
    await expect(canvas.getByRole('link', { name: '← Bruno' })).toHaveAttribute(
      'href',
      '/u/bruno',
    )
    await expect(canvas.getByRole('link', { name: '2024' })).toHaveAttribute(
      'href',
      '/u/bruno/estatisticas?ano=2024',
    )
    await expect(canvas.queryByText(/watchlist/i)).toBeNull()
  },
}

export const AYear: Story = {
  args: { page: PUBLIC_YEAR },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('link', { name: 'Retrospectiva de 2025 →' }),
    ).toHaveAttribute('href', '/u/bruno/retrospectiva/2025')
  },
}

export const NothingToShow: Story = {
  args: { handle: 'iara', page: PUBLIC_EMPTY },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText('Iara ainda não tem nenhum filme visto.'),
    ).toBeVisible()
    await expect(canvas.queryByRole('link', { name: 'Importar' })).toBeNull()
  },
}

export const Unavailable: Story = { args: { page: null } }
