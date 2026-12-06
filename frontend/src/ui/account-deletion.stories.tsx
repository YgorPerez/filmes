// "Excluir minha conta" (#606): what goes, what stays for a while, and
// the handle typed to confirm.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { AccountDeletionScreen, DeleteAccountLink } from './account-deletion'

const meta = {
  title: 'Meu gosto/Excluir minha conta',
  component: AccountDeletionScreen,
  args: {
    deletion: { handle: 'iara', people: [], backupsUntil: '2026-12-20' },
    action: '/conta/excluir',
  },
} satisfies Meta<typeof AccountDeletionScreen>
export default meta

type Story = StoryObj<typeof meta>

export const Confirm: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('textbox', { name: 'Para confirmar, digite iara' }),
    ).toBeRequired()
    await expect(canvas.getByText(/até 20 de dezembro de 2026/u)).toBeVisible()
  },
}

export const WithPeopleSheKeeps: Story = {
  args: {
    deletion: {
      handle: 'iara',
      people: ['Caio', 'Lia'],
      backupsUntil: '2026-12-20',
    },
  },
}

export const WrongHandle: Story = {
  args: { error: 'handle' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('textbox')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
  },
}

export const Unavailable: Story = { args: { deletion: null } }

export const LinkOnMyTaste: StoryObj<typeof DeleteAccountLink> = {
  render: () => <DeleteAccountLink href="/meu-gosto/excluir-conta" />,
}
