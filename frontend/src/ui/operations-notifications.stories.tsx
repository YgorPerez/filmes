// The daily Avisos: the last run, one with failures, one that never
// ended, and none yet.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { NOTIFICATIONS_RUN } from './operations.fixture'
import { NotificationsSection } from './operations-notifications'

const meta = {
  component: NotificationsSection,
  args: { run: NOTIFICATIONS_RUN },
} satisfies Meta<typeof NotificationsSection>

export default meta

type Story = StoryObj<typeof meta>

export const Sent: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        '3 enviados · 1 aparelho tirado · 0 falhas',
      ),
    ).toBeVisible()
  },
}

export const WithFailures: Story = {
  args: { run: { ...NOTIFICATIONS_RUN, sent: 1, failed: 2 } },
}

export const Unfinished: Story = {
  args: { run: { ...NOTIFICATIONS_RUN, finished_at: null } },
}

export const NeverRan: Story = { args: { run: null } }
