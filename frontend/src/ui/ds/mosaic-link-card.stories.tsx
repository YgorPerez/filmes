import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { MosaicLinkCard } from './mosaic-link-card'
import { dark } from './theme-decorators'

// The link preview of a page of posters (#2064, map #2059), with the props the server draws it from: Explorar with no
// filter, a filtered one with few films and a long title, and Lançamentos' title. The posters are the spines a poster
// that did not come shows: the stories run without TMDB.

const FILMS = [
  'Cais 2',
  'Sal e Ferrugem',
  'Deserto Branco',
  'Pequenos Milagres',
  'O Farol de Areia',
  'Vila Serena',
  'As Horas Lentas',
  'Maré Baixa',
  'Quermesse',
  'Fronteira',
  'Escrever Cartas',
  'Kubo',
  'Um filme a mais',
].map((title, i) => ({
  id: `tt90002${String(i).padStart(2, '0')}`,
  title,
  poster: null,
}))

const meta = {
  title: 'Design system/Link card/Mosaico',
  component: MosaicLinkCard,
  parameters: { axe: true },
  args: {
    title: 'Explorar o Catálogo',
    subtitle: '1.234 filmes, dos mais votados',
    films: FILMS,
    label:
      'Explorar o Catálogo: Todo o Catálogo do Finder, dos filmes mais votados aos menos votados.',
  },
  decorators: [dark],
} satisfies Meta<typeof MosaicLinkCard>

export default meta

type Story = StoryObj<typeof meta>

/** The texts of the card. */
const texts = (card: Element) =>
  [...card.querySelectorAll('text')].map((text) => text.textContent ?? '')

/** Explorar with no filter: a full wall of twelve posters. */
export const Catalog: Story = {
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: /^Explorar o Catálogo: /u,
    })
    await expect(card).toHaveAttribute('viewBox', '0 0 1200 630')
    await expect(card.querySelectorAll('rect[rx="6"]')).toHaveLength(12)
    // The title in two lines, the subtitle in one.
    await expect(texts(card)).toEqual(
      expect.arrayContaining([
        'Explorar o',
        'Catálogo',
        '1.234 filmes, dos mais votados',
      ]),
    )
  },
}

/** A filter that leaves three films, with a title too long for three
 * lines: a row of three, and the title cut. A film without a poster
 * shows its title. */
export const FewFilms: Story = {
  args: {
    title:
      'Terror, Ficção científica, Suspense, Mistério e Faroeste dos anos 70, 80 e 90',
    subtitle: '3 filmes no Catálogo, com “farol” no título, dos mais votados',
    films: FILMS.slice(0, 3),
    label: 'Terror no Finder: 3 filmes',
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: /^Terror no Finder: /u,
    })
    await expect(card.querySelectorAll('rect[rx="6"]')).toHaveLength(3)
    await expect(texts(card).some((text) => text.endsWith('…'))).toBe(true)
  },
}

/** One film: a single big poster, centred on the right. */
export const OnePoster: Story = {
  args: {
    title: 'Busca por “farol”',
    subtitle: '1 filme, dos mais votados',
    films: FILMS.slice(0, 1),
    label: 'Busca por “farol” no Finder: 1 filme',
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: /^Busca por “farol” no Finder: /u,
    })
    const posters = card.querySelectorAll('rect[rx="6"]')
    await expect(posters).toHaveLength(1)
    await expect(Number(posters[0]?.getAttribute('height'))).toBeGreaterThan(
      400,
    )
  },
}

/** Five films: the even grid of four, two by two, with no hole. */
export const FivePosters: Story = {
  args: {
    title: 'Terror dos anos 30',
    subtitle: '5 filmes, dos mais votados',
    films: FILMS.slice(0, 5),
    label: 'Terror dos anos 30 no Finder: 5 filmes',
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: /^Terror dos anos 30 no Finder: /u,
    })
    await expect(card.querySelectorAll('rect[rx="6"]')).toHaveLength(4)
  },
}

/** Lançamentos' card (#2065): the same wall under its own title. */
export const InCinemas: Story = {
  args: {
    title: 'Nos cinemas agora',
    subtitle: 'O que estreou e o que está chegando',
    label: 'Nos cinemas agora: O que estreou e o que está chegando',
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: /^Nos cinemas agora: /u,
    })
    await expect(texts(card)).toEqual(
      expect.arrayContaining(['Nos cinemas', 'agora']),
    )
  },
}
