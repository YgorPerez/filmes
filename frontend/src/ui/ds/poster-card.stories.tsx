import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { PosterCard, PosterCardSkeleton } from './poster-card'
import { SAMPLE_FILMS } from './sample-films'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Poster card',
  parameters: { axe: true, tapTargets: true },
  component: PosterCard,
  args: { film: SAMPLE_FILMS[2]!, href: '#filme', className: 'w-[120px]' },
  decorators: [light],
} satisfies Meta<typeof PosterCard>

export default meta

type Story = StoryObj<typeof meta>

export const Card: Story = {
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('link')
    await expect(card).toHaveTextContent('Ainda Estou Aqui')
    await expect(card).toHaveTextContent('previsto 8,9 para você')
  },
}

/** With how sure the Nota prevista is (#1702): "previsto 8,9 · 80%". */
export const WithConfidence: Story = {
  args: { film: { ...SAMPLE_FILMS[2]!, confidence: 0.8 } },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('link')
    await expect(card).toHaveTextContent('previsto 8,9 · 80%')
    await expect(card).toHaveTextContent(
      'previsto 8,9 para você, 80% de confiança',
    )
  },
}

export const WithSeal: Story = { args: { seal: 'Escolha do app' } }

/** A watched mark's Curtidas and comments on the poster's corner (#1681). */
export const WithBadge: Story = {
  args: { badge: '♥ 3', facts: '9 de 10' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('link')).toHaveTextContent(
      '♥ 3',
    )
  },
}

export const LongTitle: Story = { args: { film: SAMPLE_FILMS[12]! } }

/** Three across, as the grid at 390px, and their skeletons. */
export const GridDark: Story = {
  decorators: [dark],
  render: () => (
    <div className="grid grid-cols-3 gap-x-3 gap-y-5">
      {SAMPLE_FILMS.slice(0, 3).map((film, i) => (
        <PosterCard
          key={film.id}
          film={film}
          href="#"
          seal={i === 0 ? 'Novo' : undefined}
        />
      ))}
      <PosterCardSkeleton />
      <PosterCardSkeleton />
      <PosterCardSkeleton />
    </div>
  ),
}

/** A release out of the Catálogo: its date in place of the year, no link. */
export const NoLink: Story = {
  args: { href: undefined, facts: '12 de dez.' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.queryByRole('link')).toBeNull()
    await expect(page.getByText('12 de dez.')).toBeVisible()
  },
}
