// The question before leaving an editor with changes not saved (#1044).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { LeaveSheet } from './leave-sheet'
import { LIST_EDITOR } from './film-list.copy'

const meta = {
  component: LeaveSheet,
  args: {
    open: true,
    words: LIST_EDITOR.leave,
    onStay: () => {},
    onLeave: () => {},
  },
} satisfies Meta<typeof LeaveSheet>

export default meta

type Story = StoryObj<typeof meta>

/** The Lista editor's question: stay is the main action. */
export const UnsavedList: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body)
    await expect(
      page.getByRole('dialog', { name: 'Sair sem salvar?' }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Continuar editando' }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Sair sem salvar' }),
    ).toBeVisible()
  },
}
