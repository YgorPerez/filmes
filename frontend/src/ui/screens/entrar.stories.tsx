import type { Meta, StoryObj } from '@storybook/react-vite'
import { Login } from '../login'
import { onScreen } from './screen.fixture'

// `/entrar`, the login (#1175): the Google button and the way to the
// Finder's profiles, in its own bar.

export default {
  title: 'Screens/Entrar',
  component: Login,
  ...onScreen('/entrar', 'none'),
  args: { refusal: undefined, deleted: false, back: undefined },
} satisfies Meta<typeof Login>

export const Web: StoryObj<typeof Login> = {}
