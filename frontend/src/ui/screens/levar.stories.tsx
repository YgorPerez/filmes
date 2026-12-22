import type { Meta, StoryObj } from '@storybook/react-vite'
import { PersonExportScreen } from '../imports'
import { IMPORTS } from './imports.fixture'
import { onScreen } from './screen.fixture'

// `/meu-gosto/levar`, Levar daqui (#1421): Bruno's data for each app,
// with his Lista's Letterboxd CSV.

export default {
  title: 'Screens/Levar',
  component: PersonExportScreen,
  ...onScreen('/meu-gosto/levar'),
  args: { slug: 'bruno', page: IMPORTS },
} satisfies Meta<typeof PersonExportScreen>

export const Web: StoryObj<typeof PersonExportScreen> = {}
