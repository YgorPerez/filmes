// Curtidas and comments under an item (#602): what Carla sees after she
// commented, a refusal, and nobody logged in.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Reactions } from './reactions'
import { REACTIONS_DATA } from './reactions.fixture'

const meta = {
  component: Reactions,
  args: { data: REACTIONS_DATA, back: '/u/ana/diario/2026-11-20-1' },
} satisfies Meta<typeof Reactions>

export default meta

type Story = StoryObj<typeof meta>

export const Commented: Story = { args: { answer: 'comentado' } }

export const Refused: Story = { args: { answer: 'pedido' } }

export const SignedOut: Story = {
  args: { data: { ...REACTIONS_DATA, viewer: null, hearted: false } },
}
