import type { Meta, StoryObj } from '@storybook/react-vite'
import { BlockedScreen } from '../profile'
import { onScreen } from './screen'
import { BLOCKED } from './social-samples'

// `/amigos/bloqueados`, whom Bruno blocks (#604, #993), each with
// Desbloquear.

export default {
  title: 'Screens/AmigosBloqueados',
  component: BlockedScreen,
  ...onScreen('/amigos/bloqueados'),
  args: { people: BLOCKED },
} satisfies Meta<typeof BlockedScreen>

export const Web: StoryObj<typeof BlockedScreen> = {}
