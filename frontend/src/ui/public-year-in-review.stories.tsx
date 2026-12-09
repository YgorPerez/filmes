// Her Retrospectiva on her Perfil (#627): a full year without her
// Sessions, an empty year, and the engine out.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { PUBLIC_EMPTY_YEAR, PUBLIC_FULL_YEAR } from './public-stats.fixture'
import { PublicYearInReviewScreen } from './public-year-in-review'

const meta = {
  component: PublicYearInReviewScreen,
  parameters: { layout: 'fullscreen', axe: true },
  args: { handle: 'bruno', year: 2025, page: PUBLIC_FULL_YEAR },
} satisfies Meta<typeof PublicYearInReviewScreen>

export default meta

type Story = StoryObj<typeof meta>

export const FullYear: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'Retrospectiva de 2025 de Bruno' }),
    ).toBeVisible()
    await expect(canvas.queryByRole('region', { name: 'Sessões' })).toBeNull()
    await expect(
      canvas.getByRole('link', { name: 'Estatísticas' }),
    ).toHaveAttribute('href', '/u/bruno/estatisticas?ano=2025')
    await expect(
      canvas.getByRole('link', { name: 'Baixar imagem' }),
    ).toHaveAttribute(
      'href',
      '/u/bruno/retrospectiva/2025/imagem.png?formato=story',
    )
  },
}

export const EmptyYear: Story = {
  args: { handle: 'iara', page: PUBLIC_EMPTY_YEAR },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        /^Nenhum filme com data de quando Iara viu em 2025\./,
      ),
    ).toBeVisible()
  },
}

export const EmptyYearOfShows: Story = {
  args: { handle: 'iara', page: PUBLIC_EMPTY_YEAR, kind: 'shows' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Nenhum episódio com data de quando Iara viu em 2025.',
      ),
    ).toBeVisible()
  },
}

export const Unavailable: Story = {
  args: { page: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert').textContent).toBe(
      'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
    )
  },
}
