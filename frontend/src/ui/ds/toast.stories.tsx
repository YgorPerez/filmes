import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { dark, light } from './theme-decorators'
import { Toast, ToastRegion } from './toast'

const meta = {
  title: 'Design system/Toast',
  parameters: { axe: true, tapTargets: true },
  component: Toast,
  args: {
    message: 'Filtro tirado.',
    action: 'Desfazer',
    onAction: fn(),
    onClose: fn(),
  },
  decorators: [
    light,
    (Story) => (
      <ToastRegion>
        <Story />
      </ToastRegion>
    ),
  ],
} satisfies Meta<typeof Toast>

export default meta

type Story = StoryObj<typeof meta>

/** A polite status with one action. */
export const Undo: Story = {
  play: async ({ args, canvasElement }) => {
    const region = within(canvasElement).getByRole('status')
    await userEvent.click(
      within(region).getByRole('button', { name: 'Desfazer' }),
    )
    await expect(args.onAction).toHaveBeenCalled()
    await userEvent.click(
      within(region).getByRole('button', { name: 'Fechar aviso' }),
    )
    await expect(args.onClose).toHaveBeenCalled()
  },
}

export const Done: Story = {
  args: { message: 'Nota salva.', tone: 'ok', action: undefined },
  decorators: [dark],
}
