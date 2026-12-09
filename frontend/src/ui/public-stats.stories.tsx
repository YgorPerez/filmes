// Her Estatísticas on her Perfil (#627): all time, a year with its
// Retrospectiva on the Perfil, nothing she may show, and the engine out.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { PublicStatsScreen } from './public-stats'
import { PUBLIC_EMPTY, PUBLIC_FULL, PUBLIC_YEAR } from './public-stats.fixture'
import { BRUNO_SHOWS } from './stats.fixture'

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
    await expect(canvas.getByRole('link', { name: 'Bruno' })).toHaveAttribute(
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

/** A year she has nothing to show of. */
export const NothingInAYear: Story = {
  args: { handle: 'iara', page: { ...PUBLIC_EMPTY, period: { year: 2024 } } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Iara não tem nenhum filme visto com data em 2024.',
      ),
    ).toBeVisible()
  },
}

/** Her shows on the Perfil (#629). */
export const Shows: Story = {
  args: { page: { ...PUBLIC_FULL, shows: BRUNO_SHOWS }, kind: 'shows' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: 'Séries' })).toHaveAttribute(
      'href',
      '/u/bruno/estatisticas?tipo=series',
    )
    await expect(canvas.getByText('Vila Serena')).toBeVisible()
  },
}

export const Unavailable: Story = {
  args: { page: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert').textContent).toBe(
      'Não deu para ler as estatísticas agora. Tente de novo daqui a pouco.',
    )
  },
}
