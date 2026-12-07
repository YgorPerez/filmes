// Bloqueados under Amigos (#993): two people with Desbloquear, the empty
// screen, the engine that could not say, and the skeleton.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { BlockedScreen, BlockedSkeleton } from './blocked-screen'
import { dark } from './ds/theme-decorators'
import { ModerationNotice } from './moderation-notice'
import { MODERATION } from './moderation.copy'

const meta = {
  title: 'Amigos/Bloqueados',
  component: BlockedScreen,
  parameters: { layout: 'fullscreen', axe: true, tapTargets: true },
  args: {
    people: [
      { handle: 'lia', name: 'Lia', since: '2026-11-20' },
      { handle: 'otto', name: 'Otto Albuquerque', since: '2026-10-02' },
    ],
  },
} satisfies Meta<typeof BlockedScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Two: Story = {
  args: { notice: <ModerationNotice notice="bloqueado" /> },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('status')).toHaveTextContent(
      MODERATION.notices.bloqueado,
    )
    await expect(
      page.getByRole('button', { name: MODERATION.blocked.unblockOf('Lia') }),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: 'Amigos' })).toHaveAttribute(
      'href',
      '/amigos',
    )
  },
}

export const Nobody: Story = {
  args: { people: [] },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        name: MODERATION.blocked.none,
      }),
    ).toBeVisible()
  },
}

export const Unavailable: Story = { args: { people: null } }

export const Dark: Story = { decorators: [dark] }

export const Loading: Story = { render: () => <BlockedSkeleton /> }
