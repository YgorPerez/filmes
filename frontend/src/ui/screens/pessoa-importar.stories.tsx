import type { Meta, StoryObj } from '@storybook/react-vite'
import { PersonImportsScreen } from '../people'
import { IARA_IMPORTS } from './people-samples.fixture'
import { onScreen } from './screen.fixture'

// `/pessoas/iara/importar`, Iara's imports under her page: where her Notas
// come from, one row per source, before anything came in.

export default {
  title: 'Screens/PessoaImportar',
  component: PersonImportsScreen,
  ...onScreen('/pessoas/iara/importar'),
  args: { slug: 'iara', page: IARA_IMPORTS },
} satisfies Meta<typeof PersonImportsScreen>

export const Web: StoryObj<typeof PersonImportsScreen> = {}
