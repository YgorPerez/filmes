import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { TitleLinkCard } from './title-link-card'
import { dark } from './theme-decorators'

// The link preview of a film's and a series' page (#1995, map #1993), with the props the server draws it from: a
// film, a series, a title too long for two lines, and a poster that did not come.

/** A stand-in poster: Storybook fetches nothing from TMDB. */
const POSTER = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="midnightblue"/><circle cx="100" cy="120" r="60" fill="goldenrod"/></svg>',
)}`

const FILM = {
  title: 'A Chegada',
  originalTitle: 'Arrival',
  facts: ['2016', '1h56'],
  ageRating: '10' as const,
  imdb: '7,9 IMDb',
  credit: 'Direção de Denis Villeneuve',
  poster: POSTER,
  label:
    'A Chegada: Quando doze naves alienígenas pousam pelo mundo, uma linguista é chamada para falar com elas.',
}

const meta = {
  title: 'Design system/Title link card',
  component: TitleLinkCard,
  parameters: { axe: true },
  args: FILM,
  decorators: [dark],
} satisfies Meta<typeof TitleLinkCard>

export default meta

type Story = StoryObj<typeof meta>

/** The texts of the card, by what they start with. */
const texts = (canvas: HTMLElement) =>
  [...within(canvas).getByRole('img').querySelectorAll('text, tspan')].map(
    (text) => text.textContent ?? '',
  )

/** A film: poster, titles, year and runtime after the seal, the IMDb and
 * the director. */
export const Film: Story = {
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', { name: FILM.label })
    await expect(card).toHaveAttribute('viewBox', '0 0 1200 630')
    await expect(card.querySelector('image')).not.toBeNull()
    const all = texts(canvasElement)
    for (const line of ['A Chegada', 'Arrival', '2016 · 1h56', '10'])
      await expect(all).toContain(line)
    await expect(all).toContain('7,9 IMDb')
    await expect(all).toContain('Direção de Denis Villeneuve')
  },
}

/** A series: its years and seasons, no original title. */
export const Series: Story = {
  args: {
    title: 'Vila Serena',
    originalTitle: null,
    facts: ['2019–2022', '3 temporadas'],
    ageRating: '14',
    imdb: '8,1 IMDb',
    credit: null,
    label: 'Vila Serena: 2019–2022 · 8,1 no IMDb',
  },
  play: async ({ canvasElement }) => {
    await expect(texts(canvasElement)).toContain('2019–2022 · 3 temporadas')
  },
}

/** A title too long for two lines is cut with "…" inside the card. */
export const LongTitle: Story = {
  args: {
    title:
      'O Fabuloso Destino de Amélie Poulain e Outras Histórias Muito Longas de Montmartre Contadas de Novo',
    originalTitle:
      'Le Fabuleux Destin d’Amélie Poulain et d’autres histoires très longues',
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img')
    const lines = [...card.querySelectorAll('tspan')]
    await expect(lines).toHaveLength(2)
    await expect(lines[1]?.textContent).toMatch(/…$/)
    for (const text of card.querySelectorAll('text, tspan'))
      await expect(
        (text as SVGGraphicsElement).getBBox().x +
          (text as SVGGraphicsElement).getBBox().width,
      ).toBeLessThan(1200)
  },
}

/** A poster that did not come: the spine with the initial. */
export const MissingPoster: Story = {
  args: { poster: null, ageRating: null, imdb: null },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img')
    await expect(card.querySelector('image')).toBeNull()
    await expect(texts(canvasElement)).toContain('A')
  },
}
