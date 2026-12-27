import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import farolBackdrop from '../fixture-posters/tt9000101-backdrop.svg?url'
import white from '../fixture-posters/white.svg?url'
import { VisitorHome } from '../visitor-home'
import { onScreen } from './screen.fixture'
import { SAMPLE_CARDS } from './title-samples.fixture'

// `/` for whoever has no Conta (#2063, #2989), in the visitor's shell: a
// title's art with Entrar over it, an example of the Cartaz, the shelves.

const HERO = {
  id: SAMPLE_CARDS[0]!.id,
  title: SAMPLE_CARDS[0]!.title,
  year: 2019,
  backdrop: farolBackdrop,
}

const SHELVES = [
  {
    key: 'cinema' as const,
    title: 'Nos cinemas',
    slug: 'nos-cinemas',
    href: '/explorar?destaque=lancamentos&onde=cinema',
    total: SAMPLE_CARDS.length,
    films: SAMPLE_CARDS,
  },
  {
    key: 'openings' as const,
    title: 'Estreias de séries',
    slug: 'estreias',
    href: '/explorar?destaque=lancamentos&tipo=serie',
    total: SAMPLE_CARDS.length,
    films: SAMPLE_CARDS.map((film, i) => ({
      ...film,
      id: `tt940820${i}`,
      kind: 'show' as const,
      ...(i === 1 && { newSeason: 4 }),
    })),
  },
  {
    key: 'genre' as const,
    title: 'Comédia',
    slug: 'Comedy',
    href: '/explorar?genero=Comedy',
    total: 1200,
    films: SAMPLE_CARDS.toReversed(),
  },
]

export default {
  title: 'Screens/Início visitante',
  component: VisitorHome,
  ...onScreen('/', 'visitor'),
  args: { home: { hero: HERO, shelves: SHELVES } },
} satisfies Meta<typeof VisitorHome>

type Story = StoryObj<typeof VisitorHome>

/** Entrar and the art stand on the first screen, whatever it is. */
const firstScreen: Story['play'] = async ({ canvas, canvasElement }) => {
  const signIn = canvas.getByRole('main').querySelector('a')!
  await expect(signIn).toHaveTextContent('Entrar')
  await expect(signIn.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    canvasElement.ownerDocument.defaultView!.innerHeight,
  )
}

export const Web: Story = {
  play: async (context) => {
    await firstScreen(context)
    const { canvas } = context
    await expect(
      canvas.getByRole('link', { name: HERO.title }),
    ).toHaveAttribute('href', `/filme/${HERO.id}`)
    await expect(
      canvas.getByRole('link', { name: 'Ver o exemplo inteiro' }),
    ).toHaveAttribute('href', '/exemplo')
  },
}

/** The words read over a white picture. */
export const WebWhiteArt: Story = {
  args: { home: { hero: { ...HERO, backdrop: white }, shelves: SHELVES } },
  play: firstScreen,
}

/** No title has art: the Finder's F stands in its place. */
export const WebNoArt: Story = {
  args: { home: { hero: null, shelves: SHELVES } },
  play: firstScreen,
}

/** The Catálogo did not answer: the invitation still stands. */
export const WebNothing: Story = {
  args: { home: { hero: null, shelves: [] } },
  play: firstScreen,
}
