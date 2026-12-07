// Bloqueados in Meu gosto: the link to the screen under Amigos.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { BlockedPeople } from './blocked-people'

const meta = {
  title: 'Moderação/Bloqueados em Meu gosto',
  component: BlockedPeople,
  args: { count: 2 },
} satisfies Meta<typeof BlockedPeople>
export default meta

type Story = StoryObj<typeof meta>

export const Two: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: /Bloqueados/ })).toHaveAttribute(
      'href',
      '/amigos/bloqueados',
    )
    await expect(canvas.getByText('2 pessoas')).toBeVisible()
  },
}

export const None: Story = {
  args: { count: 0 },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Ninguém')).toBeVisible()
  },
}
