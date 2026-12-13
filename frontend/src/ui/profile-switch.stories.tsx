// Meu gosto's "Perfil público": open, closed, and what each POST says back.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ProfileSwitch } from './profile-switch'
import { PROFILE_SWITCH } from './profile.copy'
import { SHOW_WATCHED } from './watched-films.copy'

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
    // Everything she watched is on for her followers by default (#1681).
    await expect(
      page.getByRole('switch', { name: SHOW_WATCHED.label }),
    ).toBeChecked()
  },
}

/** "Mostrar a quem me segue tudo que eu vi" off, and what its POST says. */
export const WatchedOff: Story = {
  args: { showWatched: false, notice: 'esconde' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('switch', { name: SHOW_WATCHED.label }),
    ).not.toBeChecked()
    await expect(page.getByRole('status')).toHaveTextContent(
      SHOW_WATCHED.notices.esconde,
    )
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
