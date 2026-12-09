// Her Favoritos on the Perfil (#1174): four in her order, on the
// poster-less card (the screens bring the TMDB's art); and one alone.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ProfileFavorites } from './profile-favorites'

const FAVORITES = [
  { film: 'tt9000101', title: 'O Farol de Areia', year: 2012 },
  { film: 'tt9000102', title: 'Maré Baixa', year: 2015 },
  { film: 'tt9000103', title: 'Cidade de Vidro', year: 2018 },
  { film: 'tt9000104', title: 'As Horas Lentas', year: null },
].map((favorite) => ({ ...favorite, poster: null }))

const meta = {
  component: ProfileFavorites,
  parameters: { tapTargets: true },
  args: { favorites: FAVORITES },
  decorators: [
    (Story) => (
      <div className="max-w-[720px] bg-canvas p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProfileFavorites>

export default meta

type Story = StoryObj<typeof meta>

export const Four: Story = {
  play: async ({ canvasElement }) => {
    const block = within(canvasElement)
    await expect(
      block.getByRole('heading', { name: 'Favoritos' }),
    ).toBeVisible()
    const links = block.getAllByRole('link')
    await expect(links).toHaveLength(4)
    await expect(links[0]).toHaveAttribute('href', '/filme/tt9000101')
    await expect(links[0]).toHaveTextContent('O Farol de Areia (2012)')
    await expect(links[3]).toHaveTextContent('As Horas Lentas')
  },
}

export const One: Story = { args: { favorites: FAVORITES.slice(0, 1) } }

/** No Favorito, no block. */
export const None: Story = {
  args: { favorites: [] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.textContent).toBe('')
  },
}
