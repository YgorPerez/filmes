import type { Meta, StoryObj } from '@storybook/react-vite'
import { PersonExportScreen } from '../imports'
import { IARA_IMPORTS } from './people-samples.fixture'
import { onScreen } from './screen.fixture'

// `/pessoas/iara/levar`, Iara's Levar daqui (#1421): her Notas and Já
// vistos as files for other apps.

export default {
  title: 'Screens/PessoaLevar',
  component: PersonExportScreen,
  ...onScreen('/pessoas/iara/levar'),
  args: { slug: 'iara', page: IARA_IMPORTS },
} satisfies Meta<typeof PersonExportScreen>

export const Web: StoryObj<typeof PersonExportScreen> = {}
