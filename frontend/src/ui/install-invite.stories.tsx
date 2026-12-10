// "Instalar o app" (#1302): the invite on Início, with "Agora não".
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { dark, light } from './ds/theme-decorators'
import { INSTALL_APP as COPY } from './install-app.copy'
import { InstallInvitePanel } from './install-invite'

const meta = {
  parameters: { axe: true, tapTargets: true },
  component: InstallInvitePanel,
  args: { onInstall: fn(), onLater: fn() },
  decorators: [light],
} satisfies Meta<typeof InstallInvitePanel>

export default meta

type Story = StoryObj<typeof meta>

export const Invite: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('complementary', { name: COPY.invite.title }),
    ).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: COPY.action }))
    await expect(args.onInstall).toHaveBeenCalledOnce()
    await userEvent.click(
      canvas.getByRole('button', { name: COPY.invite.later }),
    )
    await expect(args.onLater).toHaveBeenCalledOnce()
  },
}

export const InviteDark: Story = { decorators: [dark] }
