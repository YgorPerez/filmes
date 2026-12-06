// Meu gosto's "Perfil público": open, closed, and what each POST says back.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ProfileSwitch } from './profile-switch'
import { PROFILE_SWITCH } from './profile.copy'

const meta = {
  component: ProfileSwitch,
  args: { handle: 'ana', open: true },
} satisfies Meta<typeof ProfileSwitch>

export default meta

type Story = StoryObj<typeof meta>

export const Open: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('switch', { name: PROFILE_SWITCH.switchLabel }),
    ).toBeChecked()
    await expect(
      page.getByRole('link', { name: PROFILE_SWITCH.see }),
    ).toHaveAttribute('href', '/u/ana')
  },
}

export const Closed: Story = {
  args: { open: false, notice: 'fechado' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('switch', { name: PROFILE_SWITCH.switchLabel }),
    ).not.toBeChecked()
    await expect(page.getByRole('status')).toHaveTextContent(
      PROFILE_SWITCH.notices.fechado,
    )
  },
}

export const Failed: Story = {
  args: { notice: 'falha' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      PROFILE_SWITCH.notices.falha,
    )
  },
}
