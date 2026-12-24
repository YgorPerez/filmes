import type { Meta, StoryObj } from '@storybook/react-vite'
import { ClaimKeeper } from '../login'
import { ROSA_CLAIM } from './people-samples.fixture'
import { onScreen } from './screen.fixture'

// `/pessoas/rosa/entregar`, Rosa's Link de reivindicação (#521): Bruno, who
// keeps her, makes the link that hands her to her own Google account.

export default {
  title: 'Screens/PessoaEntregar',
  component: ClaimKeeper,
  ...onScreen('/pessoas/rosa/entregar'),
  args: { slug: 'rosa', page: ROSA_CLAIM },
} satisfies Meta<typeof ClaimKeeper>

export const Web: StoryObj<typeof ClaimKeeper> = {}
