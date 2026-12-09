import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { SessionDelete } from './session-delete'

const meta = {
  title: 'Sessões/Excluir',
  component: SessionDelete,
  args: { action: '/sessoes/2026-11-20-iara/excluir', hasFacts: true },
} satisfies Meta<typeof SessionDelete>
export default meta

type Story = StoryObj<typeof meta>

export const WithFacts: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: /^Excluir$/u }))
    const dialog = canvas.getByRole('dialog', { name: 'Excluir Sessão?' })
    await expect(dialog).toBeVisible()
    await expect(within(dialog).queryAllByRole('radio')).toHaveLength(
      args.hasFacts ? 2 : 0,
    )
    const form = dialog.querySelector('form')!
    await expect(form).toHaveAttribute('action', args.action)
    await expect(
      within(dialog).getByRole('button', { name: 'Excluir Sessão' }),
    ).toHaveAttribute('type', 'submit')
    if (args.hasFacts) {
      // The choice goes as `modo`.
      await userEvent.click(
        within(dialog).getByRole('radio', { name: /^Apagar tudo/u }),
      )
      await expect(Object.fromEntries(new FormData(form))).toEqual({
        modo: 'erase',
      })
    }
    // Cancelar only closes.
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Cancelar' }),
    )
    await expect(dialog).not.toBeVisible()
  },
}

export const WithoutFacts: Story = {
  args: { hasFacts: false },
  play: WithFacts.play,
}
