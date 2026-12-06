// Denunciar and Ocultar on a Comentário público (#602, with #604's
// dialogs): another Pessoa reports it, an admin may also hide it, and its
// author sees nothing.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { CommentModeration } from './comment-moderation'
import { comment } from './reactions.fixture'

const meta = {
  title: 'Moderação/No comentário',
  component: CommentModeration,
  args: {
    said: comment(),
    owner: { person: 'carla', admin: false },
    back: '/u/ana/diario/2026-11-20-1',
  },
} satisfies Meta<typeof CommentModeration>
export default meta

type Story = StoryObj<typeof meta>

/** Someone else's comment: Denunciar, naming whose it is. */
export const Report: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('button', { name: 'Ocultar' })).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'Denunciar' }))
    await expect(
      canvas.getByRole('dialog', { name: 'Denunciar o comentário de Beto?' }),
    ).toBeVisible()
  },
}

/** An admin: Ocultar too, with the reason Beto will read. */
export const Admin: Story = {
  args: { owner: { person: 'dora', admin: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Ocultar' }))
    const dialog = canvas.getByRole('dialog', {
      name: 'Ocultar o comentário de Beto?',
    })
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveAccessibleDescription(/vê um aviso/)
  },
}

/** Her own comment: nothing. */
export const Own: Story = {
  args: { owner: { person: 'beto', admin: true } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryAllByRole('button')).toHaveLength(0)
  },
}
