// Denunciar and Bloquear on a Perfil (#604), as the Perfil page places
// them; nothing on her own Perfil or for nobody logged in.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ProfileModeration } from './profile-moderation'

const meta = {
  title: 'Moderação/No Perfil',
  component: ProfileModeration,
  args: { profile: { handle: 'beto', name: 'Beto' }, viewer: 'ana' },
} satisfies Meta<typeof ProfileModeration>
export default meta

type Story = StoryObj<typeof meta>

/** Someone else's Perfil: Bloquear asks first, and says what it does. */
export const OthersProfile: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: 'Denunciar' }),
    ).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Bloquear' }))
    const dialog = canvas.getByRole('dialog', { name: 'Bloquear Beto?' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveAccessibleDescription(
      /desbloquear, vá em Amigos, Bloqueados/,
    )
  },
}

/** Her own Perfil: nothing. */
export const OwnProfile: Story = {
  args: { viewer: 'beto' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryAllByRole('button')).toHaveLength(0)
  },
}

/** Nobody logged in: nothing. */
export const LoggedOut: Story = {
  args: { viewer: null },
  play: OwnProfile.play,
}
