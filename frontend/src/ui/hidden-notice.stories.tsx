// The notice of a Perfil an admin hid (#604): to her, and to an admin.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { HiddenNotice } from './hidden-notice'

const meta = {
  title: 'Moderação/Aviso de oculto',
  component: HiddenNotice,
  args: { hidden: { on: '2026-11-20', reason: 'Assédio' } },
} satisfies Meta<typeof HiddenNotice>
export default meta

type Story = StoryObj<typeof meta>

export const ToHer: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'Um admin ocultou seu Perfil em 20 nov 2026: Assédio.',
    )
  },
}

export const ToAnAdmin: Story = {
  args: { forAdmin: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'Perfil oculto por um admin',
    )
  },
}
