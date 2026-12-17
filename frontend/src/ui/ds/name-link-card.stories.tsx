import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import farol from '../fixture-posters/tt9000101.svg?url'
import milagres from '../fixture-posters/tt9000601.svg?url'
import { NameLinkCard } from './name-link-card'
import { dark, light } from './theme-decorators'

// The name page's link preview (#1996, map #1993): a name with TMDB's photo, one without (her initials), and a name
// too long for the line, with a poster that did not come.

/** A fixture's poster in place of TMDB's photo, which a story never
 * fetches: the circle shows its middle. */
const PHOTO = farol

const meta = {
  title: 'Design system/Link card/Name',
  component: NameLinkCard,
  parameters: { axe: true },
  args: {
    name: 'Rita Lobo',
    photo: PHOTO,
    role: 'Elenco · 4 filmes',
    films: [
      { id: 'tt9000101', title: 'O Farol de Areia', poster: farol },
      { id: 'tt9000601', title: 'Milagres de Domingo', poster: milagres },
      { id: 'tt9000301', title: 'Cais', poster: null },
    ],
    description:
      'No elenco de O Farol de Areia, Milagres de Domingo e Cais · 4 filmes',
  },
  decorators: [dark],
} satisfies Meta<typeof NameLinkCard>

export default meta

type Story = StoryObj<typeof meta>

/** Her photo in the circle, her role and her three most-voted films. */
export const WithPhoto: Story = {
  play: async ({ canvasElement, args }) => {
    const card = within(canvasElement).getByRole('img', {
      name: `Rita Lobo: ${args.description}`,
    })
    await expect(card).toHaveAttribute('viewBox', '0 0 1200 630')
    const images = [...card.querySelectorAll('image')]
    await expect(images.map((image) => image.getAttribute('href'))).toEqual([
      PHOTO,
      farol,
      milagres,
    ])
    await expect(images[0]).toHaveAttribute(
      'clip-path',
      'url(#name-card-photo)',
    )
    // The poster that did not come shows its spine with the initial.
    await expect(
      [...card.querySelectorAll('text')].some((t) => t.textContent === 'C'),
    ).toBe(true)
  },
}

/** No photo on TMDB: her initials in the circle. */
export const WithoutPhoto: Story = {
  args: {
    name: 'Helena Prado',
    photo: null,
    role: 'Direção · 9 filmes',
    description:
      'Direção de O Farol de Areia, Milagres de Domingo e Cais · 9 filmes',
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img')
    const texts = [...card.querySelectorAll('text')].map((t) => t.textContent)
    await expect(texts).toContain('HP')
    await expect(texts).toContain('DIREÇÃO · 9 FILMES')
    await expect(
      [...card.querySelectorAll('image')].map((i) => i.getAttribute('href')),
    ).not.toContain(null)
  },
}

/** A name too long for the line is cut before the edge. */
export const LongName: Story = {
  args: {
    name: 'Maria Antonieta de Albuquerque Cavalcanti Bittencourt da Silveira',
    photo: null,
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img')
    const name = [...card.querySelectorAll('text')].find((t) =>
      t.textContent?.startsWith('Maria'),
    )
    await expect(name?.textContent).toMatch(/…$/)
    await expect(name!.getBBox().x + name!.getBBox().width).toBeLessThan(1200)
  },
}

/** The same card on a light page: it stays the dark room. */
export const OnALightPage: Story = { decorators: [light] }
