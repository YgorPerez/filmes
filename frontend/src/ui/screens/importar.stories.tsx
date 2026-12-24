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

export const Web: StoryObj<typeof PersonImportsScreen> = {}
