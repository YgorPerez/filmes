import type { Meta, StoryObj } from '@storybook/react-vite'
import { CompareScreen } from '../stats-compare'
import { BRUNO_IARA } from './people-stats-samples.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/pessoas/bruno/comparar/iara`, Bruno's taste beside Iara's (#622), from a
// row of his Compatibilidade.

export default {
  title: 'Screens/PessoaComparar',
  component: CompareScreen,
  ...onScreen('/pessoas/bruno/comparar/iara'),
  args: {
    slug: STORY_OWNER.person,
    own: true,
    page: BRUNO_IARA,
    viewer: STORY_OWNER.person,
  },
} satisfies Meta<typeof CompareScreen>

export const Web: StoryObj<typeof CompareScreen> = {}
