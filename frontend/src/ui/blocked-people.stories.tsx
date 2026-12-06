// Bloqueados in Meu gosto (#604).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { BlockedPeople } from './blocked-people'
import { ModerationStatus } from './moderation-status'

const meta = {
  title: 'Moderação/Bloqueados',
  component: BlockedPeople,
  args: {
    people: [
      { handle: 'beto', name: 'Beto', since: '2026-11-20' },
      { handle: 'carla', name: 'Carla', since: '2025-03-02' },
    ],
  },
} satisfies Meta<typeof BlockedPeople>
export default meta

type Story = StoryObj<typeof meta>

/** Two Pessoas, each with Desbloquear, after a Bloquear. */
export const Two: Story = {
  args: { children: <ModerationStatus notice="bloqueado" /> },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Perfil bloqueado.',
    )
    await expect(
      canvas.getByRole('button', { name: 'Desbloquear Carla' }),
    ).toBeVisible()
    await expect(canvas.getByText('desde 2 mar 2025')).toBeVisible()
  },
}

export const None: Story = {
  args: { people: [] },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Você não bloqueou ninguém.'),
    ).toBeVisible()
  },
}

export const Unavailable: Story = {
  args: { people: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible()
  },
}
