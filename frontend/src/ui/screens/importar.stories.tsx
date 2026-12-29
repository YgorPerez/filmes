import type { Meta, StoryObj } from '@storybook/react-vite'
import { PersonImportsScreen } from '../people'
import { IMPORTS } from './imports.fixture'
import { onScreen } from './screen.fixture'

// `/meu-gosto/importar`, Bruno's own imports: what his Letterboxd brought
// in, then a row per source. The Sagas picker reads its cards from the
// server, which no story has, so it is left out.

export default {
  title: 'Screens/Importar',
  component: PersonImportsScreen,
  ...onScreen('/meu-gosto/importar'),
  args: { slug: 'bruno', page: IMPORTS },
} satisfies Meta<typeof PersonImportsScreen>

export const SimklBackup: StoryObj<typeof PersonImportsScreen> = {
  args: {
    done: {
      notice: 'simkl',
      facts: 0,
      ratings: 0,
      seen: 0,
      shows: 2,
      episodes: 4,
      adult: 1,
    },
  },
}

/** She is at MyAnimeList for its file, and comes back to this (#5146). */
export const MyAnimeList: StoryObj<typeof PersonImportsScreen> = {
  args: { opened: 'myanimelist' },
}

export const Web: StoryObj<typeof PersonImportsScreen> = {}

/** While she may connect her Simkl (#4197), it has a row of its own. */
export const WithSimkl: StoryObj<typeof PersonImportsScreen> = {
  args: {
    page: { ...IMPORTS, services: [{ service: 'simkl', connected: false }] },
  },
}
