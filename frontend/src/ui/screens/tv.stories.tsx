import type { Meta, StoryObj } from '@storybook/react-vite'
import { TvPairingScreen } from '../household'
import { HOUSEHOLDS } from './household-samples.fixture'
import { onScreen } from './screen.fixture'

// `/tv?codigo=…`, connecting the Finder TV (#2099): the code the TV shows,
// and the Casa it will play for.

export default {
  title: 'Screens/Tv',
  component: TvPairingScreen,
  ...onScreen('/tv?codigo=ABCDEFGH'),
  args: { households: HOUSEHOLDS, code: 'ABCDEFGH', error: undefined },
} satisfies Meta<typeof TvPairingScreen>

export const Web: StoryObj<typeof TvPairingScreen> = {}
