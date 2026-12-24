import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ProfileLinkCard } from './profile-link-card'
import { dark } from './theme-decorators'

// The link preview of a Perfil (#1999, map #1993), with the props the server draws it from: four Favoritos, one
// whose poster did not come (its spine), and none, where her name fills the room.

/** A stand-in poster: Storybook fetches nothing from TMDB. */
const POSTER = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="midnightblue"/><circle cx="100" cy="120" r="60" fill="goldenrod"/></svg>',
)}`

const FAVORITES = [
  { id: 'tt9000001', title: 'Cais 2', poster: POSTER },
  { id: 'tt9000002', title: 'Sal e Ferrugem', poster: POSTER },
  { id: 'tt9000003', title: 'Deserto Branco', poster: null },
  { id: 'tt9000004', title: 'Maré Baixa', poster: POSTER },
]

const SINCE = 'No Finder desde 3 mar 2026'

const meta = {
  title: 'Design system/Link card/Perfil',
  component: ProfileLinkCard,
  parameters: { axe: true },
  args: {
    name: 'Ana Ruiz',
    since: SINCE,
    favorites: FAVORITES,
    label: `Ana Ruiz: ${SINCE} · Favoritos: Cais 2, Sal e Ferrugem, Deserto Branco e Maré Baixa`,
  },
  decorators: [dark],
} satisfies Meta<typeof ProfileLinkCard>

export default meta

type Story = StoryObj<typeof meta>

/** Four Favoritos: her name, since when, and each poster in her order. */
export const FourFavorites: Story = {
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: /^Ana Ruiz: No Finder desde/u,
    })
    await expect(card).toHaveAttribute('viewBox', '0 0 1200 630')
    await expect(card.querySelectorAll('rect[rx="6"]')).toHaveLength(4)
    // The one with no poster shows its spine's initial.
    await expect(card.querySelectorAll('image')).toHaveLength(3)
    const texts = [...card.querySelectorAll('text')].map((t) => t.textContent)
    await expect(texts).toContain(SINCE)
    // The row stays inside the card.
    for (const rect of card.querySelectorAll('rect[rx="6"]'))
      await expect(
        Number(rect.getAttribute('x')) + Number(rect.getAttribute('width')),
      ).toBeLessThanOrEqual(1136)
  },
}

/** No Favorito: her name and since when, large, and no poster. */
export const NoFavorites: Story = {
  args: { favorites: [], label: `Ana Ruiz: ${SINCE}` },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: `Ana Ruiz: ${SINCE}`,
    })
    await expect(card.querySelectorAll('rect[rx="6"]')).toHaveLength(0)
    const texts = [...card.querySelectorAll('text')].map((t) => t.textContent)
    await expect(texts).toEqual(expect.arrayContaining(['Ana Ruiz', SINCE]))
  },
}
