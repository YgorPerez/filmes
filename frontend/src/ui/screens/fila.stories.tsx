import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { QueueScreen } from '../film-list'
import { onScreen } from './screen.fixture'

// `/meu-gosto/fila`, the resolution queue: a film of Bruno's Letterboxd the
// Catálogo did not find, with TMDB's two suggestions to tell apart, and the
// Catálogo's search for its name already answered (a search the story
// started itself would ask the server, which no story has).

const QUERY = 'O Auto da Compadecida'

export default {
  title: 'Screens/Fila',
  component: QueueScreen,
  ...onScreen('/meu-gosto/fila'),
  args: {
    viewer: 'bruno',
    search: {
      item: 'fila-1',
      answer: {
        query: QUERY,
        found: {
          query: QUERY,
          films: [
            {
              id: 'tt0271383',
              title: QUERY,
              brTitle: QUERY,
              originalTitle: null,
              year: 2000,
              votes: 61000,
              rating: 8.6,
              directors: ['Guel Arraes'],
              exact: true,
            },
          ],
          shows: [],
          people: [],
          genres: [],
          series: [],
        },
      },
    },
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

/** The Catálogo's search is the combobox, drawn once its module comes. */
export const Web: StoryObj<typeof QueueScreen> = {
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('combobox'),
    ).toBeVisible()
  },
}
