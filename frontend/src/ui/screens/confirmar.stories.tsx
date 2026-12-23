import type { Meta, StoryObj } from '@storybook/react-vite'
import { GoogleWait } from '../google-wait'
import { onScreen } from './screen.fixture'

// `/confirmar` (#3203): Google again before deleting or handing over, in the
// login's own bar.

export default {
  title: 'Screens/Confirmar',
  component: GoogleWait,
  ...onScreen('/confirmar', 'none'),
  args: {
    page: {
      id: 'pedido',
      person: 'bruno',
      name: 'Bruno',
      deed: { kind: 'household', name: 'Casa do Bruno' },
      back: '/casas/casa-do-bruno',
    },
  },
} satisfies Meta<typeof GoogleWait>

type Story = StoryObj<typeof GoogleWait>

export const Web: Story = {}

export const AnotherAccount: Story = { args: { refusal: 'conta' } }

export const Over: Story = { args: { page: null, refusal: 'expirou' } }
