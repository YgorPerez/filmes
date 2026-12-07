// A Casa's Sessões (#492): the Satisfação of each member over the Casa's
// Sessions and the Sessions, the latest first, each a link.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { HouseholdHistorySection } from './household-history'
import { HOUSEHOLD } from './households.fixture'

const meta = {
  component: HouseholdHistorySection,
  args: { household: 'casa-do-bruno', history: HOUSEHOLD.history },
} satisfies Meta<typeof HouseholdHistorySection>

export default meta

type Story = StoryObj<typeof meta>

/** An open Session, two told ones and a night when nothing was chosen. */
export const History: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const links = within(
      canvas.getByRole('list', { name: 'Sessões da Casa' }),
    ).getAllByRole('link')
    await expect(links).toHaveLength(4)
    for (const link of links)
      await expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(
        44,
      )
    await expect(
      canvas.getByText('Bruno: 44% nas últimas 2 Sessões da Casa'),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: 'Retrospectiva de 2025' }),
    ).toBeVisible()
  },
}

/** Sessions, but nobody said yet what they thought. */
export const NoReaction: Story = {
  args: {
    history: {
      sessions: HOUSEHOLD.history?.sessions.slice(0, 1) ?? [],
      satisfaction: [],
      reviewYears: [],
    },
  },
}

/** No Session started from the Casa yet. */
export const Empty: Story = {
  args: { history: { sessions: [], satisfaction: [], reviewYears: [] } },
  // Why a Session of the same people is not here, and the way to one
  // (#973).
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', {
        name: 'Abrir uma Sessão pela Casa',
      }),
    ).toBeVisible()
  },
}

/** The Sessions did not open. */
export const Unavailable: Story = { args: { history: null } }
