// Denunciar (#604): the dialog with the reasons and what happened.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { FlagDialog } from './flag-dialog'

const meta = {
  title: 'Moderação/Denunciar',
  component: FlagDialog,
  args: {
    target: 'profile:beto',
    subject: 'o Perfil de Beto',
    back: '/u/beto',
  },
} satisfies Meta<typeof FlagDialog>
export default meta

type Story = StoryObj<typeof meta>

/** "Outro" asks for the text; the other reasons do not. */
export const Open: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Denunciar' }))
    const dialog = canvas.getByRole('dialog', {
      name: 'Denunciar o Perfil de Beto?',
    })
    await expect(dialog).toBeVisible()
    const box = within(dialog)
    await expect(box.getAllByRole('radio')).toHaveLength(6)
    const text = box.getByRole('textbox', { name: 'O que aconteceu' })
    await userEvent.click(box.getByRole('radio', { name: 'Spam' }))
    await expect(text).not.toBeRequired()
    await userEvent.click(box.getByRole('radio', { name: 'Outro' }))
    await expect(text).toBeRequired()
    await userEvent.click(box.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect((dialog as HTMLDialogElement).open).toBe(false))
  },
}
