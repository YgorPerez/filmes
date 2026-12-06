import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { StaleSessions } from './stale-sessions'
import { STALE } from './stale-sessions.fixture'

const meta = {
  title: 'Início/Como foi',
  component: StaleSessions,
  args: { sessions: STALE, today: '2026-11-22', back: '/' },
} satisfies Meta<typeof StaleSessions>
export default meta

type Story = StoryObj<typeof meta>

export const TwoSessions: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'Como foi O Farol de Areia?' }),
    ).toBeVisible()
    await expect(
      canvas.getAllByRole('button', { name: 'Não vimos nada' }),
    ).toHaveLength(2)
  },
}

export const OneSession: Story = {
  args: { sessions: STALE.slice(1) },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        name: 'Como foi a Sessão de Quarta?',
      }),
    ).toBeVisible()
  },
}
