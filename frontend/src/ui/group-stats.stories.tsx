// A group's Estatísticas page (#623): two Presentes, four, no Feedback yet,
// no Session at all, and the engine out.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { GroupStatsScreen } from './group-stats'
import { FOUR, NEVER, NO_FEEDBACK, TWO } from './group-stats.fixture'

const meta = {
  component: GroupStatsScreen,
  parameters: { layout: 'fullscreen', axe: true },
  args: { slugs: ['bruno', 'iara'], page: TWO },
} satisfies Meta<typeof GroupStatsScreen>

export default meta

type Story = StoryObj<typeof meta>

export const TwoPresentes: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const chosen = within(
      canvas.getByRole('region', { name: 'Filmes escolhidos' }),
    )
    await expect(chosen.getByText('Quermesse')).toBeVisible()
    // The grid is both ways: Bruno's row and Iara's.
    await expect(canvas.getAllByText('82% · 14 filmes')).toHaveLength(2)
  },
}

export const FourPresentes: Story = {
  args: { slugs: ['bruno', 'iara', 'teo', 'rosa'], page: FOUR },
}

/** As the Dono who looks sees her own group (#1096). */
export const AsTheViewer: Story = {
  args: { viewer: 'bruno' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        level: 1,
        name: 'Suas estatísticas com Iara',
      }),
    ).toBeVisible()
  },
}

export const NoFeedbackYet: Story = { args: { page: NO_FEEDBACK } }

export const NoSession: Story = { args: { page: NEVER } }

export const Unavailable: Story = { args: { page: null } }
