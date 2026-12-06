// What the last Moderação form did (#604).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ModerationStatus } from './moderation-status'

const meta = {
  title: 'Moderação/Resultado',
  component: ModerationStatus,
} satisfies Meta<typeof ModerationStatus>
export default meta

type Story = StoryObj<typeof meta>

export const Sent: Story = {
  args: { notice: 'denunciado' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Denúncia enviada.',
    )
  },
}

export const NeedsText: Story = {
  args: { refusal: 'texto', notice: 'denunciado' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('alert')).toHaveTextContent('"Outro"')
    await expect(canvas.queryByRole('status')).toBeNull()
  },
}

export const Nothing: Story = {
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toBeEmptyDOMElement()
  },
}
