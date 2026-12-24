import type { Meta, StoryObj } from '@storybook/react-vite'
import { RatingScreen } from '../ratings'
import { onScreen } from './screen.fixture'

// `/meu-gosto/notas?filme=…`, Dar notas on one film: "Mudar" on Meu gosto
// opens Cidade de Deus, which Bruno gave a 9, to rate again. Without a film
// or a search the address goes to Explorar in rating mode (#1508).

export default {
  title: 'Screens/Notas',
  component: RatingScreen,
  ...onScreen('/meu-gosto/notas?filme=tt0317248'),
  args: {
    queue: { person: 'bruno', rated: 32, needed: 20, films: [] },
    search: null,
    film: 'tt0317248',
    picked: {
      id: 'tt0317248',
      title: 'Cidade de Deus',
      originalTitle: null,
      year: 2002,
      runtime: 130,
      directors: ['Fernando Meirelles', 'Kátia Lund'],
      poster: null,
      synopsis:
        'Buscapé cresce na Cidade de Deus e encontra na fotografia um jeito de contar o que vê.',
      attributions: [],
      kind: 'film',
      endYear: null,
      seasons: null,
    },
    rated: { tt0317248: 9 },
  },
} satisfies Meta<typeof RatingScreen>

export const Web: StoryObj<typeof RatingScreen> = {}
