import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, screen, userEvent, within } from 'storybook/test'
import { AppInviteSheet } from './app-invite'
import { light } from './ds/theme-decorators'

// The app invite (#2946), on each phone that gets it.

const meta = {
  title: 'Screens/Convite do app',
  component: AppInviteSheet,
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
  args: { path: 'android', open: true, onClose: fn(), onLater: fn() },
} satisfies Meta<typeof AppInviteSheet>

export default meta

type Story = StoryObj<typeof meta>

const sheet = async () =>
  within(await screen.findByRole('dialog', { name: 'Instale o Finder' }))

export const Android: Story = {
  play: async ({ args }) => {
    const invite = await sheet()
    await userEvent.click(invite.getByRole('button', { name: 'Agora não' }))
    await expect(args.onLater).toHaveBeenCalledOnce()
  },
}

export const Iphone: Story = { args: { path: 'ios' } }

/** The steps end the invite: only the X is left. */
export const IphoneSteps: Story = {
  args: { path: 'ios' },
  play: async () => {
    const invite = await sheet()
    await userEvent.click(
      invite.getByRole('button', { name: 'Instalar o app' }),
    )
    await expect(invite.getAllByRole('listitem')).toHaveLength(3)
    await expect(
      invite.queryByRole('button', { name: 'Agora não' }),
    ).not.toBeInTheDocument()
  },
}

export const InsideAnotherApp: Story = {
  args: { path: 'in-app-ios' },
  play: async () => {
    const invite = await sheet()
    await userEvent.click(
      invite.getByRole('button', { name: 'Abrir no navegador' }),
    )
    await expect(
      invite.getByRole('button', { name: 'Copiar o link' }),
    ).toBeInTheDocument()
  },
}
