// A Casa's Estatísticas (#626): the group stats of its members over its own
// Sessions, a Casa with no Session yet (no section), and the engine out.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { NEVER, TWO } from './group-stats.fixture'
import { HouseholdStatsSection } from './household-stats'
import { HOUSEHOLD_STATS } from './household-stats.copy'

const meta = {
  component: HouseholdStatsSection,
  args: { stats: TWO },
} satisfies Meta<typeof HouseholdStatsSection>

export default meta

type Story = StoryObj<typeof meta>

/** Two members with three told Sessions of the Casa. */
export const Stats: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const section = within(
      canvas.getByRole('region', { name: 'Estatísticas da Casa' }),
    )
    const chosen = within(
      section.getByRole('region', { name: 'Filmes escolhidos' }),
    )
    await expect(
      chosen.getByText('Quermesse', { ignore: '[aria-hidden="true"]' }),
    ).toBeVisible()
    await expect(
      section.getByRole('region', { name: 'Satisfação' }),
    ).toBeVisible()
  },
}

/** No Session yet: no section (#1461), Sessões da Casa says it. */
export const NoSession: Story = {
  args: { stats: NEVER },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('region', {
        name: 'Estatísticas da Casa',
      }),
    ).toBeNull()
  },
}

/** The engine is out: the alert, not an empty section. */
export const Unavailable: Story = {
  args: { stats: null },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(HOUSEHOLD_STATS.unavailable),
    ).toBeVisible()
  },
}
