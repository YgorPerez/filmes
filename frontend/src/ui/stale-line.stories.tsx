// Como foi? as Pedir filme's thin line (#1655).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { StaleLine } from './stale-line'
import { STALE } from './stale-sessions.fixture'

const meta = {
  title: 'Pedir filme/Como foi',
  component: StaleLine,
  args: { sessions: STALE.slice(0, 1), today: '2026-11-22' },
} satisfies Meta<typeof StaleLine>
export default meta

type Story = StoryObj<typeof meta>

/** One Sessão: its question and Contar, to its Feedback. */
export const OneSession: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/^Como foi O Farol de Areia\?/)).toBeVisible()
    await expect(canvas.getByRole('link', { name: 'Contar' })).toHaveAttribute(
      'href',
      expect.stringMatching(/\/sessoes\/2026-11-21-teo\/contar$/u),
    )
    await expect(canvas.queryByRole('heading')).toBeNull()
  },
}

/** Two: how many, and Ver, to the Sessões left to tell. */
export const TwoSessions: Story = {
  args: { sessions: STALE },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/^2 Sessões para contar\./)).toBeVisible()
    await expect(canvas.getByRole('link', { name: 'Ver' })).toHaveAttribute(
      'href',
      '/sessoes?filtro=para-contar',
    )
  },
}

/** No stale Sessão: nothing. */
export const NoSession: Story = {
  args: { sessions: [] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toBeEmptyDOMElement()
  },
}
