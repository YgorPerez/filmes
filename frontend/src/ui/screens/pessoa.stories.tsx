import type { Meta, StoryObj } from '@storybook/react-vite'
import { PersonScreen } from '../people'
import { IARA_PAGE } from './people-samples.fixture'
import { onScreen } from './screen.fixture'

// `/pessoas/iara`, another Pessoa's page as Bruno sees it (#273): how much
// the filmes knows of her, her Notas, Vetos and Compatibilidade.

export default {
  title: 'Screens/Pessoa',
  component: PersonScreen,
  ...onScreen('/pessoas/iara'),
  args: { slug: 'iara', page: IARA_PAGE, shows: null },
} satisfies Meta<typeof PersonScreen>

export const Web: StoryObj<typeof PersonScreen> = {}
