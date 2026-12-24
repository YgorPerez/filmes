import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { QueueScreen } from '../film-list'
import { onScreen } from './screen.fixture'

// `/meu-gosto/fila`, the resolution queue: a film of Bruno's Letterboxd the
// Catálogo did not find, with TMDB's two suggestions to tell apart, and the
// fold with the Catálogo's search.

export default {
  title: 'Screens/Fila',
  component: QueueScreen,
  ...onScreen('/meu-gosto/fila'),
  args: {
    viewer: 'bruno',
    queue: {
      names: { bruno: 'Bruno', lia: 'Lia' },
      attributions: [],
      items: [
        {
          id: 'fila-1',
          name: 'O Auto da Compadecida',
          year: 2000,
          reason: 'Não achamos no Catálogo',
          people: ['bruno', 'lia'],
          ratings: [
            { person: 'bruno', rating: 9, source: 'Letterboxd' },
            { person: 'lia', rating: 8, source: 'TV Time' },
          ],
          candidates: [
            {
              tmdb: '24000',
              title: 'O Auto da Compadecida',
              originalTitle: null,
              year: 2000,
              link: 'https://www.themoviedb.org/movie/24000',
              poster: null,
              overview:
                'João Grilo e Chicó tentam sobreviver no sertão nordestino com astúcia e muita lábia.',
              directors: ['Guel Arraes'],
              runtime: 104,
              countries: ['BR'],
              language: null,
            },
            {
              tmdb: '1078000',
              title: 'O Auto da Compadecida 2',
              originalTitle: null,
              year: 2024,
              link: 'https://www.themoviedb.org/movie/1078000',
              poster: null,
              overview:
                'Vinte anos depois, João Grilo volta a Taperoá e reencontra Chicó.',
              directors: ['Guel Arraes', 'Flávia Lacerda'],
              runtime: 100,
              countries: ['BR'],
              language: null,
            },
          ],
        },
      ],
    },
  },
} satisfies Meta<typeof QueueScreen>

/** The fold opens on the Catálogo's search, its field with the name. */
export const Web: StoryObj<typeof QueueScreen> = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByText('Buscar outro título'))
    await expect(await page.findByRole('combobox')).toHaveValue(
      'O Auto da Compadecida',
    )
  },
}
