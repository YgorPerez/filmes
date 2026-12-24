import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ListLinkCard } from './list-link-card'
import { dark } from './theme-decorators'

// The link preview of a public Lista (#1999, map #1993), with the props the server draws it from: a numbered Lista,
// each poster with its place, and one that is not, with a title too long for the line. The posters are the spines a
// poster that did not come shows: the stories run without TMDB.

const FILMS = [
  'Cais 2',
  'Sal e Ferrugem',
  'Deserto Branco',
  'Pequenos Milagres',
  'O Farol de Areia',
].map((title, i) => ({ id: `tt900010${i}`, title, poster: null }))

const meta = {
  title: 'Design system/Link card/Lista',
  component: ListLinkCard,
  parameters: { axe: true },
  args: {
    title: 'Noites de chuva',
    owner: 'Uma Lista de Ana Ruiz',
    count: '12 títulos, numerada',
    ranked: true,
    films: FILMS,
    label: 'Noites de chuva: Uma Lista de Ana Ruiz · 12 títulos, numerada',
  },
  decorators: [dark],
} satisfies Meta<typeof ListLinkCard>

export default meta

type Story = StoryObj<typeof meta>

/** The texts of the card. */
const texts = (card: Element) =>
  [...card.querySelectorAll('text')].map((text) => text.textContent ?? '')

/** A numbered Lista: its first five posters, each with its place. */
export const Ranked: Story = {
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: /^Noites de chuva: /u,
    })
    await expect(card).toHaveAttribute('viewBox', '0 0 1200 630')
    await expect(card.querySelectorAll('rect[rx="6"]')).toHaveLength(5)
    await expect(texts(card)).toEqual(
      expect.arrayContaining([
        '1',
        '2',
        '3',
        '4',
        '5',
        'Uma Lista de Ana Ruiz',
      ]),
    )
  },
}

/** A Lista that is not numbered, with a long title: no place on the
 * posters, and the title cut inside the card. */
export const Unranked: Story = {
  args: {
    title:
      'Os filmes que a gente viu no sítio da vó naquele verão em que choveu todos os dias sem parar',
    ranked: false,
    count: '3 títulos',
    films: FILMS.slice(0, 3),
    label:
      'Os filmes que a gente viu no sítio: Uma Lista de Ana Ruiz · 3 títulos',
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: /^Os filmes que a gente viu no sítio: /u,
    })
    await expect(card.querySelectorAll('rect[rx="6"]')).toHaveLength(3)
    await expect(texts(card)).not.toContain('1')
    await expect(texts(card).some((text) => text.endsWith('…'))).toBe(true)
  },
}
