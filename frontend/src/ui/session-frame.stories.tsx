// The Hoje screens' frame: the room, the column and the way back.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { SessionFrame } from './session-frame'

const meta = {
  component: SessionFrame,
  args: {
    back: 'Sessões',
    backTo: '/sessoes',
    children: (
      <>
        <h1 className="text-display font-stretch-condensed">Nova Sessão</h1>
        <p className="text-body-m text-fg-2">O conteúdo da tela vem aqui.</p>
      </>
    ),
  },
} satisfies Meta<typeof SessionFrame>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
