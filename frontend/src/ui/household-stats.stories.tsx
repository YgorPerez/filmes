// A Casa's Estatísticas (#626): the group stats of its members over its own
// Sessions, a Casa with no Session yet, and the engine out.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { NEVER, TWO } from './group-stats.fixture'
import { HouseholdStatsSection } from './household-stats'

const meta = {
  component: HouseholdStatsSection,
  args: { stats: TWO },
} satisfies Meta<typeof HouseholdStatsSection>

export default meta

type Story = StoryObj<typeof meta>

/** Folded by default (#938): a tap on its head opens it. */
const openFold = async (canvasElement: HTMLElement) => {
  await userEvent.click(
    within(canvasElement).getByRole('heading', {
      name: 'Estatísticas da Casa',
    }),
  )
}

/** Two members with three told Sessions of the Casa. */
export const Stats: Story = {
  play: async ({ canvasElement }) => {
    await openFold(canvasElement)
    const canvas = within(canvasElement)
    const section = within(
      canvas.getByRole('region', { name: 'Estatísticas da Casa' }),
    )
    const chosen = within(
      section.getByRole('region', { name: 'Filmes escolhidos' }),
    )
    await expect(chosen.getByText('Quermesse')).toBeVisible()
  },
}

export const NoSession: Story = {
  args: { stats: NEVER },
  play: async ({ canvasElement }) => {
    await openFold(canvasElement)
    await expect(
      within(canvasElement).getByText(
        'Sem Sessão da Casa ainda: as estatísticas começam na primeira.',
      ),
    ).toBeVisible()
  },
}

export const Unavailable: Story = { args: { stats: null } }
