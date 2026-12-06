// Curtidas and comments under an item (#602): what Carla sees after she
// commented, a refusal, nobody logged in, and Denunciar on Beto's comment.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { CommentModeration } from './comment-moderation'
import { ModerationStatus } from './moderation-status'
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

/** Carla reported Beto's comment: the notice, and Denunciar on his only. */
export const Reported: Story = {
  args: {
    notice: <ModerationStatus notice="denunciado" />,
    moderation: (said) => (
      <CommentModeration
        said={said}
        owner={{ person: 'carla', admin: false }}
        back="/u/ana/diario/2026-11-20-1"
      />
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Denúncia enviada',
    )
    await expect(
      canvas.getAllByRole('button', { name: 'Denunciar' }),
    ).toHaveLength(1)
  },
}
