import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { dark, light } from './ds/theme-decorators'
import { HiddenProfileNotice, ModerationNotice } from './moderation-notice'
import { MODERATION } from './moderation.copy'

const meta = {
  title: 'Amigos/Moderation notice',
  component: ModerationNotice,
  parameters: { axe: true },
  decorators: [light],
} satisfies Meta<typeof ModerationNotice>

export default meta

type Story = StoryObj<typeof meta>

export const Done: Story = {
  args: { notice: 'denunciado' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      MODERATION.notices.denunciado,
    )
  },
}

export const Refused: Story = {
  args: { refusal: 'sumiu' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible()
  },
}

/** A Perfil an admin hid, as she reads it. */
export const Hidden: Story = {
  render: () => (
    <HiddenProfileNotice hidden={{ on: '2026-11-20', reason: 'Spam' }} />
  ),
}

export const Dark: Story = { args: { notice: 'bloqueado' }, decorators: [dark] }
